import { getServerConfig } from '../config/env';
import { NotificationCategory, NotificationEventType, NotificationJob, NotificationJobStatus } from '../types';
import { generateToken, toSafeDocId } from '../utils/crypto';
import { recordMetricError } from '../utils/metrics';
import { DurableJsonStore } from './persistentStore';
import {
  beginFirestoreTransaction,
  buildFirestoreWrite,
  commitFirestoreWrites,
  deleteFirestoreDocument,
  getFirestoreDocument,
  isStrictFirestoreMode,
  queryFirestoreByField,
  queryFirestoreCollection,
  resolveAuthToken,
  rollbackFirestoreTransaction,
  shouldUseRemoteFirestore,
} from './firestoreClient';

const JOBS_COLLECTION = 'notificationJobs';
const DELIVERIES_COLLECTION = 'notificationDeliveries';
const RATE_LIMITS_COLLECTION = 'notificationRateLimits';
const RATE_WINDOW_MS = 60 * 60 * 1000;
const MAX_RECENT_DELIVERY_KEYS = 50;

const VALID_STATUSES: ReadonlySet<NotificationJobStatus> = new Set([
  'pending',
  'processing',
  'sent',
  'skipped',
  'failed',
  'expired',
]);

const VALID_CATEGORIES: ReadonlySet<NotificationCategory> = new Set([
  'email_alert',
  'match_alert',
]);

const VALID_EVENT_TYPES: ReadonlySet<NotificationEventType> = new Set([
  'analysis_completed',
  'high_job_match',
  'application_milestone',
]);

export interface NotificationRateWindowRecord {
  timestamps: number[];
  deliveryKeys?: string[];
}

export interface NotificationQueryOptions {
  idToken?: string;
  forceRemote?: boolean;
  limit?: number;
  leaseMs?: number;
}

export interface NotificationRateOptions {
  idToken?: string;
  forceRemote?: boolean;
  jobId?: string;
}

export function normalizeNotificationJob(
  docId: string,
  raw: Record<string, any> | undefined
): NotificationJob | null {
  if (!raw || typeof raw !== 'object') return null;

  const userId = typeof raw.userId === 'string' ? raw.userId.trim() : '';
  const status = raw.status as NotificationJobStatus;
  const category = raw.category as NotificationCategory;
  const eventType = raw.eventType as NotificationEventType;
  const dedupeKey = typeof raw.dedupeKey === 'string' ? raw.dedupeKey.trim() : '';
  const recipientEmail = typeof raw.recipientEmail === 'string' ? raw.recipientEmail.trim() : '';

  if (
    !userId ||
    !VALID_STATUSES.has(status) ||
    !VALID_CATEGORIES.has(category) ||
    !VALID_EVENT_TYPES.has(eventType) ||
    !dedupeKey
  ) {
    return null;
  }

  const attempts = Number(raw.attempts);
  const maxAttempts = Number(raw.maxAttempts);
  const nextAttemptAtMs = Number(raw.nextAttemptAtMs);
  const expiresAtMs = Number(raw.expiresAtMs);
  const createdAtMs = Number(raw.createdAtMs);
  const updatedAtMs = Number(raw.updatedAtMs);

  if (
    !Number.isFinite(attempts) ||
    !Number.isFinite(maxAttempts) ||
    !Number.isFinite(nextAttemptAtMs) ||
    !Number.isFinite(expiresAtMs) ||
    !Number.isFinite(createdAtMs) ||
    !Number.isFinite(updatedAtMs)
  ) {
    return null;
  }

  let metadata: Record<string, string | number | boolean> = {};
  if (typeof raw.metadataJson === 'string' && raw.metadataJson.trim()) {
    try {
      const parsed = JSON.parse(raw.metadataJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        metadata = parsed;
      }
    } catch {
      metadata = {};
    }
  } else if (raw.metadata && typeof raw.metadata === 'object' && !Array.isArray(raw.metadata)) {
    metadata = raw.metadata;
  }

  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : docId;

  const job: NotificationJob = {
    id,
    userId,
    recipientEmail,
    category,
    eventType,
    dedupeKey,
    subject: typeof raw.subject === 'string' ? raw.subject : '',
    summaryText: typeof raw.summaryText === 'string' ? raw.summaryText : '',
    metadata,
    status,
    attempts,
    maxAttempts,
    nextAttemptAtMs,
    expiresAtMs,
    createdAtMs,
    updatedAtMs,
  };

  if (typeof raw.processingLeaseUntilMs === 'number' && Number.isFinite(raw.processingLeaseUntilMs)) {
    job.processingLeaseUntilMs = raw.processingLeaseUntilMs;
  }
  if (typeof raw.claimToken === 'string' && raw.claimToken.trim()) {
    job.claimToken = raw.claimToken.trim();
  }
  if (typeof raw.sentAtMs === 'number' && Number.isFinite(raw.sentAtMs)) {
    job.sentAtMs = raw.sentAtMs;
  }
  if (typeof raw.lastError === 'string' && raw.lastError.trim()) {
    job.lastError = raw.lastError;
  }

  return job;
}

