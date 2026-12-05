import { getServerConfig } from '../config/env';
import { AcquiredLock, LockRecord } from '../types';
import { generateToken, toSafeDocId } from '../utils/crypto';
import { DurableJsonStore } from './persistentStore';
import {
  buildFirestoreWrite,
  commitFirestoreWrites,
  getFirestoreDocResourceName,
  getFirestoreDocument,
  resolveAuthToken,
  shouldUseRemoteFirestore,
} from './firestoreClient';

const COLLECTION = 'operationLocks';

export class LockRepository {
  private readonly store: DurableJsonStore<LockRecord>;

  constructor(options?: { filePath?: string; disableDisk?: boolean }) {
    this.store = new DurableJsonStore<LockRecord>('operation-locks.json', options);
  }

  private extractUidFromKey(lockKey: string, explicitUid?: string): string {
    if (explicitUid) return explicitUid;
    const parts = lockKey.split(':');
    return parts[0] || 'system';
  }

  /**
   * Synchronous lock acquisition against the persistent local store.
   * Preserves backward compatibility with existing synchronous tests.
   */
  acquireSync(
    lockKey: string,
    opType: string,
    userId?: string,
    now: number = Date.now()
  ): boolean {
    const cfg = getServerConfig();
    const existing = this.store.get(lockKey);
    if (existing && existing.expiresAtMs > now) {
      return false;
    }

    const record: LockRecord = {
      lockKey,
      userId: this.extractUidFromKey(lockKey, userId),
      opType,
      ownerToken: generateToken(),
      timestamp: now,
      expiresAtMs: now + cfg.operationLockTtlMs,
    };
    this.store.set(lockKey, record);
    return true;
  }

  releaseSync(lockKey: string): void {
    this.store.delete(lockKey);
  }

