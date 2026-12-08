import fs from 'fs';
import path from 'path';
import { getServerConfig } from '../config/env';
import {
  buildFirestoreWrite,
  commitFirestoreWrites,
  deleteFirestoreDocument,
  getFirestoreDocument,
  queryFirestoreCollection,
  resolveAuthToken,
  shouldUseRemoteFirestore,
} from './firestoreClient';

export interface BackendResumeRecord {
  id: string;
  userId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  storageProvider: 'backend_fs' | 'tigris' | 'firebase_storage';
  storageKey?: string;
  storagePath: string;
  downloadUrl: string;
  contentHash?: string;
  targetRole: string;
  experienceLevel: string;
  jobDescription?: string;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export class ResumeMetadataPersistenceError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(message: string, code = 'METADATA_PERSISTENCE_FAILED', statusCode = 500) {
    super(message);
    this.name = 'ResumeMetadataPersistenceError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class ResumeMetadataRepository {
  private readonly customStateDir?: string;

  constructor(stateDir?: string) {
    this.customStateDir = stateDir;
  }

  private getLocalMetadataFilePath(): string {
    const stateDir = path.resolve(this.customStateDir || getServerConfig().stateStorageDir);
    return path.join(stateDir, 'resumes-metadata.json');
  }

  private async readLocalMap(): Promise<Record<string, BackendResumeRecord>> {
    const filePath = this.getLocalMetadataFilePath();
    try {
      const raw = await fs.promises.readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, BackendResumeRecord>) : {};
    } catch (err: any) {
      if (err?.code === 'ENOENT') return {};
      throw err;
    }
  }

  private async writeLocalMap(records: Record<string, BackendResumeRecord>): Promise<void> {
    const filePath = this.getLocalMetadataFilePath();
    const dir = path.dirname(filePath);
    await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
    const tempPath = `${filePath}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, JSON.stringify(records, null, 2), { mode: 0o600 });
    await fs.promises.rename(tempPath, filePath);
  }

  async listByUser(uid: string, idToken?: string): Promise<BackendResumeRecord[]> {
    const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
    if (shouldUseRemoteFirestore(idToken) && authToken) {
      const result = await queryFirestoreCollection(
        'resumes',
        {
          filters: [{ fieldPath: 'userId', op: 'EQUAL', value: uid }],
          limitCount: 100,
        },
        authToken
      );
      if (!result.ok) {
        throw new ResumeMetadataPersistenceError(
          result.errorMessage || 'Failed to list resumes from Firestore.',
          result.forbidden ? 'FORBIDDEN_RESOURCE' : 'FIRESTORE_READ_FAILED',
          result.forbidden ? 403 : 503
        );
      }
      return result.docs.map((d) => ({
        ...(d.data as BackendResumeRecord),
        id: d.id,
      }));
    }

    const map = await this.readLocalMap();
    return Object.values(map).filter((rec) => rec.userId === uid);
  }

  async getById(resumeId: string, idToken?: string): Promise<{
    exists: boolean;
    forbidden: boolean;
    record?: BackendResumeRecord;
  }> {
    const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
    if (shouldUseRemoteFirestore(idToken) && authToken) {
      const res = await getFirestoreDocument('resumes', resumeId, authToken);
      if (res.forbidden) {
        return { exists: true, forbidden: true };
      }
      if (!res.ok) {
        throw new ResumeMetadataPersistenceError(
          res.errorMessage || 'Failed to read resume metadata from Firestore.',
          'FIRESTORE_READ_FAILED',
          503
        );
      }
      if (!res.exists || !res.data) {
        return { exists: false, forbidden: false };
      }
      return {
        exists: true,
        forbidden: false,
        record: {
          ...(res.data as BackendResumeRecord),
          id: resumeId,
        },
      };
    }

    const map = await this.readLocalMap();
    const found = map[resumeId];
    if (!found) {
      return { exists: false, forbidden: false };
    }
    return { exists: true, forbidden: false, record: found };
  }

  async save(record: BackendResumeRecord, idToken?: string): Promise<void> {
    const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
    if (shouldUseRemoteFirestore(idToken) && authToken) {
      const result = await commitFirestoreWrites(
        [buildFirestoreWrite('resumes', record.id, record)],
        authToken
      );
      if (!result.ok) {
        throw new ResumeMetadataPersistenceError(
          result.errorMessage || 'Failed to save resume metadata to Firestore.',
          result.forbidden ? 'FORBIDDEN_RESOURCE' : 'FIRESTORE_WRITE_FAILED',
          result.forbidden ? 403 : 503
        );
      }
      return;
    }

    const map = await this.readLocalMap();
    map[record.id] = record;
    await this.writeLocalMap(map);
  }

  async update(
    resumeId: string,
    uid: string,
    updates: Partial<BackendResumeRecord>,
    idToken?: string
  ): Promise<BackendResumeRecord> {
    const existingLookup = await this.getById(resumeId, idToken);
    if (!existingLookup.exists) {
      throw new ResumeMetadataPersistenceError(
        'Resume record not found.',
        'RESUME_NOT_FOUND',
        404
      );
    }
    if (existingLookup.forbidden || existingLookup.record?.userId !== uid) {
      throw new ResumeMetadataPersistenceError(
        'You do not have permission to update this resume.',
        'FORBIDDEN_RESOURCE',
        403
      );
    }

    const merged: BackendResumeRecord = {
      ...existingLookup.record,
      ...updates,
      id: existingLookup.record.id,
      userId: existingLookup.record.userId,
      updatedAt: updates.updatedAt || new Date().toISOString(),
    };

    await this.save(merged, idToken);
    return merged;
  }

  async deleteRecord(resumeId: string, idToken?: string): Promise<void> {
    const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
    if (shouldUseRemoteFirestore(idToken) && authToken) {
      const ok = await deleteFirestoreDocument('resumes', resumeId, authToken);
      if (!ok) {
        throw new ResumeMetadataPersistenceError(
          'Failed to delete resume metadata from Firestore.',
          'FIRESTORE_DELETE_FAILED',
          503
        );
      }
      return;
    }

    const map = await this.readLocalMap();
    if (map[resumeId]) {
      delete map[resumeId];
      await this.writeLocalMap(map);
    }
  }

  async hasReferencingAnalyses(resumeId: string, uid: string, idToken?: string): Promise<boolean> {
    const authToken = await resolveAuthToken(idToken, { preferServiceAccount: true });
    if (shouldUseRemoteFirestore(idToken) && authToken) {
      const result = await queryFirestoreCollection(
        'analyses',
        {
          filters: [{ fieldPath: 'resumeId', op: 'EQUAL', value: resumeId }],
          limitCount: 20,
        },
        authToken
      );
      if (!result.ok) {
        throw new ResumeMetadataPersistenceError(
          result.errorMessage || 'Failed to verify referencing analyses.',
          'FIRESTORE_READ_FAILED',
          503
        );
      }
      return result.docs.some((d) => d.data?.userId === uid);
    }
    return false;
  }

  async purgeLocalUser(uid: string): Promise<number> {
    const map = await this.readLocalMap();
    let removed = 0;
    for (const [id, rec] of Object.entries(map)) {
      if (rec.userId === uid) {
        delete map[id];
        removed++;
      }
    }
    if (removed > 0) {
      await this.writeLocalMap(map);
    }
    return removed;
  }
}

export const resumeMetadataRepository = new ResumeMetadataRepository();
