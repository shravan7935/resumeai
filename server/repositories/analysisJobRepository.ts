import { getServerConfig } from '../config/env';
import { AnalysisJobRecord, AnalysisJobStage, AnalysisJobStatus } from '../types';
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

const COLLECTION = 'analysisJobs';
const DEFAULT_JOB_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours

function normalizeAnalysisJobDoc(
  jobId: string,
  raw: Record<string, any> | undefined
): AnalysisJobRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const userId = typeof raw.userId === 'string' ? raw.userId.trim() : '';
  const status = raw.status as AnalysisJobStatus;
  if (!userId || !['pending', 'processing', 'completed', 'failed'].includes(status)) {
    return null;
  }

  let parsedResult: Record<string, any> | undefined;
  if (typeof raw.resultJson === 'string' && raw.resultJson.trim()) {
    try {
      const obj = JSON.parse(raw.resultJson);
      if (obj && typeof obj === 'object') parsedResult = obj;
    } catch {
      parsedResult = undefined;
    }
  } else if (raw.result && typeof raw.result === 'object') {
    parsedResult = raw.result;
  }

  let parsedError: { code: string; message: string } | undefined;
  if (typeof raw.errorCode === 'string' && typeof raw.errorMessage === 'string') {
    parsedError = { code: raw.errorCode, message: raw.errorMessage };
  } else if (raw.error && typeof raw.error === 'object') {
    parsedError = {
      code: String(raw.error.code || 'ANALYSIS_FAILED'),
      message: String(raw.error.message || 'Analysis failed.'),
    };
  }

  return {
    jobId: typeof raw.jobId === 'string' && raw.jobId.trim() ? raw.jobId.trim() : jobId,
    userId,
    fingerprint: typeof raw.fingerprint === 'string' ? raw.fingerprint : '',
    resumeId: typeof raw.resumeId === 'string' && raw.resumeId ? raw.resumeId : undefined,
    fileName: typeof raw.fileName === 'string' ? raw.fileName : 'Resume.pdf',
    targetRole: typeof raw.targetRole === 'string' ? raw.targetRole : '',
    experienceLevel: typeof raw.experienceLevel === 'string' ? raw.experienceLevel : 'Fresher',
    jobDescriptionProvided: Boolean(raw.jobDescriptionProvided),
    status,
    stage: (raw.stage as AnalysisJobStage) || 'upload_validated',
    stageLabel: typeof raw.stageLabel === 'string' ? raw.stageLabel : 'Processing...',
    progress: Number.isFinite(Number(raw.progress)) ? Number(raw.progress) : 10,
    attemptNumber: Number.isFinite(Number(raw.attemptNumber)) ? Number(raw.attemptNumber) : 1,
    createdAtMs: Number(raw.createdAtMs || Date.now()),
    updatedAtMs: Number(raw.updatedAtMs || Date.now()),
    expiresAtMs: Number(raw.expiresAtMs || Date.now() + DEFAULT_JOB_TTL_MS),
    ...(parsedResult ? { result: parsedResult } : {}),
    ...(parsedError ? { error: parsedError } : {}),
  };
}

export class JobPersistenceError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(message: string, code = 'JOB_PERSISTENCE_FAILED', statusCode = 503) {
    super(message);
    this.name = 'JobPersistenceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class AnalysisJobRepository {
  private readonly store: DurableJsonStore<AnalysisJobRecord>;

  constructor(options?: { filePath?: string; disableDisk?: boolean }) {
    this.store = new DurableJsonStore<AnalysisJobRecord>('analysis-jobs.json', options);
  }

  private async persistRemote(job: AnalysisJobRecord, idToken?: string): Promise<boolean> {
    if (!shouldUseRemoteFirestore(idToken)) return false;
    const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
    if (!authToken) return false;

    const payload: Record<string, any> = {
      jobId: job.jobId,
      userId: job.userId,
      fingerprint: job.fingerprint,
      ...(job.resumeId ? { resumeId: job.resumeId } : {}),
      fileName: job.fileName,
      targetRole: job.targetRole,
      experienceLevel: job.experienceLevel,
      jobDescriptionProvided: job.jobDescriptionProvided,
      status: job.status,
      stage: job.stage,
      stageLabel: job.stageLabel,
      progress: job.progress,
      attemptNumber: job.attemptNumber,
      createdAtMs: job.createdAtMs,
      updatedAtMs: job.updatedAtMs,
      expiresAtMs: job.expiresAtMs,
      ...(job.result ? { resultJson: JSON.stringify(job.result) } : {}),
      ...(job.error
        ? { errorCode: job.error.code, errorMessage: job.error.message }
        : {}),
    };

    const write = buildFirestoreWrite(COLLECTION, job.jobId, payload);
    const commitRes = await commitFirestoreWrites([write], authToken);
    return commitRes.ok;
  }

