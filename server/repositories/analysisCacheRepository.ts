import { getServerConfig } from '../config/env';
import { CachedAnalysisEntry } from '../types';
import { toSafeDocId } from '../utils/crypto';
import { DurableJsonStore } from './persistentStore';
import {
  buildFirestoreWrite,
  commitFirestoreWrites,
  deleteFirestoreDocument,
  getFirestoreDocument,
  queryFirestoreByField,
  resolveAuthToken,
  shouldUseRemoteFirestore,
} from './firestoreClient';

const COLLECTION = 'analysisCache';

export class AnalysisCacheRepository {
  private readonly store: DurableJsonStore<CachedAnalysisEntry>;

  constructor(options?: { filePath?: string; disableDisk?: boolean }) {
    this.store = new DurableJsonStore<CachedAnalysisEntry>('analysis-cache.json', options);
  }

  private isExpired(entry: CachedAnalysisEntry, now: number = Date.now()): boolean {
    return typeof entry.expiresAtMs === 'number' && entry.expiresAtMs <= now;
  }

  /**
   * Stores an analysis entry in both the durable store and shared Firestore cache (if active).
   */
  async set(
    cacheKey: string,
    userId: string,
    payload: Record<string, any>,
    idToken?: string,
    options?: { ttlMs?: number; forceRemote?: boolean; now?: number }
  ): Promise<void> {
    const cfg = getServerConfig();
    const now = options?.now ?? Date.now();
    const ttlMs = options?.ttlMs ?? cfg.analysisCacheTtlMs;

    const entry: CachedAnalysisEntry = {
      cacheKey,
      userId,
      payload,
      createdAtMs: now,
      expiresAtMs: now + ttlMs,
    };

    this.store.set(cacheKey, entry);

    if (options?.forceRemote || shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const docId = toSafeDocId(cacheKey);
        const write = buildFirestoreWrite(COLLECTION, docId, {
          cacheKey,
          userId,
          payloadJson: JSON.stringify(payload),
          createdAtMs: now,
          expiresAtMs: entry.expiresAtMs,
        });
        await commitFirestoreWrites([write], authToken);
      }
    }
  }

  /**
   * Retrieves a cached analysis with strict TTL expiration and fail-closed UID isolation.
   */
  async get(
    cacheKey: string,
    authenticatedUid: string,
    idToken?: string,
    options?: { forceRemote?: boolean; now?: number }
  ): Promise<{ hit: boolean; owned: boolean; data?: Record<string, any> }> {
    const now = options?.now ?? Date.now();
    const localEntry = this.store.get(cacheKey);

    if (localEntry) {
      if (this.isExpired(localEntry, now)) {
        this.store.delete(cacheKey);
      } else {
        if (!localEntry.userId) {
          return { hit: false, owned: false };
        }
        if (localEntry.userId !== authenticatedUid) {
          return { hit: true, owned: false };
        }
        return { hit: true, owned: true, data: localEntry.payload };
      }
    }

    if (options?.forceRemote || shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const docId = toSafeDocId(cacheKey);
        const remote = await getFirestoreDocument(COLLECTION, docId, authToken);
        if (remote.forbidden) {
          return { hit: true, owned: false };
        }
        if (remote.ok && remote.exists && remote.data) {
          const expiresAtMs = Number(remote.data.expiresAtMs || 0);
          const ownerUid = typeof remote.data.userId === 'string' ? remote.data.userId : '';

          if (expiresAtMs > 0 && expiresAtMs <= now) {
            await deleteFirestoreDocument(COLLECTION, docId, authToken);
            return { hit: false, owned: false };
          }
          if (!ownerUid || ownerUid !== authenticatedUid) {
            return { hit: true, owned: false };
          }

          let parsedPayload: Record<string, any> | undefined;
          if (typeof remote.data.payloadJson === 'string') {
            try {
              parsedPayload = JSON.parse(remote.data.payloadJson);
            } catch {
              parsedPayload = undefined;
            }
          }
          if (parsedPayload) {
            this.store.set(cacheKey, {
              cacheKey,
              userId: ownerUid,
              payload: parsedPayload,
              createdAtMs: Number(remote.data.createdAtMs || now),
              expiresAtMs: expiresAtMs || now + getServerConfig().analysisCacheTtlMs,
            });
            return { hit: true, owned: true, data: parsedPayload };
          }
        }
      }
    }

    return { hit: false, owned: false };
  }

  cleanupExpired(now: number = Date.now()): void {
    for (const [key, entry] of Array.from(this.store.entries())) {
      if (this.isExpired(entry, now)) {
        this.store.delete(key);
      }
    }
  }

  async purgeUser(uid: string, idToken?: string): Promise<void> {
    const localKeys: string[] = [];
    for (const [key, entry] of Array.from(this.store.entries())) {
      if (entry.userId === uid) {
        localKeys.push(key);
      }
    }
    for (const key of localKeys) {
      this.store.delete(key);
    }

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const docs = await queryFirestoreByField(COLLECTION, 'userId', uid, authToken, 100);
        for (const doc of docs) {
          await deleteFirestoreDocument(COLLECTION, doc.id, authToken);
        }
      }
    }
  }

  /**
   * Backward-compatible Map-like facade (`recentAnalysesCache`).
   * Preserves `.set(key, analysisPayload)`, `.get(key)`, `.has(key)`, `.delete(key)`, `.clear()`, `.entries()`.
   */
  get compatMap(): {
    get: (key: string) => any;
    set: (key: string, value: any) => unknown;
    has: (key: string) => boolean;
    delete: (key: string) => boolean;
    clear: () => void;
    entries: () => IterableIterator<[string, any]>;
    readonly size: number;
  } {
    const store = this.store;
    const isExpired = (e: CachedAnalysisEntry) => this.isExpired(e);
    return {
      get: (key: string) => {
        const entry = store.get(key);
        if (!entry) return undefined;
        if (isExpired(entry)) {
          store.delete(key);
          return undefined;
        }
        return entry.payload;
      },
      set: (key: string, value: any) => {
        const cfg = getServerConfig();
        const now = Date.now();
        store.set(key, {
          cacheKey: key,
          userId: typeof value?.userId === 'string' ? value.userId : '',
          payload: value,
          createdAtMs: now,
          expiresAtMs: now + cfg.analysisCacheTtlMs,
        });
        return value;
      },
      has: (key: string) => {
        const entry = store.get(key);
        if (!entry) return false;
        if (isExpired(entry)) {
          store.delete(key);
          return false;
        }
        return true;
      },
      delete: (key: string) => store.delete(key),
      clear: () => store.clear(),
      *entries(): IterableIterator<[string, any]> {
        for (const [k, entry] of store.entries()) {
          if (!isExpired(entry)) {
            yield [k, entry.payload];
          }
        }
      },
      get size() {
        return store.size;
      },
    };
  }
}

export const analysisCacheRepository = new AnalysisCacheRepository();
export const recentAnalysesCache = analysisCacheRepository.compatMap;
