import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  detectServerlessRuntime,
  getMissingTigrisEnvVars,
  getServerConfig,
  isUnsafeResumeStorageDir,
} from '../config/env';
import { SupportedResumeExtension } from '../utils/fileValidation';

export type ResumeStorageProviderName = 'backend_fs' | 'tigris';

export interface StoredResumeObject {
  storageProvider: ResumeStorageProviderName;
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
  readonly providerName: ResumeStorageProviderName;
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

export interface TigrisStorageOptions {
  bucket?: string;
  endpoint?: string;
  region?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  requestTimeoutMs?: number;
  maxRetries?: number;
  client?: Pick<S3Client, 'send'>;
}

function isS3NotFoundError(err: any): boolean {
  const name = String(err?.name || '');
  const code = String(err?.Code || err?.code || '');
  const status = err?.$metadata?.httpStatusCode;
  return name === 'NoSuchKey' || name === 'NotFound' || code === 'NoSuchKey' || code === 'NotFound' || status === 404;
}

function isTransientS3Error(err: any): boolean {
  const status = err?.$metadata?.httpStatusCode;
  const code = String(err?.code || err?.name || '');
  if (typeof status === 'number' && (status === 429 || status >= 500)) {
    return true;
  }
  return (
    code === 'ECONNRESET' ||
    code === 'ETIMEDOUT' ||
    code === 'EAI_AGAIN' ||
    code === 'TimeoutError' ||
    code === 'AbortError'
  );
}

async function readS3BodyToBuffer(body: any): Promise<Buffer> {
  if (!body) {
    return Buffer.alloc(0);
  }
  if (Buffer.isBuffer(body)) {
    return body;
  }
  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }
  if (typeof body.transformToByteArray === 'function') {
    const bytes = await body.transformToByteArray();
    return Buffer.from(bytes);
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | Buffer | string>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Private S3-compatible object storage provider for Tigris (`https://t3.storage.dev`).
 * All keys are strictly UID-scoped (`users/{uid}/resumes/{objectId}.{ext}`) with no public ACLs or URLs.
 */
export class TigrisResumeFileStorageProvider implements ResumeFileStorageProvider {
  readonly providerName = 'tigris' as const;
  private readonly bucket: string;
  private readonly endpoint: string;
  private readonly requestTimeoutMs: number;
  private readonly maxRetries: number;
  private readonly client: Pick<S3Client, 'send'>;

  constructor(options?: TigrisStorageOptions) {
    const cfg = getServerConfig();
    this.bucket = (options?.bucket ?? cfg.s3Bucket).trim();
    this.endpoint = (options?.endpoint ?? cfg.s3Endpoint).trim();
    const region = (options?.region ?? cfg.s3Region).trim() || 'auto';
    const accessKeyId = (options?.accessKeyId ?? cfg.s3AccessKeyId).trim();
    const secretAccessKey = (options?.secretAccessKey ?? cfg.s3SecretAccessKey).trim();
    this.requestTimeoutMs = options?.requestTimeoutMs ?? 15000;
    this.maxRetries = options?.maxRetries ?? 2;

    if (options?.client) {
      if (!this.bucket) {
        throw new Error('Missing required Tigris object storage configuration: S3_BUCKET.');
      }
      this.client = options.client;
    } else {
      const missing = getMissingTigrisEnvVars({
        s3Bucket: this.bucket,
        s3Endpoint: this.endpoint,
        s3AccessKeyId: accessKeyId,
        s3SecretAccessKey: secretAccessKey,
      });
      if (missing.length > 0) {
        throw new Error(
          `Missing required Tigris object storage configuration: ${missing.join(', ')}.`
        );
      }
      this.client = new S3Client({
        region,
        endpoint: this.endpoint,
        credentials: {
          accessKeyId,
          secretAccessKey,
        },
        maxAttempts: this.maxRetries + 1,
      });
    }
  }

  getBaseDir(): string {
    return `tigris://${this.bucket}`;
  }

  private assertUidScopedKey(storageKey: string, expectedUid: string): string {
    const parsed = parseBackendStorageKey(storageKey);
    if (!parsed) {
      throw new Error('Malformed resume storage key.');
    }
    if (!expectedUid || parsed.uid !== expectedUid) {
      throw new Error('Cross-user storage key access denied.');
    }
    return `users/${parsed.uid}/resumes/${parsed.objectId}.${parsed.ext}`;
  }

  private async sendWithRetry<T>(commandFactory: () => any, timeoutOverrideMs?: number): Promise<T> {
    let attempt = 0;
    const perAttemptTimeoutMs = timeoutOverrideMs ?? this.requestTimeoutMs;
    while (true) {
      attempt++;
      const abortSignal =
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(perAttemptTimeoutMs)
          : undefined;
      try {
        return (await this.client.send(commandFactory(), { abortSignal } as any)) as T;
      } catch (err: unknown) {
        if (attempt > this.maxRetries || !isTransientS3Error(err)) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(250 * attempt, 1000)));
      }
    }
  }