function serializeJobForFirestore(job: NotificationJob): Record<string, any> {
  return {
    ...job,
    metadataJson: JSON.stringify(job.metadata || {}),
  };
}

function parseLocalWindowEntry(
  raw: NotificationRateWindowRecord | number[] | undefined,
  now: number
): { timestamps: number[]; deliveryKeys: string[] } {
  if (!raw) {
    return { timestamps: [], deliveryKeys: [] };
  }
  const rawTimestamps = Array.isArray(raw) ? raw : Array.isArray(raw.timestamps) ? raw.timestamps : [];
  const timestamps = rawTimestamps
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && now - n < RATE_WINDOW_MS);
  const deliveryKeys =
    !Array.isArray(raw) && Array.isArray(raw.deliveryKeys)
      ? raw.deliveryKeys.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
      : [];
  return { timestamps, deliveryKeys };
}

function isJobClaimableAt(job: NotificationJob, now: number, leaseMs: number): boolean {
  if (job.status === 'pending') {
    if (job.expiresAtMs <= now) {
      return true;
    }
    return job.attempts < job.maxAttempts && job.nextAttemptAtMs <= now;
  }

  if (job.status === 'processing') {
    if (job.expiresAtMs <= now) {
      return true;
    }
    if (job.attempts >= job.maxAttempts) {
      return false;
    }
    const leaseExpired =
      typeof job.processingLeaseUntilMs === 'number'
        ? job.processingLeaseUntilMs <= now
        : job.updatedAtMs + leaseMs <= now;
    return leaseExpired && job.nextAttemptAtMs <= now;
  }

  return false;
}

export class NotificationRepository {
  private readonly jobsStore: DurableJsonStore<NotificationJob>;
  private readonly deliveriesStore: DurableJsonStore<{ userId: string; sentAtMs: number }>;
  private readonly userWindowStore: DurableJsonStore<NotificationRateWindowRecord | number[]>;
  private readonly inProcessQueue: Map<string, Promise<unknown>> = new Map();

  constructor(options?: {
    jobsFilePath?: string;
    deliveriesFilePath?: string;
    windowFilePath?: string;
    disableDisk?: boolean;
  }) {
    this.jobsStore = new DurableJsonStore<NotificationJob>('notification-jobs.json', {
      filePath: options?.jobsFilePath,
      disableDisk: options?.disableDisk,
    });
    this.deliveriesStore = new DurableJsonStore<{ userId: string; sentAtMs: number }>(
      'notification-deliveries.json',
      {
        filePath: options?.deliveriesFilePath,
        disableDisk: options?.disableDisk,
      }
    );
    this.userWindowStore = new DurableJsonStore<NotificationRateWindowRecord | number[]>(
      'notification-rate-window.json',
      {
        filePath: options?.windowFilePath,
        disableDisk: options?.disableDisk,
      }
    );
  }

