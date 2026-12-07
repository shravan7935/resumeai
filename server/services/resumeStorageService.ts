import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  detectServerlessRuntime,
  getServerConfig,
  isUnsafeResumeStorageDir,
} from '../config/env';
import { SupportedResumeExtension } from '../utils/fileValidation';

export interface StoredResumeObject {
  storageProvider: 'backend_fs';
  storageKey: string;
  contentHash: string;
  sizeBytes: number;
  mimeType: string;
}

export interface PutResumeObjectParams {
  uid: string;
  objectId: string;
  ext: SupportedResumeExtension;
  buffer: Buffer;
  mimeType: string;
  contentHash: string;
}

export interface ResumeFileStorageProvider {
  readonly providerName: 'backend_fs';
  putObject(params: PutResumeObjectParams): Promise<StoredResumeObject>;
  getObject(storageKey: string, expectedUid: string): Promise<Buffer>;
  existsObject(storageKey: string, expectedUid: string): Promise<boolean>;
  deleteObject(storageKey: string, expectedUid: string): Promise<boolean>;
  purgeUser(uid: string): Promise<{ deletedFiles: number }>;
  getUserUsage(uid: string): Promise<{ fileCount: number; totalBytes: number }>;
  getBaseDir(): string;
  checkWritable?(): Promise<{ writable: boolean; errorCode?: string }>;
  cleanupStaleTempFiles?(maxAgeMs?: number): Promise<number>;
}

const SAFE_UID_PATTERN = /^[A-Za-z0-9._-]{3,128}$/;
const SAFE_OBJECT_ID_PATTERN = /^[A-Za-z0-9._-]{3,128}$/;
const STORAGE_KEY_PATTERN = /^users\/([A-Za-z0-9._-]{3,128})\/resumes\/([A-Za-z0-9._-]{3,128})\.(pdf|docx)$/;

export function isValidStorageUid(uid: string): boolean {
  return Boolean(uid && SAFE_UID_PATTERN.test(uid) && !uid.includes('..'));
}

export function buildBackendStorageKey(
  uid: string,
  objectId: string,
  ext: SupportedResumeExtension
): string {
  if (!isValidStorageUid(uid)) {
    throw new Error('Invalid user identifier for resume storage.');
  }
  if (!objectId || !SAFE_OBJECT_ID_PATTERN.test(objectId) || objectId.includes('..')) {
    throw new Error('Invalid object identifier for resume storage.');
  }
  return `users/${uid}/resumes/${objectId}.${ext}`;
}

export function parseBackendStorageKey(storageKey: string): {
  uid: string;
  objectId: string;
  ext: SupportedResumeExtension;
} | null {
  const match = STORAGE_KEY_PATTERN.exec((storageKey || '').trim());
  if (!match) return null;
  const [, uid, objectId, ext] = match;
  if (uid.includes('..') || objectId.includes('..')) return null;
  return {
    uid,
    objectId,
    ext: ext as SupportedResumeExtension,
  };
}

export class LocalDiskResumeFileStorageProvider implements ResumeFileStorageProvider {
  readonly providerName = 'backend_fs' as const;
  private readonly customBaseDir?: string;

  constructor(baseDir?: string) {
    this.customBaseDir = baseDir ? path.resolve(baseDir) : undefined;
  }

  getBaseDir(): string {
    const resolved = path.resolve(this.customBaseDir || getServerConfig().resumeStorageDir);
    const safety = isUnsafeResumeStorageDir(resolved);
    if (safety.unsafe) {
      throw new Error(safety.reason || 'Unsafe resume storage directory configuration.');
    }
    return resolved;
  }

  private resolveUserDir(uid: string): string {
    if (!isValidStorageUid(uid)) {
      throw new Error('Forbidden or invalid user directory identifier.');
    }
    const baseDir = this.getBaseDir();
    const userDir = path.resolve(baseDir, uid);
    if (!userDir.startsWith(baseDir + path.sep)) {
      throw new Error('Path traversal detected resolving user storage directory.');
    }
    return userDir;
  }

  private resolveObjectPath(storageKey: string, expectedUid: string): string {
    const parsed = parseBackendStorageKey(storageKey);
    if (!parsed) {
      throw new Error('Malformed resume storage key.');
    }
    if (!expectedUid || parsed.uid !== expectedUid) {
      throw new Error('Cross-user storage key access denied.');
    }
    const userDir = this.resolveUserDir(expectedUid);
    const targetPath = path.resolve(userDir, `${parsed.objectId}.${parsed.ext}`);
    if (!targetPath.startsWith(userDir + path.sep)) {
      throw new Error('Path traversal detected resolving resume object path.');
    }
    return targetPath;
  }

