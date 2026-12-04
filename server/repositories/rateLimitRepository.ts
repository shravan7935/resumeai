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

export class RateLimitRepository {
  private readonly store: DurableJsonStore<number[]>;
  private readonly inProcessQueue: Map<string, Promise<unknown>> = new Map();

  constructor(options?: { filePath?: string; disableDisk?: boolean }) {
    this.store = new DurableJsonStore<number[]>('rate-limits.json', options);
  }

  /**
   * Serializes local check-and-update per UID to prevent intra-process races.
   */
  private enqueueLocal<T>(uid: string, fn: () => T): Promise<T> {
    const prev = this.inProcessQueue.get(uid) || Promise.resolve();
    const next = prev.then(fn, fn);
    this.inProcessQueue.set(uid, next);
    next.finally(() => {
      if (this.inProcessQueue.get(uid) === next) {
        this.inProcessQueue.delete(uid);
      }
    });
    return next;
  }

  /**
   * Synchronous sliding-window check against the persistent local store.
   * Preserved for backward compatibility with synchronous unit tests.
   */
  checkAndRecordSync(uid: string, now: number = Date.now()): boolean {
    const cfg = getServerConfig();
    const timestamps = this.store.get(uid) || [];
    const valid = timestamps.filter((t) => now - t < cfg.rateLimitWindowMs);

    if (valid.length >= cfg.maxAiRequestsPerHour) {
      if (valid.length !== timestamps.length) {
        this.store.set(uid, valid);
      }
      metrics.rateLimitHits++;
      recordMetricError('RATE_LIMITED');
      return false;
    }

    valid.push(now);
    this.store.set(uid, valid);
    return true;
  }

  /**
   * Distributed atomic sliding-window rate limiter.
   * Uses Firestore REST atomic transactions (`beginTransaction` + `commit`) when remote Firestore
   * is active, falling back cleanly to serialized durable local persistence.
   */
  async checkAndRecord(
    uid: string,
    idToken?: string,
    options?: { forceRemote?: boolean; now?: number }
  ): Promise<boolean> {
    const cfg = getServerConfig();
    const now = options?.now ?? Date.now();
    const useRemote = options?.forceRemote || shouldUseRemoteFirestore(idToken);

    if (useRemote) {
      const authToken = await resolveAuthToken(idToken);
      if (authToken) {
        const remoteResult = await this.checkAndRecordFirestore(uid, authToken, now, cfg);
        if (remoteResult !== null) {
          return remoteResult;
        }
      }
    }

    return this.enqueueLocal(uid, () => this.checkAndRecordSync(uid, now));
  }

  private async checkAndRecordFirestore(
    uid: string,
    authToken: string,
    now: number,
    cfg: ReturnType<typeof getServerConfig>
  ): Promise<boolean | null> {
    const maxTxRetries = 3;

    for (let attempt = 0; attempt < maxTxRetries; attempt++) {
      const txId = await beginFirestoreTransaction(authToken);
      if (!txId) return null;

      const docRes = await getFirestoreDocument(COLLECTION, uid, authToken, txId);
      if (!docRes.ok || docRes.forbidden) {
        await rollbackFirestoreTransaction(txId, authToken);
        return null;
      }

      const rawTimestamps = Array.isArray(docRes.data?.timestamps)
        ? (docRes.data!.timestamps as unknown[])
            .map((v) => Number(v))
            .filter((n) => Number.isFinite(n) && now - n < cfg.rateLimitWindowMs)
        : [];

      if (rawTimestamps.length >= cfg.maxAiRequestsPerHour) {
        await rollbackFirestoreTransaction(txId, authToken);
        metrics.rateLimitHits++;
        recordMetricError('RATE_LIMITED');
        return false;
      }

      rawTimestamps.push(now);

      const write = buildFirestoreWrite(COLLECTION, uid, {
        userId: uid,
        timestamps: rawTimestamps,
        windowStartMs: rawTimestamps[0] ?? now,
        updatedAtMs: now,
      });

      const commitRes = await commitFirestoreWrites([write], authToken, txId);
      if (commitRes.ok) {
        this.store.set(uid, rawTimestamps);
        return true;
      }

      if (!commitRes.conflict) {
        await rollbackFirestoreTransaction(txId, authToken);
        return null;
      }
      // Retry on Firestore transaction conflict (409 ABORTED)
    }

    // Exhausted retries under extreme contention -> fail safely via local queue or deny
    return null;
  }

  cleanupExpired(now: number = Date.now()): void {
    const cfg = getServerConfig();
    for (const [uid, timestamps] of Array.from(this.store.entries())) {
      const valid = timestamps.filter((t) => now - t < cfg.rateLimitWindowMs);
      if (valid.length === 0) {
        this.store.delete(uid);
      } else if (valid.length !== timestamps.length) {
        this.store.set(uid, valid);
      }
    }
  }

  async purgeUser(uid: string, idToken?: string): Promise<void> {
    this.store.delete(uid);
    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken);
      if (authToken) {
        await deleteFirestoreDocument(COLLECTION, uid, authToken);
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