  private enqueueLocal<T>(queueKey: string, fn: () => T): Promise<T> {
    const prev = this.inProcessQueue.get(queueKey) || Promise.resolve();
    const next = prev.then(fn, fn);
    this.inProcessQueue.set(queueKey, next);
    next.finally(() => {
      if (this.inProcessQueue.get(queueKey) === next) {
        this.inProcessQueue.delete(queueKey);
      }
    });
    return next;
  }

  private parseOptionsArg(
    idTokenOrOptions?: string | NotificationQueryOptions
  ): NotificationQueryOptions {
    if (typeof idTokenOrOptions === 'string') {
      return { idToken: idTokenOrOptions };
    }
    return idTokenOrOptions || {};
  }

  async hasDelivered(
    dedupeKey: string,
    idToken?: string,
    options?: { excludeJobId?: string; forceRemote?: boolean }
  ): Promise<boolean> {
    if (this.deliveriesStore.has(dedupeKey)) {
      return true;
    }

    for (const job of this.jobsStore.values()) {
      if (options?.excludeJobId && job.id === options.excludeJobId) {
        continue;
      }
      if (
        job.dedupeKey === dedupeKey &&
        (job.status === 'pending' || job.status === 'processing' || job.status === 'sent')
      ) {
        return true;
      }
    }

    if (options?.forceRemote || shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const docId = toSafeDocId(dedupeKey);
        const existing = await getFirestoreDocument(DELIVERIES_COLLECTION, docId, authToken);
        if (existing.ok && existing.exists) {
          this.deliveriesStore.set(dedupeKey, {
            userId: String(existing.data?.userId || ''),
            sentAtMs: Number(existing.data?.sentAtMs || Date.now()),
          });
          return true;
        }
      }
    }

