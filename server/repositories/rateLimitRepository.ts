import { getServerConfig } from '../config/env';
import { metrics, recordMetricError } from '../utils/metrics';
import { DurableJsonStore } from './persistentStore';
import {
  beginFirestoreTransaction,
  buildFirestoreWrite,
  commitFirestoreWrites,
  deleteFirestoreDocument,
  getFirestoreDocument,
  resolveAuthToken,
  rollbackFirestoreTransaction,
  shouldUseRemoteFirestore,
} from './firestoreClient';

const COLLECTION = 'rateLimits';
// Keep 'account_delete' excluded from immediate self-purge so repeated DELETE /api/account
// floods remain throttled for the active window (pruned automatically by cleanupExpired).
const KNOWN_USER_BUCKETS = [
  'storage_write',
  'storage_read',
  'read',
  'export_pdf',
  'notifications_write',
];

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAtMs: number;
}

export interface RateLimitCheckOptions {
  maxRequests?: number;
  windowMs?: number;
  forceRemote?: boolean;
  localOnly?: boolean;
  now?: number;
}

function buildDecision(
  allowed: boolean,
  validTimestamps: number[],
  maxRequests: number,
  windowMs: number,
  now: number
): RateLimitDecision {
  const oldest = validTimestamps.length > 0 ? validTimestamps[0] : now;
  const resetAtMs = oldest + windowMs;
  const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil((resetAtMs - now) / 1000));
  const remaining = Math.max(0, maxRequests - validTimestamps.length);
  return {
    allowed,
    limit: maxRequests,
    remaining,
    retryAfterSeconds,
    resetAtMs,
  };
}

export class RateLimitRepository {
  private readonly store: DurableJsonStore<number[]>;
  private readonly inProcessQueue: Map<string, Promise<unknown>> = new Map();

  constructor(options?: { filePath?: string; disableDisk?: boolean }) {
    this.store = new DurableJsonStore<number[]>('rate-limits.json', options);
  }

  /**
   * Serializes local check-and-update per key to prevent intra-process races.
   */
  private enqueueLocal<T>(key: string, fn: () => T): Promise<T> {
    const prev = this.inProcessQueue.get(key) || Promise.resolve();
    const next = prev.then(fn, fn);
    this.inProcessQueue.set(key, next);
    next.finally(() => {
      if (this.inProcessQueue.get(key) === next) {
        this.inProcessQueue.delete(key);
      }
    });
    return next;
  }

  checkAndRecordDetailedSync(
    key: string,
    options?: { maxRequests?: number; windowMs?: number; now?: number }
  ): RateLimitDecision {
    const cfg = getServerConfig();
    const now = options?.now ?? Date.now();
    const maxRequests = Math.max(1, options?.maxRequests ?? cfg.maxAiRequestsPerHour);
    const windowMs = Math.max(1000, options?.windowMs ?? cfg.rateLimitWindowMs);

    const timestamps = this.store.get(key) || [];
    const valid = timestamps.filter((t) => now - t < windowMs).sort((a, b) => a - b);

    if (valid.length >= maxRequests) {
      if (valid.length !== timestamps.length) {
        this.store.set(key, valid);
      }
      metrics.rateLimitHits++;
      recordMetricError('RATE_LIMITED');
      return buildDecision(false, valid, maxRequests, windowMs, now);
    }

    valid.push(now);
    this.store.set(key, valid);
    return buildDecision(true, valid, maxRequests, windowMs, now);
  }

  /**
   * Synchronous sliding-window check against the persistent local store.
   * Preserved for backward compatibility with synchronous unit tests.
   */
  checkAndRecordSync(uid: string, now: number = Date.now()): boolean {
    return this.checkAndRecordDetailedSync(uid, { now }).allowed;
  }

