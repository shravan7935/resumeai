import crypto from 'crypto';
import { getServerConfig } from '../config/env';
import {
  NotificationCategory,
  NotificationEventType,
  NotificationJob,
  UserNotificationProfile,
} from '../types';
import { hashString } from '../utils/crypto';
import {
  getUserNotificationProfile,
  verifyFirebaseSession,
} from '../repositories/authRepository';
import {
  notificationRepository,
  NotificationRepository,
} from '../repositories/notificationRepository';

export interface EnqueueNotificationInput {
  userId: string;
  idToken?: string;
  category: NotificationCategory;
  eventType: NotificationEventType;
  entityId: string;
  subject: string;
  summaryText: string;
  metadata?: Record<string, string | number | boolean>;
  userProfileOverride?: UserNotificationProfile | null;
}

export interface EnqueueNotificationOutcome {
  enqueued: boolean;
  reason:
    | 'queued'
    | 'preference_disabled'
    | 'below_threshold'
    | 'duplicate'
    | 'rate_limited'
    | 'missing_email';
  jobId?: string;
}

export class NotificationService {
  constructor(
    private readonly repo: NotificationRepository = notificationRepository,
    private readonly profileResolver: (
      uid: string,
      idToken?: string
    ) => Promise<UserNotificationProfile | null> = async (uid, idToken) => {
      const session = idToken ? await verifyFirebaseSession(idToken) : null;
      return getUserNotificationProfile(
        uid,
        idToken,
        session ? { email: session.email, displayName: session.displayName } : undefined
      );
    }
  ) {}

  async enqueueIfAllowed(
    input: EnqueueNotificationInput
  ): Promise<EnqueueNotificationOutcome> {
    const cfg = getServerConfig();
    const now = Date.now();

    const profile =
      input.userProfileOverride !== undefined
        ? input.userProfileOverride
        : await this.profileResolver(input.userId, input.idToken);

    if (!profile || !profile.email) {
      return { enqueued: false, reason: 'missing_email' };
    }

    const isAllowed =
      input.category === 'match_alert' ? profile.matchAlerts : profile.emailAlerts;

    if (!isAllowed) {
      return { enqueued: false, reason: 'preference_disabled' };
    }

    if (!(await this.repo.canSendNotification(input.userId, now, { idToken: input.idToken }))) {
      return { enqueued: false, reason: 'rate_limited' };
    }

    const dedupeKey = hashString(
      `${input.userId}:${input.eventType}:${input.entityId}`
    );

    if (await this.repo.hasDelivered(dedupeKey, input.idToken)) {
      return { enqueued: false, reason: 'duplicate' };
    }

    const job: NotificationJob = {
      id: `notif-${crypto.randomUUID()}`,
      userId: input.userId,
      recipientEmail: profile.email,
      category: input.category,
      eventType: input.eventType,
      dedupeKey,
      subject: input.subject.substring(0, 160),
      summaryText: input.summaryText.substring(0, 1000),
      metadata: input.metadata || {},
      status: 'pending',
      attempts: 0,
      maxAttempts: cfg.notificationMaxAttempts,
      nextAttemptAtMs: now,
      expiresAtMs: now + cfg.notificationJobTtlMs,
      createdAtMs: now,
      updatedAtMs: now,
    };

    await this.repo.enqueueJob(job, input.idToken);
    return { enqueued: true, reason: 'queued', jobId: job.id };
  }

  /**
   * Queues an email alert when a resume analysis finishes (if emailAlerts is enabled).
   */
  async notifyAnalysisCompleted(params: {
    userId: string;
    idToken?: string;
    analysisKey: string;
    targetRole: string;
    overallScore: number;
    atsScore: number;
  }): Promise<EnqueueNotificationOutcome> {
    return this.enqueueIfAllowed({
      userId: params.userId,
      idToken: params.idToken,
      category: 'email_alert',
      eventType: 'analysis_completed',
      entityId: params.analysisKey,
      subject: `Resume Analysis Ready: ${params.targetRole} (${params.overallScore}/100)`,
      summaryText: `Your resume evaluation for ${params.targetRole} completed with an overall score of ${params.overallScore}/100 and an ATS compatibility score of ${params.atsScore}%. Open your ResumeAI results report to review prioritized fixes.`,
      metadata: {
        targetRole: params.targetRole,
        overallScore: params.overallScore,
        atsScore: params.atsScore,
      },
    });
  }

  /**
   * Queues a high match alert when a job match exceeds the configured threshold (default >= 90%)
   * and the user's matchAlerts preference is enabled.
   */
  async notifyHighJobMatch(params: {
    userId: string;
    idToken?: string;
    matchKey: string;
    targetRole: string;
    matchScore: number;
    readinessLevel: string;
  }): Promise<EnqueueNotificationOutcome> {
    const cfg = getServerConfig();
    if (params.matchScore < cfg.highMatchAlertThreshold) {
      return { enqueued: false, reason: 'below_threshold' };
    }

    return this.enqueueIfAllowed({
      userId: params.userId,
      idToken: params.idToken,
      category: 'match_alert',
      eventType: 'high_job_match',
      entityId: params.matchKey,
      subject: `High Job Match Alert: ${params.matchScore}% match for ${params.targetRole}`,
      summaryText: `Your resume achieved a ${params.matchScore}% compatibility score (${params.readinessLevel}) for ${params.targetRole}. Review missing keywords and tailored cover letter options in ResumeAI.`,
      metadata: {
        targetRole: params.targetRole,
        matchScore: params.matchScore,
        readinessLevel: params.readinessLevel,
      },
    });
  }

  /**
   * Queues an application milestone alert (e.g. interview/offer stage update) if emailAlerts is enabled.
   */
  async notifyApplicationMilestone(params: {
    userId: string;
    idToken?: string;
    applicationId: string;
    company: string;
    role: string;
    status: string;
  }): Promise<EnqueueNotificationOutcome> {
    return this.enqueueIfAllowed({
      userId: params.userId,
      idToken: params.idToken,
      category: 'email_alert',
      eventType: 'application_milestone',
      entityId: `${params.applicationId}:${params.status}`,
      subject: `Application Update: ${params.role} at ${params.company} (${params.status})`,
      summaryText: `Your job application for ${params.role} at ${params.company} moved to status "${params.status}". Check your Application Tracker in ResumeAI for notes and next steps.`,
      metadata: {
        applicationId: params.applicationId,
        company: params.company,
        role: params.role,
        status: params.status,
      },
    });
  }
}

export const notificationService = new NotificationService();