    return false;
  }

  async markDelivered(dedupeKey: string, userId: string, idToken?: string): Promise<void> {
    const sentAtMs = Date.now();
    this.deliveriesStore.set(dedupeKey, { userId, sentAtMs });

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const docId = toSafeDocId(dedupeKey);
        const write = buildFirestoreWrite(DELIVERIES_COLLECTION, docId, {
          dedupeKey,
          userId,
          sentAtMs,
        });
        await commitFirestoreWrites([write], authToken);
      }
    }
  }

  /**
   * Synchronous hourly cap check against local DurableJsonStore.
   */
  canSendNotificationSync(uid: string, now: number = Date.now()): boolean {
    const cfg = getServerConfig();
    const { timestamps } = parseLocalWindowEntry(this.userWindowStore.get(uid), now);
    return timestamps.length < cfg.notificationMaxPerUserPerHour;
  }

  /**
   * Synchronous hourly cap recording against local DurableJsonStore (with retry idempotency).
   */
  recordNotificationSentSync(uid: string, now: number = Date.now(), jobId?: string): void {
    const { timestamps, deliveryKeys } = parseLocalWindowEntry(this.userWindowStore.get(uid), now);
    if (jobId && deliveryKeys.includes(jobId)) {
      return;
    }
    timestamps.push(now);
    const updatedKeys = jobId
      ? [...deliveryKeys, jobId].slice(-MAX_RECENT_DELIVERY_KEYS)
      : deliveryKeys;
    this.userWindowStore.set(uid, { timestamps, deliveryKeys: updatedKeys });
  }

  /**
   * Checks whether the user is under the hourly notification rate limit.
   * Uses remote Firestore `notificationRateLimits/{uid}` when remote persistence is active,
   * falling back cleanly in local/auto mode when remote access is unavailable.
   */
  async canSendNotification(
    uid: string,
    now: number = Date.now(),
    options?: NotificationRateOptions
  ): Promise<boolean> {
    const cfg = getServerConfig();
    const useRemote = options?.forceRemote || shouldUseRemoteFirestore(options?.idToken);

    if (useRemote) {
      const authToken = await resolveAuthToken(options?.idToken, { preferServiceAccount: true });
      if (authToken) {
        const remote = await getFirestoreDocument(RATE_LIMITS_COLLECTION, uid, authToken);
        if (remote.ok) {
          if (!remote.exists || !remote.data) {
            return cfg.notificationMaxPerUserPerHour > 0;
          }
          const timestamps = Array.isArray(remote.data.timestamps)
            ? (remote.data.timestamps as unknown[])
                .map((v) => Number(v))
                .filter((n) => Number.isFinite(n) && now - n < RATE_WINDOW_MS)
            : [];
          const deliveryKeys = Array.isArray(remote.data.deliveryKeys)
            ? remote.data.deliveryKeys.filter((k): k is string => typeof k === 'string')
            : [];
          this.userWindowStore.set(uid, { timestamps, deliveryKeys });
          return timestamps.length < cfg.notificationMaxPerUserPerHour;
        }

        recordMetricError('DATABASE_ERROR');
        if (isStrictFirestoreMode() && !options?.forceRemote) {
          throw new Error('Failed to check notification rate limit from Firestore.');
        }
      } else if (isStrictFirestoreMode() && !options?.forceRemote) {
        recordMetricError('DATABASE_ERROR');
        throw new Error('Firestore authentication token unavailable for notification rate limit check.');
      }
    }

    return this.enqueueLocal(`rate:${uid}`, () => this.canSendNotificationSync(uid, now));
  }

  /**
   * Atomically persists a sent notification timestamp (with jobId retry deduplication)
   * into Firestore `notificationRateLimits/{uid}` or serialized DurableJsonStore.
   */
  async recordNotificationSent(
    uid: string,
    now: number = Date.now(),
    options?: NotificationRateOptions
  ): Promise<void> {
    const useRemote = options?.forceRemote || shouldUseRemoteFirestore(options?.idToken);

    if (useRemote) {
      const authToken = await resolveAuthToken(options?.idToken, { preferServiceAccount: true });
      if (authToken) {
        const committed = await this.recordNotificationSentFirestore(
          uid,
          authToken,
          now,
          options?.jobId
        );
        if (committed) {
          return;
        }

        recordMetricError('DATABASE_ERROR');
        if (isStrictFirestoreMode() || options?.forceRemote) {
          throw new Error('Failed to persist notification rate limit to Firestore.');
        }
      } else if (isStrictFirestoreMode() && !options?.forceRemote) {
        recordMetricError('DATABASE_ERROR');
        throw new Error('Firestore authentication token unavailable for notification rate limit update.');
      }
    }

    await this.enqueueLocal(`rate:${uid}`, () =>
      this.recordNotificationSentSync(uid, now, options?.jobId)
    );
  }

  private async recordNotificationSentFirestore(
    uid: string,
    authToken: string,
    now: number,
    jobId?: string
  ): Promise<boolean> {
    const maxTxRetries = 3;

    for (let attempt = 0; attempt < maxTxRetries; attempt++) {
      const txId = await beginFirestoreTransaction(authToken);
      if (!txId) return false;

      const docRes = await getFirestoreDocument(RATE_LIMITS_COLLECTION, uid, authToken, txId);
      if (!docRes.ok || docRes.forbidden) {
        await rollbackFirestoreTransaction(txId, authToken);
        return false;
      }

      const validTimestamps = Array.isArray(docRes.data?.timestamps)
        ? (docRes.data!.timestamps as unknown[])
            .map((v) => Number(v))
            .filter((n) => Number.isFinite(n) && now - n < RATE_WINDOW_MS)
        : [];
      const deliveryKeys = Array.isArray(docRes.data?.deliveryKeys)
        ? docRes.data!.deliveryKeys.filter((k): k is string => typeof k === 'string' && k.length > 0)
        : [];

      if (jobId && deliveryKeys.includes(jobId)) {
        await rollbackFirestoreTransaction(txId, authToken);
        this.userWindowStore.set(uid, { timestamps: validTimestamps, deliveryKeys });
        return true;
      }

      validTimestamps.push(now);
      const updatedKeys = jobId
        ? [...deliveryKeys, jobId].slice(-MAX_RECENT_DELIVERY_KEYS)
        : deliveryKeys;

      const write = buildFirestoreWrite(RATE_LIMITS_COLLECTION, uid, {
        userId: uid,
        timestamps: validTimestamps,
        deliveryKeys: updatedKeys,
        windowStartMs: validTimestamps[0] ?? now,
        updatedAtMs: now,
      });

      const commitRes = await commitFirestoreWrites([write], authToken, txId);
      if (commitRes.ok) {
        this.userWindowStore.set(uid, { timestamps: validTimestamps, deliveryKeys: updatedKeys });
        return true;
      }

      if (!commitRes.conflict) {
        await rollbackFirestoreTransaction(txId, authToken);
        return false;
      }
    }

    return false;
  }

  async enqueueJob(job: NotificationJob, idToken?: string): Promise<void> {
    this.jobsStore.set(job.id, job);

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const write = buildFirestoreWrite(JOBS_COLLECTION, job.id, serializeJobForFirestore(job));
        const res = await commitFirestoreWrites([write], authToken);
        if (!res.ok) {
          recordMetricError('DATABASE_ERROR');
          if (isStrictFirestoreMode()) {
            throw new Error(`Failed to persist notification job ${job.id} to Firestore (status ${res.status}).`);
          }
        }
      } else if (isStrictFirestoreMode()) {
        recordMetricError('DATABASE_ERROR');
        throw new Error('Firestore authentication token unavailable to enqueue notification job.');
      }
    }
  }

  async updateJob(job: NotificationJob, idToken?: string): Promise<void> {
    this.jobsStore.set(job.id, job);

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const write = buildFirestoreWrite(JOBS_COLLECTION, job.id, serializeJobForFirestore(job));
        const res = await commitFirestoreWrites([write], authToken);
        if (!res.ok) {
          recordMetricError('DATABASE_ERROR');
          if (isStrictFirestoreMode()) {
            throw new Error(`Failed to update notification job ${job.id} in Firestore (status ${res.status}).`);
          }
        }
      } else if (isStrictFirestoreMode()) {
        recordMetricError('DATABASE_ERROR');
        throw new Error('Firestore authentication token unavailable to update notification job.');
      }
    }
  }

  /**
   * Retrieves due pending and lease-expired processing notification jobs, atomically claiming
   * each job before returning so concurrent worker instances never process the same job twice.
   */
  async getProcessableJobs(
    now: number = Date.now(),
    limitCount: number = 20,
    options?: NotificationQueryOptions
  ): Promise<NotificationJob[]> {
    const cfg = getServerConfig();
    const effectiveNow = Number.isFinite(now) ? Math.trunc(now) : Date.now();
    const effectiveLimit = Math.max(1, limitCount);
    const leaseMs = options?.leaseMs ?? cfg.operationLockTtlMs;
    const useRemote = options?.forceRemote || shouldUseRemoteFirestore(options?.idToken);

    if (useRemote) {
      const authToken = await resolveAuthToken(options?.idToken, { preferServiceAccount: true });
      if (authToken) {
        const queryLimit = Math.max(effectiveLimit * 2, 20);
        const [pendingRes, processingRes] = await Promise.all([
          queryFirestoreCollection(
            JOBS_COLLECTION,
            {
              filters: [
                { fieldPath: 'status', op: 'EQUAL', value: 'pending' },
                { fieldPath: 'nextAttemptAtMs', op: 'LESS_THAN_OR_EQUAL', value: effectiveNow },
              ],
              orderBy: [{ fieldPath: 'nextAttemptAtMs', direction: 'ASCENDING' }],
              limitCount: queryLimit,
            },
            authToken
          ),
          queryFirestoreCollection(
            JOBS_COLLECTION,
            {
              filters: [
                { fieldPath: 'status', op: 'EQUAL', value: 'processing' },
                { fieldPath: 'nextAttemptAtMs', op: 'LESS_THAN_OR_EQUAL', value: effectiveNow },
              ],
              orderBy: [{ fieldPath: 'nextAttemptAtMs', direction: 'ASCENDING' }],
              limitCount: queryLimit,
            },
            authToken
          ),
        ]);

        if (!pendingRes.ok && !processingRes.ok) {
          recordMetricError('DATABASE_ERROR');
          const failed = pendingRes;
          const reasonTag = failed.errorReason ? ` / ${failed.errorReason}` : '';
          const detail = failed.errorMessage ? `: ${failed.errorMessage}` : '';
          const msg = `Failed to query processable notification jobs from Firestore (HTTP ${failed.status}${reasonTag})${detail}`;
          console.warn(`[NotificationRepository] ${msg}`);
          if (isStrictFirestoreMode() && !options?.forceRemote) {
            throw new Error(msg);
          }
          if (options?.forceRemote) {
            return [];
          }
        } else {
          if (!pendingRes.ok || !processingRes.ok) {
            recordMetricError('DATABASE_ERROR');
            const partialFailed = !pendingRes.ok ? pendingRes : processingRes;
            const queryKind = !pendingRes.ok ? 'pending' : 'processing';
            const reasonTag = partialFailed.errorReason ? ` / ${partialFailed.errorReason}` : '';
            const detail = partialFailed.errorMessage ? `: ${partialFailed.errorMessage}` : '';
            console.warn(
              `[NotificationRepository] Partial Firestore query failure on "${queryKind}" jobs (HTTP ${partialFailed.status}${reasonTag})${detail}; continuing with surviving query results.`
            );
          }

          const candidateMap = new Map<string, NotificationJob>();
          for (const docItem of [...pendingRes.docs, ...processingRes.docs]) {
            const parsed = normalizeNotificationJob(docItem.id, docItem.data);
            if (parsed && isJobClaimableAt(parsed, effectiveNow, leaseMs)) {
              candidateMap.set(parsed.id, parsed);
            }
          }

          const sortedCandidates = Array.from(candidateMap.values()).sort(
            (a, b) => a.createdAtMs - b.createdAtMs
          );

          const claimed: NotificationJob[] = [];
          for (const candidate of sortedCandidates) {
            if (claimed.length >= effectiveLimit) break;
            const claimedJob = await this.claimFirestoreJob(
              candidate.id,
              effectiveNow,
              leaseMs,
              authToken
            );
            if (claimedJob) {
              this.jobsStore.set(claimedJob.id, claimedJob);
              claimed.push(claimedJob);
            }
          }

          if (!isStrictFirestoreMode() && !options?.forceRemote && claimed.length < effectiveLimit) {
            const localExtra = await this.claimLocalProcessableJobs(
              effectiveNow,
              effectiveLimit - claimed.length,
              leaseMs,
              new Set(candidateMap.keys())
            );
            claimed.push(...localExtra);
          }

          return claimed;
        }
      } else if (isStrictFirestoreMode() && !options?.forceRemote) {
        recordMetricError('DATABASE_ERROR');
        throw new Error('Firestore authentication token unavailable for worker job polling.');
      }
    }

    return this.claimLocalProcessableJobs(effectiveNow, effectiveLimit, leaseMs);
  }

  private async claimFirestoreJob(
    jobId: string,
    now: number,
    leaseMs: number,
    authToken: string
  ): Promise<NotificationJob | null> {
    const txId = await beginFirestoreTransaction(authToken);
    if (!txId) return null;

    const docRes = await getFirestoreDocument(JOBS_COLLECTION, jobId, authToken, txId);
    if (!docRes.ok || !docRes.exists || !docRes.data) {
      await rollbackFirestoreTransaction(txId, authToken);
      return null;
    }

    const fresh = normalizeNotificationJob(jobId, docRes.data);
    if (!fresh || !isJobClaimableAt(fresh, now, leaseMs)) {
      await rollbackFirestoreTransaction(txId, authToken);
      return null;
    }

    const claimedJob: NotificationJob = {
      ...fresh,
      status: 'processing',
      claimToken: generateToken(),
      processingLeaseUntilMs: now + leaseMs,
      updatedAtMs: now,
    };

    const write = buildFirestoreWrite(
      JOBS_COLLECTION,
      jobId,
      serializeJobForFirestore(claimedJob),
      docRes.updateTime ? { updateTime: docRes.updateTime } : { exists: true }
    );

    const commitRes = await commitFirestoreWrites([write], authToken, txId);
    if (!commitRes.ok) {
      return null;
    }

    return claimedJob;
  }

  private async claimLocalProcessableJobs(
    now: number,
    limitCount: number,
    leaseMs: number,
    skipIds?: Set<string>
  ): Promise<NotificationJob[]> {
    return this.enqueueLocal('jobs:claim', () => {
      const due: NotificationJob[] = [];
      for (const job of this.jobsStore.values()) {
        if (skipIds?.has(job.id)) continue;
        if (isJobClaimableAt(job, now, leaseMs)) {
          due.push(job);
        }
      }
      due.sort((a, b) => a.createdAtMs - b.createdAtMs);

      const claimed: NotificationJob[] = [];
      for (const job of due.slice(0, limitCount)) {
        const claimedJob: NotificationJob = {
          ...job,
          status: 'processing',
          claimToken: generateToken(),
          processingLeaseUntilMs: now + leaseMs,
          updatedAtMs: now,
        };
        this.jobsStore.set(claimedJob.id, claimedJob);
        claimed.push(claimedJob);
      }
      return claimed;
    });
  }

  /**
   * Synchronous local notification history helper.
   */
  getUserJobsSync(uid: string): NotificationJob[] {
    const list: NotificationJob[] = [];
    for (const job of this.jobsStore.values()) {
      if (job.userId === uid) {
        list.push(job);
      }
    }
    return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  /**
   * Retrieves user-scoped notification job history ordered newest-first.
   */
  async getUserJobs(
    uid: string,
    idTokenOrOptions?: string | NotificationQueryOptions
  ): Promise<NotificationJob[]> {
    if (!uid || typeof uid !== 'string' || !uid.trim()) {
      return [];
    }

    const opts = this.parseOptionsArg(idTokenOrOptions);
    const limitCount = Math.max(1, Math.min(100, opts.limit ?? 50));
    const useRemote = opts.forceRemote || shouldUseRemoteFirestore(opts.idToken);

    if (useRemote) {
      const authToken = await resolveAuthToken(opts.idToken, { preferServiceAccount: true });
      if (authToken) {
        const res = await queryFirestoreCollection(
          JOBS_COLLECTION,
          {
            filters: [{ fieldPath: 'userId', op: 'EQUAL', value: uid }],
            orderBy: [{ fieldPath: 'createdAtMs', direction: 'DESCENDING' }],
            limitCount,
          },
          authToken
        );

        if (res.ok) {
          const byId = new Map<string, NotificationJob>();
          for (const item of res.docs) {
            const parsed = normalizeNotificationJob(item.id, item.data);
            if (parsed && parsed.userId === uid) {
              byId.set(parsed.id, parsed);
              this.jobsStore.set(parsed.id, parsed);
            }
          }

          if (!isStrictFirestoreMode() && !opts.forceRemote) {
            for (const localJob of this.jobsStore.values()) {
              if (localJob.userId === uid && !byId.has(localJob.id)) {
                byId.set(localJob.id, localJob);
              }
            }
          }

          return Array.from(byId.values())
            .sort((a, b) => b.createdAtMs - a.createdAtMs)
            .slice(0, limitCount);
        }

        recordMetricError('DATABASE_ERROR');
        if (isStrictFirestoreMode() && !opts.forceRemote) {
          const reasonTag = res.errorReason ? ` / ${res.errorReason}` : '';
          const detail = res.errorMessage ? `: ${res.errorMessage}` : '';
          throw new Error(
            `Failed to load user notification history from Firestore (HTTP ${res.status}${reasonTag})${detail}`
          );
        }
        if (opts.forceRemote) {
          return [];
        }
      } else if (isStrictFirestoreMode() && !opts.forceRemote) {
        recordMetricError('DATABASE_ERROR');
        throw new Error('Firestore authentication token unavailable for notification history.');
      }
    }

    return this.getUserJobsSync(uid).slice(0, limitCount);
  }

  /**
   * Synchronous local job lookup helper.
   */
  getJobByIdSync(jobId: string): NotificationJob | undefined {
    return this.jobsStore.get(jobId);
  }

  /**
   * Retrieves a notification job by ID from Firestore when remote mode is active,
   * falling back to DurableJsonStore in local/auto mode.
   */
  async getJobById(
    jobId: string,
    idTokenOrOptions?: string | NotificationQueryOptions
  ): Promise<NotificationJob | undefined> {
    if (!jobId || typeof jobId !== 'string' || !jobId.trim()) {
      return undefined;
    }

    const cleanId = jobId.trim();
    const opts = this.parseOptionsArg(idTokenOrOptions);
    const useRemote = opts.forceRemote || shouldUseRemoteFirestore(opts.idToken);

    if (useRemote) {
      const authToken = await resolveAuthToken(opts.idToken, { preferServiceAccount: true });
      if (authToken) {
        const res = await getFirestoreDocument(JOBS_COLLECTION, cleanId, authToken);
        if (!res.ok) {
          recordMetricError('DATABASE_ERROR');
          if (opts.forceRemote || isStrictFirestoreMode()) {
            return undefined;
          }
          return this.jobsStore.get(cleanId);
        }
        if (!res.exists || !res.data) {
          return undefined;
        }
        const parsed = normalizeNotificationJob(cleanId, res.data);
        if (!parsed) {
          return undefined;
        }
        this.jobsStore.set(parsed.id, parsed);
        return parsed;
      } else if (isStrictFirestoreMode() && !opts.forceRemote) {
        recordMetricError('DATABASE_ERROR');
        return undefined;
      }
    }

    return this.jobsStore.get(cleanId);
  }

  async purgeUser(uid: string, idToken?: string): Promise<void> {
    for (const [id, job] of Array.from(this.jobsStore.entries())) {
      if (job.userId === uid) {
        this.jobsStore.delete(id);
      }
    }
    for (const [key, del] of Array.from(this.deliveriesStore.entries())) {
      if (del.userId === uid) {
        this.deliveriesStore.delete(key);
      }
    }
    this.userWindowStore.delete(uid);

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const jobDocs = await queryFirestoreByField(JOBS_COLLECTION, 'userId', uid, authToken, 100);
        for (const d of jobDocs) {
          await deleteFirestoreDocument(JOBS_COLLECTION, d.id, authToken);
        }
        const delDocs = await queryFirestoreByField(
          DELIVERIES_COLLECTION,
          'userId',
          uid,
          authToken,
          100
        );
        for (const d of delDocs) {
          await deleteFirestoreDocument(DELIVERIES_COLLECTION, d.id, authToken);
        }
        await deleteFirestoreDocument(RATE_LIMITS_COLLECTION, uid, authToken);
      }
    }
  }

  clear(): void {
    this.jobsStore.clear();
    this.deliveriesStore.clear();
    this.userWindowStore.clear();
  }
}

export const notificationRepository = new NotificationRepository();