  /**
   * Distributed atomic sliding-window rate limiter with detailed Retry-After metadata.
   * Uses Firestore REST atomic transactions (`beginTransaction` + `commit`) when remote Firestore
   * is active, falling back cleanly to serialized durable local persistence.
   *
   * Note on distributed guarantees:
   * - Multi-instance consistency relies on remote Firestore (`FIREBASE_SERVICE_ACCOUNT_JSON` / Bearer auth).
   * - When running in `local` fallback mode (`PERSISTENT_STATE_MODE=local` or offline), enforcement is
   *   durable on local disk per instance only.
   */
  async checkAndRecordDetailed(
    key: string,
    idToken?: string,
    options?: RateLimitCheckOptions
  ): Promise<RateLimitDecision> {
    const cfg = getServerConfig();
    const now = options?.now ?? Date.now();
    const maxRequests = Math.max(1, options?.maxRequests ?? cfg.maxAiRequestsPerHour);
    const windowMs = Math.max(1000, options?.windowMs ?? cfg.rateLimitWindowMs);
    const useRemote = !options?.localOnly && (options?.forceRemote || shouldUseRemoteFirestore(idToken));

    if (useRemote) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const remoteResult = await this.checkAndRecordFirestore(
          key,
          authToken,
          now,
          maxRequests,
          windowMs
        );
        if (remoteResult !== null) {
          return remoteResult;
        }
      }
    }

    return this.enqueueLocal(key, () =>
      this.checkAndRecordDetailedSync(key, { maxRequests, windowMs, now })
    );
  }

  async checkAndRecord(
    uid: string,
    idToken?: string,
    options?: RateLimitCheckOptions
  ): Promise<boolean> {
    const decision = await this.checkAndRecordDetailed(uid, idToken, options);
    return decision.allowed;
  }

  private async checkAndRecordFirestore(
    key: string,
    authToken: string,
    now: number,
    maxRequests: number,
    windowMs: number
  ): Promise<RateLimitDecision | null> {
    const maxTxRetries = 3;

    for (let attempt = 0; attempt < maxTxRetries; attempt++) {
      const txId = await beginFirestoreTransaction(authToken);
      if (!txId) return null;

      const docRes = await getFirestoreDocument(COLLECTION, key, authToken, txId);
      if (!docRes.ok || docRes.forbidden) {
        await rollbackFirestoreTransaction(txId, authToken);
        return null;
      }

      const rawTimestamps = Array.isArray(docRes.data?.timestamps)
        ? (docRes.data!.timestamps as unknown[])
            .map((v) => Number(v))
            .filter((n) => Number.isFinite(n) && now - n < windowMs)
            .sort((a, b) => a - b)
        : [];

      if (rawTimestamps.length >= maxRequests) {
        await rollbackFirestoreTransaction(txId, authToken);
        metrics.rateLimitHits++;
        recordMetricError('RATE_LIMITED');
        return buildDecision(false, rawTimestamps, maxRequests, windowMs, now);
      }

      rawTimestamps.push(now);

      const write = buildFirestoreWrite(COLLECTION, key, {
        key,
        timestamps: rawTimestamps,
        windowStartMs: rawTimestamps[0] ?? now,
        updatedAtMs: now,
      });

      const commitRes = await commitFirestoreWrites([write], authToken, txId);
      if (commitRes.ok) {
        this.store.set(key, rawTimestamps);
        return buildDecision(true, rawTimestamps, maxRequests, windowMs, now);
      }

      if (!commitRes.conflict) {
        await rollbackFirestoreTransaction(txId, authToken);
        return null;
      }
    }

    return null;
  }

  cleanupExpired(now: number = Date.now()): void {
    const cfg = getServerConfig();
    const maxHorizonMs = Math.max(cfg.rateLimitWindowMs, cfg.rateLimitIpWindowMs);
    for (const [key, timestamps] of Array.from(this.store.entries())) {
      const valid = timestamps.filter((t) => now - t < maxHorizonMs);
      if (valid.length === 0) {
        this.store.delete(key);
      } else if (valid.length !== timestamps.length) {
        this.store.set(key, valid);
      }
    }
  }

  async purgeUser(uid: string, idToken?: string): Promise<void> {
    const keysToPurge = [uid, ...KNOWN_USER_BUCKETS.map((b) => `${b}:uid:${uid}`)];
    for (const key of keysToPurge) {
      this.store.delete(key);
    }
    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        await Promise.allSettled(
          keysToPurge.map((key) => deleteFirestoreDocument(COLLECTION, key, authToken))
        );
      }
    }
  }

  /**
   * Backward-compatible Map-like facade for existing server tests (`userAiRequestTimestamps`).
   */
  get compatMap(): {
    get: (uid: string) => number[] | undefined;
    set: (uid: string, timestamps: number[]) => unknown;
    has: (uid: string) => boolean;
    delete: (uid: string) => boolean;
    clear: () => void;
    entries: () => IterableIterator<[string, number[]]>;
    readonly size: number;
  } {
    const store = this.store;
    return {
      get: (uid: string) => store.get(uid),
      set: (uid: string, timestamps: number[]) => store.set(uid, timestamps),
      has: (uid: string) => store.has(uid),
      delete: (uid: string) => store.delete(uid),
      clear: () => store.clear(),
      entries: () => store.entries(),
      get size() {
        return store.size;
      },
    };
  }
}

export const rateLimitRepository = new RateLimitRepository();
export const userAiRequestTimestamps = rateLimitRepository.compatMap;

export function checkUserRateLimit(uid: string): boolean {
  return rateLimitRepository.checkAndRecordSync(uid);
}

export async function checkUserRateLimitDistributed(
  uid: string,
  idToken?: string
): Promise<boolean> {
  return rateLimitRepository.checkAndRecord(uid, idToken);
}
