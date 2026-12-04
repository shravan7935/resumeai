import crypto from 'crypto';
import { Response } from 'express';
import { AuthenticatedRequest } from '../types';
import { authenticateBearerRequest } from '../middleware/authMiddleware';
import { getUserNotificationProfile } from '../repositories/authRepository';
import { notificationRepository } from '../repositories/notificationRepository';
import { defaultEmailProvider } from '../services/emailProvider';
import { notificationService } from '../services/notificationService';
import { recordMetricError } from '../utils/metrics';

export async function getNotificationStatus(
  req: AuthenticatedRequest,
  res: Response
): Promise<Response> {
  const requestId = req.requestId || crypto.randomUUID();
  const auth = await authenticateBearerRequest(req, res, {
    missingHeaderMessage: 'Authentication required to inspect notification status.',
  });
  if (!auth) return res;

  const profile = await getUserNotificationProfile(auth.uid, auth.idToken);
  const jobs = notificationRepository.getUserJobs(auth.uid).slice(0, 20).map((job) => ({
    id: job.id,
    category: job.category,
    eventType: job.eventType,
    subject: job.subject,
    status: job.status,
    attempts: job.attempts,
    createdAtMs: job.createdAtMs,
    sentAtMs: job.sentAtMs,
  }));

  return res.status(200).json({
    success: true,
    data: {
      provider: defaultEmailProvider.providerName,
      providerConfigured: defaultEmailProvider.isConfigured(),
      preferences: {
        emailAlerts: profile?.emailAlerts ?? true,
        matchAlerts: profile?.matchAlerts ?? true,
      },
      recentJobs: jobs,
    },
    requestId,
  });
}

export async function triggerApplicationNotificationEvent(
  req: AuthenticatedRequest,
  res: Response
): Promise<Response> {
  const requestId = req.requestId || crypto.randomUUID();

  if (req.headers['content-type'] && !req.headers['content-type'].includes('application/json')) {
    recordMetricError('VALIDATION_ERROR');
    return res.status(415).json({
      success: false,
      error: {
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'Content-Type must be application/json.',
      },
      requestId,
    });
  }

  const auth = await authenticateBearerRequest(req, res, {
    missingHeaderMessage: 'Authentication required to record notification events.',
  });
  if (!auth) return res;

  const { applicationId, company, role, status } = req.body || {};

  if (
    typeof applicationId !== 'string' ||
    !applicationId.trim() ||
    typeof company !== 'string' ||
    !company.trim() ||
    typeof role !== 'string' ||
    !role.trim() ||
    typeof status !== 'string' ||
    !status.trim()
  ) {
    recordMetricError('VALIDATION_ERROR');
    return res.status(400).json({
      success: false,
      error: {
        code: 'MISSING_FIELD',
        message: 'applicationId, company, role, and status are required.',
      },
      requestId,
    });
  }

  const allowedStatuses = ['applied', 'assessment', 'interview', 'offer'];
  const normalizedStatus = status.trim().toLowerCase();
  if (!allowedStatuses.includes(normalizedStatus)) {
    return res.status(200).json({
      success: true,
      data: { enqueued: false, reason: 'non_notifiable_status' },
      requestId,
    });
  }

  const outcome = await notificationService.notifyApplicationMilestone({
    userId: auth.uid,
    idToken: auth.idToken,
    applicationId: applicationId.trim().substring(0, 128),
    company: company.trim().substring(0, 120),
    role: role.trim().substring(0, 120),
    status: normalizedStatus,
  });

  return res.status(200).json({
    success: true,
    data: outcome,
    requestId,
  });
}
