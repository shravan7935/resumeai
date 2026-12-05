import { getServerConfig } from '../config/env';
import { NotificationJob, UserNotificationProfile } from '../types';
import { getUserNotificationProfile } from '../repositories/authRepository';
import { lockRepository, LockRepository } from '../repositories/lockRepository';
import {
  notificationRepository,
  NotificationRepository,
} from '../repositories/notificationRepository';
import {
  defaultEmailProvider,
  EmailProviderAdapter,
  renderNotificationEmailHtml,
} from './emailProvider';

export interface ProcessBatchSummary {
  processed: number;
  sent: number;
  skipped: number;
  retried: number;
  failed: number;
  expired: number;
}

export class NotificationWorker {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly repo: NotificationRepository = notificationRepository,
    private readonly locks: LockRepository = lockRepository,
    private readonly emailProvider: EmailProviderAdapter = defaultEmailProvider,
    private readonly fetchProfile: (
      uid: string
    ) => Promise<UserNotificationProfile | null> = (uid) =>
      getUserNotificationProfile(uid)
  ) {}

  start(): void {
    const cfg = getServerConfig();
    if (cfg.isTest || this.timer) return;

    this.timer = setInterval(() => {
      void this.processPendingJobs().catch((err) => {
        console.error('[ResumeAI NotificationWorker] Batch tick error:', (err as Error)?.message);
      });
    }, cfg.notificationWorkerIntervalMs);

    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async processPendingJobs(now: number = Date.now()): Promise<ProcessBatchSummary> {
    const cfg = getServerConfig();
    const summary: ProcessBatchSummary = {
      processed: 0,
      sent: 0,
      skipped: 0,
      retried: 0,
      failed: 0,
      expired: 0,
    };

    const jobs = await this.repo.getProcessableJobs(now, 20);

    for (const job of jobs) {
      const lockKey = `notif-job:${job.id}`;
      const acquired = await this.locks.acquire(lockKey, 'notification-delivery', job.userId);
      if (!acquired) continue;

      try {
        summary.processed++;

        // 1. Expire stale jobs
        if (job.expiresAtMs <= now) {
          await this.repo.updateJob({
            ...job,
            status: 'expired',
            claimToken: undefined,
            processingLeaseUntilMs: undefined,
            updatedAtMs: now,
            lastError: 'Notification job expired before delivery.',
          });
          summary.expired++;
          continue;
        }

        // 2. Deduplication guard before delivery (ignores this job's active claim)
        const existingDelivered = await this.repo.hasDelivered(job.dedupeKey, undefined, {
          excludeJobId: job.id,
        });
        if (existingDelivered) {
          await this.repo.updateJob({
            ...job,
            status: 'skipped',
            claimToken: undefined,
            processingLeaseUntilMs: undefined,
            updatedAtMs: now,
            lastError: 'Duplicate notification prevented.',
          });
          summary.skipped++;
          continue;
        }

        // 3. Re-verify user preference at delivery time
        const profile = await this.fetchProfile(job.userId);
        if (profile) {
          const allowedAtDelivery =
            job.category === 'match_alert' ? profile.matchAlerts : profile.emailAlerts;

          if (!allowedAtDelivery) {
            await this.repo.updateJob({
              ...job,
              status: 'skipped',
              claimToken: undefined,
              processingLeaseUntilMs: undefined,
              updatedAtMs: now,
              lastError: 'User disabled this notification preference prior to delivery.',
            });
            summary.skipped++;
            continue;
          }
        }

        // 4. Storm protection check at delivery time
        if (!(await this.repo.canSendNotification(job.userId, now))) {
          await this.repo.updateJob({
            ...job,
            status: 'skipped',
            claimToken: undefined,
            processingLeaseUntilMs: undefined,
            updatedAtMs: now,
            lastError: 'Hourly notification rate cap reached for user.',
          });
          summary.skipped++;
          continue;
        }

        // 5. Mark processing with active lease & invoke email provider
        const attemptNumber = job.attempts + 1;
        const processingJob: NotificationJob = {
          ...job,
          status: 'processing',
          attempts: attemptNumber,
          processingLeaseUntilMs: now + cfg.operationLockTtlMs,
          updatedAtMs: now,
        };
        await this.repo.updateJob(processingJob);

        const delivery = await this.emailProvider.sendEmail({
          to: profile?.email || job.recipientEmail,
          subject: job.subject,
          text: job.summaryText,
          html: renderNotificationEmailHtml(job.subject, job.summaryText),
          metadata: {
            jobId: job.id,
            eventType: job.eventType,
          },
        });

        if (delivery.delivered) {
          await this.repo.markDelivered(job.dedupeKey, job.userId);
          await this.repo.recordNotificationSent(job.userId, now, { jobId: job.id });
          await this.repo.updateJob({
            ...processingJob,
            status: 'sent',
            claimToken: undefined,
            processingLeaseUntilMs: undefined,
            sentAtMs: now,
            updatedAtMs: now,
            lastError: undefined,
          });
          summary.sent++;
          continue;
        }

        // 6. Retry transient failures with exponential backoff
        const canRetry = Boolean(delivery.retryable) && attemptNumber < job.maxAttempts;
        if (canRetry) {
          const backoffMs =
            cfg.notificationRetryBaseDelayMs * Math.pow(2, attemptNumber - 1);
          await this.repo.updateJob({
            ...processingJob,
            status: 'pending',
            claimToken: undefined,
            processingLeaseUntilMs: undefined,
            nextAttemptAtMs: now + backoffMs,
            updatedAtMs: now,
            lastError: delivery.error || 'Transient email delivery error.',
          });
          summary.retried++;
        } else {
          await this.repo.updateJob({
            ...processingJob,
            status: 'failed',
            claimToken: undefined,
            processingLeaseUntilMs: undefined,
            updatedAtMs: now,
            lastError: delivery.error || 'Email delivery failed.',
          });
          summary.failed++;
        }
      } finally {
        await this.locks.release(acquired);
      }
    }

    return summary;
  }
}

export const notificationWorker = new NotificationWorker();