  async putObject(params: PutResumeObjectParams): Promise<StoredResumeObject> {
    const storageKey = buildBackendStorageKey(params.uid, params.objectId, params.ext);
    const putTimeoutMs = Math.max(this.requestTimeoutMs, 25000);
    await this.sendWithRetry(
      () =>
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: storageKey,
          Body: params.buffer,
          ContentType: params.mimeType,
          ContentLength: params.buffer.length,
          Metadata: {
            'content-hash': params.contentHash,
          },
        }),
      putTimeoutMs
    );

    return {
      storageProvider: this.providerName,
      storageKey,
      contentHash: params.contentHash,
      sizeBytes: params.buffer.length,
      mimeType: params.mimeType,
    };
  }

  async getObject(storageKey: string, expectedUid: string): Promise<Buffer> {
    const safeKey = this.assertUidScopedKey(storageKey, expectedUid);
    try {
      const response = await this.sendWithRetry<{ Body?: any }>(
        () =>
          new GetObjectCommand({
            Bucket: this.bucket,
            Key: safeKey,
          })
      );
      return await readS3BodyToBuffer(response?.Body);
    } catch (err: unknown) {
      if (isS3NotFoundError(err)) {
        const notFound = new Error('Resume object not found in private storage.') as Error & {
          code: string;
        };
        notFound.code = 'ENOENT';
        throw notFound;
      }
      throw err;
    }
  }

  async existsObject(storageKey: string, expectedUid: string): Promise<boolean> {
    const safeKey = this.assertUidScopedKey(storageKey, expectedUid);
    try {
      await this.sendWithRetry(
        () =>
          new HeadObjectCommand({
            Bucket: this.bucket,
            Key: safeKey,
          })
      );
      return true;
    } catch (err: unknown) {
      if (isS3NotFoundError(err)) {
        return false;
      }
      throw err;
    }
  }

  async deleteObject(storageKey: string, expectedUid: string): Promise<boolean> {
    const safeKey = this.assertUidScopedKey(storageKey, expectedUid);
    try {
      await this.sendWithRetry(
        () =>
          new DeleteObjectCommand({
            Bucket: this.bucket,
            Key: safeKey,
          })
      );
      return true;
    } catch (err: unknown) {
      if (isS3NotFoundError(err)) {
        return false;
      }
      throw err;
    }
  }

  async purgeUser(uid: string): Promise<{ deletedFiles: number }> {
    if (!isValidStorageUid(uid)) {
      throw new Error('Forbidden or invalid user directory identifier.');
    }
    const prefix = `users/${uid}/resumes/`;
    let continuationToken: string | undefined;
    let deletedFiles = 0;

    do {
      const listRes = await this.sendWithRetry<{
        Contents?: Array<{ Key?: string }>;
        IsTruncated?: boolean;
        NextContinuationToken?: string;
      }>(
        () =>
          new ListObjectsV2Command({
            Bucket: this.bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          })
      );

      const keys = (listRes?.Contents || [])
        .map((obj) => obj.Key)
        .filter((k): k is string => Boolean(k && k.startsWith(prefix)));

      if (keys.length > 0) {
        await this.sendWithRetry(
          () =>
            new DeleteObjectsCommand({
              Bucket: this.bucket,
              Delete: {
                Objects: keys.map((Key) => ({ Key })),
                Quiet: true,
              },
            })
        );
        deletedFiles += keys.length;
      }

      continuationToken = listRes?.IsTruncated ? listRes.NextContinuationToken : undefined;
    } while (continuationToken);

    return { deletedFiles };
  }

  async getUserUsage(uid: string): Promise<{ fileCount: number; totalBytes: number }> {
    if (!isValidStorageUid(uid)) {
      throw new Error('Forbidden or invalid user directory identifier.');
    }
    const prefix = `users/${uid}/resumes/`;
    let continuationToken: string | undefined;
    let fileCount = 0;
    let totalBytes = 0;

    do {
      const listRes = await this.sendWithRetry<{
        Contents?: Array<{ Key?: string; Size?: number }>;
        IsTruncated?: boolean;
        NextContinuationToken?: string;
      }>(
        () =>
          new ListObjectsV2Command({
            Bucket: this.bucket,
            Prefix: prefix,
            ContinuationToken: continuationToken,
          })
      );

      for (const obj of listRes?.Contents || []) {
        if (obj.Key && obj.Key.startsWith(prefix)) {
          fileCount++;
          totalBytes += typeof obj.Size === 'number' ? obj.Size : 0;
        }
      }

      continuationToken = listRes?.IsTruncated ? listRes.NextContinuationToken : undefined;
    } while (continuationToken);

    return { fileCount, totalBytes };
  }

  async checkWritable(): Promise<{ writable: boolean; errorCode?: string }> {
    try {
      await this.sendWithRetry(() => new HeadBucketCommand({ Bucket: this.bucket }));
      return { writable: true };
    } catch (err: any) {
      return {
        writable: false,
        errorCode:
          typeof err?.name === 'string' && err.name
            ? err.name
            : typeof err?.code === 'string'
            ? err.code
            : 'TIGRIS_UNREACHABLE',
      };
    }
  }
}

export function createResumeStorageProvider(): ResumeFileStorageProvider {
  const cfg = getServerConfig();
  if (cfg.resumeStorageProvider === 'tigris') {
    validateStorageConfigInternal(cfg);
    return new TigrisResumeFileStorageProvider();
  }
  return new LocalDiskResumeFileStorageProvider();
}

function validateStorageConfigInternal(cfg: ReturnType<typeof getServerConfig>): void {
  const missing = getMissingTigrisEnvVars(cfg);
  if (missing.length > 0) {
    throw new Error(
      `Missing required Tigris object storage configuration: ${missing.join(', ')}.`
    );
  }
}

export const defaultResumeStorageProvider: ResumeFileStorageProvider = createResumeStorageProvider();