  async putObject(params: PutResumeObjectParams): Promise<StoredResumeObject> {
    const storageKey = buildBackendStorageKey(params.uid, params.objectId, params.ext);
    const targetPath = this.resolveObjectPath(storageKey, params.uid);
    const userDir = path.dirname(targetPath);
    await fs.promises.mkdir(userDir, { recursive: true, mode: 0o700 });

    const tempPath = path.join(
      userDir,
      `.upload-${params.objectId}-${crypto.randomUUID()}.tmp`
    );

    try {
      await fs.promises.writeFile(tempPath, params.buffer, { mode: 0o600 });
      await fs.promises.rename(tempPath, targetPath);
    } catch (err) {
      try {
        await fs.promises.unlink(tempPath);
      } catch {
        // Ignore cleanup failure of missing temp file
      }
      throw err;
    }

    return {
      storageProvider: this.providerName,
      storageKey,
      contentHash: params.contentHash,
      sizeBytes: params.buffer.length,
      mimeType: params.mimeType,
    };
  }

  async getObject(storageKey: string, expectedUid: string): Promise<Buffer> {
    const targetPath = this.resolveObjectPath(storageKey, expectedUid);
    return await fs.promises.readFile(targetPath);
  }

  async existsObject(storageKey: string, expectedUid: string): Promise<boolean> {
    try {
      const targetPath = this.resolveObjectPath(storageKey, expectedUid);
      const stat = await fs.promises.stat(targetPath);
      return stat.isFile();
    } catch {
      return false;
    }
  }

  async deleteObject(storageKey: string, expectedUid: string): Promise<boolean> {
    const targetPath = this.resolveObjectPath(storageKey, expectedUid);
    try {
      await fs.promises.unlink(targetPath);
      return true;
    } catch (err: any) {
      if (err?.code === 'ENOENT') {
        return false;
      }
      throw err;
    }
  }

  async purgeUser(uid: string): Promise<{ deletedFiles: number }> {
    const userDir = this.resolveUserDir(uid);
    let deletedFiles = 0;

    try {
      const entries = await fs.promises.readdir(userDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile()) {
          await fs.promises.unlink(path.join(userDir, entry.name));
          deletedFiles++;
        }
      }
      await fs.promises.rm(userDir, { recursive: true, force: true });
    } catch (err: any) {
      if (err?.code !== 'ENOENT') {
        throw err;
      }
    }

    return { deletedFiles };
  }

  async getUserUsage(uid: string): Promise<{ fileCount: number; totalBytes: number }> {
    const userDir = this.resolveUserDir(uid);
    let fileCount = 0;
    let totalBytes = 0;

    try {
      const entries = await fs.promises.readdir(userDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile() && !entry.name.startsWith('.upload-')) {
          const stat = await fs.promises.stat(path.join(userDir, entry.name));
          fileCount++;
          totalBytes += stat.size;
        }
      }
    } catch (err: any) {
      if (err?.code !== 'ENOENT') {
        throw err;
      }
    }

    return { fileCount, totalBytes };
  }

  /**
   * Verifies that the private resume storage directory exists and accepts writes
   * without leaking filesystem paths to callers.
   */
  async checkWritable(): Promise<{ writable: boolean; errorCode?: string }> {
    const serverless = detectServerlessRuntime();
    if (
      !this.customBaseDir &&
      serverless.isServerless &&
      process.env.ALLOW_EPHEMERAL_SERVERLESS_STORAGE !== 'true'
    ) {
      return {
        writable: false,
        errorCode: 'SERVERLESS_STORAGE_UNSUPPORTED',
      };
    }

    try {
      const baseDir = this.getBaseDir();
      await fs.promises.mkdir(baseDir, { recursive: true, mode: 0o700 });
      const probeFile = path.join(baseDir, `.probe-${crypto.randomUUID()}.tmp`);
      await fs.promises.writeFile(probeFile, 'ok', { mode: 0o600 });
      await fs.promises.unlink(probeFile);
      return { writable: true };
    } catch (err: any) {
      return {
        writable: false,
        errorCode: typeof err?.code === 'string' ? err.code : 'STORAGE_UNWRITABLE',
      };
    }
  }

  /**
   * Removes orphaned `.upload-*.tmp` staging files left behind after crashes/restarts.
   */
  async cleanupStaleTempFiles(maxAgeMs: number = 60 * 60 * 1000): Promise<number> {
    let removed = 0;
    try {
      const baseDir = this.getBaseDir();
      const userEntries = await fs.promises.readdir(baseDir, { withFileTypes: true });
      const now = Date.now();
      for (const userEntry of userEntries) {
        if (!userEntry.isDirectory() || !isValidStorageUid(userEntry.name)) {
          continue;
        }
        const userDir = path.join(baseDir, userEntry.name);
        try {
          const files = await fs.promises.readdir(userDir, { withFileTypes: true });
          for (const file of files) {
            if (file.isFile() && file.name.startsWith('.upload-') && file.name.endsWith('.tmp')) {
              const fullPath = path.join(userDir, file.name);
              const stat = await fs.promises.stat(fullPath);
              if (now - stat.mtimeMs >= maxAgeMs) {
                await fs.promises.unlink(fullPath);
                removed++;
              }
            }
          }
        } catch {
          // Skip unreadable user directory without aborting cleanup
        }
      }
    } catch {
      // Base directory may not exist yet before first upload
    }
    return removed;
  }
}

export const defaultResumeStorageProvider = new LocalDiskResumeFileStorageProvider();