  /**
   * Distributed atomic concurrency lock.
   * Uses Firestore REST `commit` with `currentDocument.exists = false` for initial acquisition
   * and `currentDocument.updateTime` for atomic expired-lock takeover (zero read-then-write race).
   */
  async acquire(
    lockKey: string,
    opType: string,
    userId: string,
    idToken?: string,
    options?: { forceRemote?: boolean; now?: number; ttlMs?: number }
  ): Promise<AcquiredLock | null> {
    const cfg = getServerConfig();
    const now = options?.now ?? Date.now();
    const ttlMs = options?.ttlMs ?? cfg.operationLockTtlMs;
    const ownerToken = generateToken();
    const docId = toSafeDocId(lockKey);
    const useRemote = options?.forceRemote || shouldUseRemoteFirestore(idToken);

    if (useRemote) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const remoteAcquired = await this.acquireFirestoreLock(
          docId,
          lockKey,
          opType,
          userId,
          ownerToken,
          now,
          ttlMs,
          authToken
        );

        if (remoteAcquired === 'acquired') {
          this.store.set(lockKey, {
            lockKey,
            userId,
            opType,
            ownerToken,
            timestamp: now,
            expiresAtMs: now + ttlMs,
          });
          return { lockKey, ownerToken, backend: 'firestore' };
        }
        if (remoteAcquired === 'locked') {
          return null;
        }
        // If remote Firestore returned an unexpected non-conflict error (e.g. unconfigured rules),
        // fall through cleanly to local durable locking.
      }
    }

    const existing = this.store.get(lockKey);
    if (existing && existing.expiresAtMs > now) {
      return null;
    }

    this.store.set(lockKey, {
      lockKey,
      userId,
      opType,
      ownerToken,
      timestamp: now,
      expiresAtMs: now + ttlMs,
    });
    return { lockKey, ownerToken, backend: 'local' };
  }

  private async acquireFirestoreLock(
    docId: string,
    lockKey: string,
    opType: string,
    userId: string,
    ownerToken: string,
    now: number,
    ttlMs: number,
    authToken: string
  ): Promise<'acquired' | 'locked' | 'unavailable'> {
    const payload = {
      lockKey,
      userId,
      opType,
      ownerToken,
      timestamp: now,
      expiresAtMs: now + ttlMs,
    };

    // 1. Atomic create-if-not-exists precondition
    const createWrite = buildFirestoreWrite(COLLECTION, docId, payload, { exists: false });
    const createRes = await commitFirestoreWrites([createWrite], authToken);
    if (createRes.ok) {
      return 'acquired';
    }
    if (createRes.forbidden || (!createRes.conflict && createRes.status >= 500)) {
      return 'unavailable';
    }

    // 2. Lock document exists: inspect whether it is expired (crashed instance)
    const existing = await getFirestoreDocument(COLLECTION, docId, authToken);
    if (!existing.ok) {
      return existing.forbidden ? 'unavailable' : 'locked';
    }
    if (!existing.exists) {
      // Lock was released right between step 1 & 2; retry atomic create once
      const retryRes = await commitFirestoreWrites([createWrite], authToken);
      return retryRes.ok ? 'acquired' : 'locked';
    }

    const existingExpiresAt = Number(existing.data?.expiresAtMs || 0);
    if (existingExpiresAt > now) {
      return 'locked';
    }

    // 3. Atomic expired-lock takeover guarded by exact updateTime precondition
    if (!existing.updateTime) {
      return 'locked';
    }

    const takeoverWrite = buildFirestoreWrite(COLLECTION, docId, payload, {
      updateTime: existing.updateTime,
    });
    const takeoverRes = await commitFirestoreWrites([takeoverWrite], authToken);
    return takeoverRes.ok ? 'acquired' : 'locked';
  }

  /**
   * Safely releases a lock only if the caller still owns it (`ownerToken` matches).
   */
  async release(
    acquired: AcquiredLock | string,
    idToken?: string,
    options?: { forceRemote?: boolean }
  ): Promise<void> {
    const lockKey = typeof acquired === 'string' ? acquired : acquired.lockKey;
    const ownerToken = typeof acquired === 'string' ? undefined : acquired.ownerToken;

    const localRecord = this.store.get(lockKey);
    if (!ownerToken || localRecord?.ownerToken === ownerToken) {
      this.store.delete(lockKey);
    }

    const useRemote =
      options?.forceRemote ||
      (typeof acquired !== 'string' && acquired.backend === 'firestore') ||
      shouldUseRemoteFirestore(idToken);

    if (!useRemote) return;
    const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
    if (!authToken) return;

    const docId = toSafeDocId(lockKey);
    const existing = await getFirestoreDocument(COLLECTION, docId, authToken);
    if (!existing.ok || !existing.exists || !existing.updateTime) return;

    if (ownerToken && existing.data?.ownerToken !== ownerToken) {
      // Lock expired and was taken over by another instance; do not delete their lock.
      return;
    }

    await commitFirestoreWrites(
      [
        {
          delete: getFirestoreDocResourceName(COLLECTION, docId),
          currentDocument: { updateTime: existing.updateTime },
        },
      ],
      authToken
    );
  }

  cleanupExpired(now: number = Date.now()): void {
    for (const [key, lock] of Array.from(this.store.entries())) {
      if (lock.expiresAtMs <= now || now - lock.timestamp > getServerConfig().operationLockTtlMs) {
        this.store.delete(key);
      }
    }
  }

  async purgeUser(uid: string, idToken?: string): Promise<void> {
    const keysToDelete: string[] = [];
    for (const [key, lock] of Array.from(this.store.entries())) {
      if (lock.userId === uid || key.includes(uid)) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      await this.release({ lockKey: key, ownerToken: this.store.get(key)!.ownerToken, backend: 'local' }, idToken);
    }
  }

  get compatMap(): {
    get: (key: string) => { timestamp: number; type: string } | undefined;
    set: (key: string, value: { timestamp: number; type: string }) => unknown;
    has: (key: string) => boolean;
    delete: (key: string) => boolean;
    clear: () => void;
    entries: () => IterableIterator<[string, { timestamp: number; type: string }]>;
    readonly size: number;
  } {
    const store = this.store;
    const ttlMs = getServerConfig().operationLockTtlMs;
    return {
      get: (key: string) => {
        const rec = store.get(key);
        return rec ? { timestamp: rec.timestamp, type: rec.opType } : undefined;
      },
      set: (key: string, value: { timestamp: number; type: string }) =>
        store.set(key, {
          lockKey: key,
          userId: key.split(':')[0] || 'system',
          opType: value.type,
          ownerToken: generateToken(),
          timestamp: value.timestamp,
          expiresAtMs: value.timestamp + ttlMs,
        }),
      has: (key: string) => store.has(key),
      delete: (key: string) => store.delete(key),
      clear: () => store.clear(),
      *entries(): IterableIterator<[string, { timestamp: number; type: string }]> {
        for (const [k, v] of store.entries()) {
          yield [k, { timestamp: v.timestamp, type: v.opType }];
        }
      },
      get size() {
        return store.size;
      },
    };
  }
}

export const lockRepository = new LockRepository();
export const activeOperationLocks = lockRepository.compatMap;

export function acquireOperationLock(lockKey: string, opType: string): boolean {
  return lockRepository.acquireSync(lockKey, opType);
}

export function releaseOperationLock(lockKey: string): void {
  lockRepository.releaseSync(lockKey);
}