  async create(job: Omit<AnalysisJobRecord, 'expiresAtMs'>, idToken?: string): Promise<AnalysisJobRecord> {
    const fullJob: AnalysisJobRecord = {
      ...job,
      expiresAtMs: job.createdAtMs + DEFAULT_JOB_TTL_MS,
    };
    this.store.set(fullJob.jobId, fullJob);

    const cfg = getServerConfig();
    try {
      const remoteOk = await this.persistRemote(fullJob, idToken);
      if (cfg.persistentStateMode === 'firestore' && !remoteOk) {
        this.store.delete(fullJob.jobId);
        throw new JobPersistenceError(
          'Unable to create analysis job in Firestore. Check Firebase service-account configuration and database rules.',
          'JOB_PERSISTENCE_FAILED',
          503
        );
      }
    } catch (err) {
      if (err instanceof JobPersistenceError) {
        throw err;
      }
      if (cfg.persistentStateMode === 'firestore') {
        this.store.delete(fullJob.jobId);
        throw new JobPersistenceError(
          'Unable to create analysis job in Firestore due to a database connection error.',
          'JOB_PERSISTENCE_FAILED',
          503
        );
      }
    }

    return fullJob;
  }

  async updateStage(
    jobId: string,
    updates: Partial<
      Pick<
        AnalysisJobRecord,
        'status' | 'stage' | 'stageLabel' | 'progress' | 'result' | 'error' | 'fileName'
      >
    >,
    idToken?: string
  ): Promise<AnalysisJobRecord | undefined> {
    const existing = this.store.get(jobId);
    if (!existing) return undefined;

    // Never allow intermediate processing ticks to overwrite a terminal job state
    if (
      (existing.status === 'completed' || existing.status === 'failed') &&
      updates.status !== 'completed' &&
      updates.status !== 'failed'
    ) {
      return existing;
    }

    const updated: AnalysisJobRecord = {
      ...existing,
      ...updates,
      updatedAtMs: Date.now(),
    };
    this.store.set(jobId, updated);

    const isTerminal = updated.status === 'completed' || updated.status === 'failed';
    if (isTerminal) {
      await this.persistRemote(updated, idToken);
    } else {
      // Keep remote job stage visible across refreshes without blocking the hot analysis path
      void this.persistRemote(updated, idToken).catch(() => {});
    }
    return updated;
  }

  findActiveByFingerprint(
    userId: string,
    fingerprint: string,
    now: number = Date.now()
  ): AnalysisJobRecord | undefined {
    for (const job of this.store.values()) {
      if (
        job.userId === userId &&
        job.fingerprint === fingerprint &&
        (job.status === 'pending' || job.status === 'processing') &&
        job.expiresAtMs > now &&
        now - job.updatedAtMs < 3 * 60 * 1000
      ) {
        return job;
      }
    }
    return undefined;
  }

  async get(
    jobId: string,
    authenticatedUid: string,
    idToken?: string
  ): Promise<{ exists: boolean; owned: boolean; job?: AnalysisJobRecord }> {
    const cleanId = (jobId || '').trim();
    if (!cleanId) return { exists: false, owned: false };

    const local = this.store.get(cleanId);
    if (local) {
      if (local.userId !== authenticatedUid) {
        return { exists: true, owned: false };
      }
      return { exists: true, owned: true, job: local };
    }

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const res = await getFirestoreDocument(COLLECTION, cleanId, authToken);
        if (res.forbidden) {
          return { exists: true, owned: false };
        }
        if (res.ok && res.exists && res.data) {
          const parsed = normalizeAnalysisJobDoc(cleanId, res.data);
          if (!parsed) return { exists: false, owned: false };
          if (parsed.userId !== authenticatedUid) {
            return { exists: true, owned: false };
          }
          this.store.set(cleanId, parsed);
          return { exists: true, owned: true, job: parsed };
        }
      }
    }

    return { exists: false, owned: false };
  }

  async purgeUser(uid: string, idToken?: string): Promise<void> {
    for (const [id, job] of Array.from(this.store.entries())) {
      if (job.userId === uid) {
        this.store.delete(id);
      }
    }

    if (shouldUseRemoteFirestore(idToken)) {
      const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
      if (authToken) {
        const docs = await queryFirestoreByField(COLLECTION, 'userId', uid, authToken, 100);
        for (const d of docs) {
          await deleteFirestoreDocument(COLLECTION, d.id, authToken);
        }
      }
    }
  }

  clear(): void {
    this.store.clear();
  }
}

export const analysisJobRepository = new AnalysisJobRepository();
