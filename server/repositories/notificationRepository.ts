import { getServerConfig } from '../config/env';
import { NotificationJob } from '../types';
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

const JOBS_COLLECTION = 'notificationJobs';
const DELIVERIES_COLLECTION = 'notificationDeliveries';

export class NotificationRepository {
  private readonly jobsStore: DurableJsonStore<NotificationJob>;
  private readonly deliveriesStore: DurableJsonStore<{ userId: string; sentAtMs: number }>;
  private readonly userWindowStore: DurableJsonStore<number[]>;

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
    this.userWindowStore = new DurableJsonStore<number[]>('notification-rate-window.json', {
      filePath: options?.windowFilePath,
      disableDisk: options?.disableDisk,
    });
  }

  async hasDelivered(dedupeKey: string, idToken?: string): Promise<boolean> {
    if (this.deliveriesStore.has(dedupeKey)) {
      return true;
    }

    for (const job of this.jobsStore.values()) {
      if (
        job.dedupeKey === dedupeKey &&
        (job.status === 'pending' || job.status === 'processing' || job.status === 'sent')
      ) {
        return true;
      }
    }

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken);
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
      const authToken = await resolveAuthToken(idToken);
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
   * Prevents notification storms by enforcing a per-user hourly send cap.
   */
  canSendNotification(uid: string, now: number = Date.now()): boolean {
    const cfg = getServerConfig();
    const timestamps = this.userWindowStore.get(uid) || [];
    const valid = timestamps.filter((t) => now - t < 60 * 60 * 1000);
    return valid.length < cfg.notificationMaxPerUserPerHour;
  }

  recordNotificationSent(uid: string, now: number = Date.now()): void {
    const timestamps = this.userWindowStore.get(uid) || [];
    const valid = timestamps.filter((t) => now - t < 60 * 60 * 1000);
    valid.push(now);
    this.userWindowStore.set(uid, valid);
  }

  async enqueueJob(job: NotificationJob, idToken?: string): Promise<void> {
    this.jobsStore.set(job.id, job);

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken);
      if (authToken) {
        const write = buildFirestoreWrite(JOBS_COLLECTION, job.id, {
          ...job,
          metadataJson: JSON.stringify(job.metadata || {}),
        });
        await commitFirestoreWrites([write], authToken);
      }
    }
  }

  async updateJob(job: NotificationJob, idToken?: string): Promise<void> {
    this.jobsStore.set(job.id, job);

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken);
      if (authToken) {
        const write = buildFirestoreWrite(JOBS_COLLECTION, job.id, {
          ...job,
          metadataJson: JSON.stringify(job.metadata || {}),
        });
        await commitFirestoreWrites([write], authToken);
      }
    }
  }

  getProcessableJobs(now: number = Date.now(), limit: number = 20): NotificationJob[] {
    const due: NotificationJob[] = [];
    for (const job of this.jobsStore.values()) {
      if (
        (job.status === 'pending' || job.status === 'processing') &&
        job.nextAttemptAtMs <= now
      ) {
        due.push(job);
      }
    }
    due.sort((a, b) => a.createdAtMs - b.createdAtMs);
    return due.slice(0, limit);
  }

  getUserJobs(uid: string): NotificationJob[] {
    const list: NotificationJob[] = [];
    for (const job of this.jobsStore.values()) {
      if (job.userId === uid) {
        list.push(job);
      }
    }
    return list.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  getJobById(jobId: string): NotificationJob | undefined {
    return this.jobsStore.get(jobId);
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
      const authToken = await resolveAuthToken(idToken);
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
