import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import {
  createResumeStorageProvider,
  LocalDiskResumeFileStorageProvider,
  TigrisResumeFileStorageProvider,
} from '../../server/services/resumeStorageService';
import { getServerConfig, validateStorageConfig } from '../../server/config/env';
import { createResumeStorageControllers } from '../../server/controllers/resumeStorageController';
import { handleResumeUpload } from '../../server/middleware/uploadMiddleware';
import { ResumeMetadataRepository } from '../../server/repositories/resumeMetadataRepository';
import * as authRepo from '../../server/repositories/authRepository';
import { rateLimitRepository } from '../../server/repositories/rateLimitRepository';

function createInMemoryS3ClientMock() {
  const objects = new Map<
    string,
    { body: Buffer; contentType: string; metadata?: Record<string, string>; acl?: string }
  >();

  const send = vi.fn(async (cmd: any) => {
    if (cmd instanceof PutObjectCommand) {
      const input = cmd.input;
      objects.set(String(input.Key), {
        body: Buffer.isBuffer(input.Body) ? input.Body : Buffer.from(input.Body as Uint8Array),
        contentType: String(input.ContentType || 'application/octet-stream'),
        metadata: input.Metadata as Record<string, string> | undefined,
        acl: (input as any).ACL,
      });
      return { ETag: '"mock-etag"' };
    }

    if (cmd instanceof GetObjectCommand) {
      const entry = objects.get(String(cmd.input.Key));
      if (!entry) {
        const err = new Error('The specified key does not exist.') as Error & { name: string };
        err.name = 'NoSuchKey';
        throw err;
      }
      return {
        Body: {
          transformToByteArray: async () => new Uint8Array(entry.body),
        },
        ContentType: entry.contentType,
      };
    }

    if (cmd instanceof HeadObjectCommand) {
      const entry = objects.get(String(cmd.input.Key));
      if (!entry) {
        const err = new Error('Not found') as Error & {
          name: string;
          $metadata: { httpStatusCode: number };
        };
        err.name = 'NotFound';
        err.$metadata = { httpStatusCode: 404 };
        throw err;
      }
      return { ContentLength: entry.body.length };
    }

    if (cmd instanceof DeleteObjectCommand) {
      objects.delete(String(cmd.input.Key));
      return {};
    }

    if (cmd instanceof ListObjectsV2Command) {
      const prefix = String(cmd.input.Prefix || '');
      const contents = Array.from(objects.entries())
        .filter(([k]) => k.startsWith(prefix))
        .map(([Key, val]) => ({ Key, Size: val.body.length }));
      return { Contents: contents, IsTruncated: false };
    }

    if (cmd instanceof DeleteObjectsCommand) {
      for (const obj of cmd.input.Delete?.Objects || []) {
        if (obj.Key) {
          objects.delete(obj.Key);
        }
      }
      return {};
    }

    if (cmd instanceof HeadBucketCommand) {
      return {};
    }

    throw new Error(`Unsupported mocked S3 command: ${cmd?.constructor?.name}`);
  });

  return { send, objects };
}

function makeFakeJwt(uid: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: uid, user_id: uid })).toString('base64url');
  return `${header}.${payload}.sig`;
}

describe('Tigris S3-Compatible Private Resume Storage Integration', () => {
  const savedEnv = { ...process.env };
  const samplePdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n');
  const sampleDocx = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]),
    Buffer.from('[Content_Types].xmlword/document.xml', 'utf8'),
  ]);

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = { ...savedEnv };
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('fails clearly at startup when RESUME_STORAGE_PROVIDER=tigris and credentials are missing', () => {
    process.env.RESUME_STORAGE_PROVIDER = 'tigris';
    delete process.env.S3_BUCKET;
    delete process.env.S3_ENDPOINT;
    delete process.env.S3_ACCESS_KEY_ID;
    delete process.env.S3_SECRET_ACCESS_KEY;

    const cfg = getServerConfig();
    expect(() => validateStorageConfig(cfg)).toThrow(
      /Missing required Tigris object storage configuration: S3_BUCKET, S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY/
    );
    expect(() => createResumeStorageProvider()).toThrow(
      /Missing required Tigris object storage configuration/
    );
  });

  it('selects Tigris provider only when RESUME_STORAGE_PROVIDER=tigris and keeps local disk compatible otherwise', () => {
    delete process.env.RESUME_STORAGE_PROVIDER;
    expect(createResumeStorageProvider()).toBeInstanceOf(LocalDiskResumeFileStorageProvider);

    process.env.RESUME_STORAGE_PROVIDER = 'local';
    expect(createResumeStorageProvider()).toBeInstanceOf(LocalDiskResumeFileStorageProvider);

    process.env.RESUME_STORAGE_PROVIDER = 'tigris';
    process.env.S3_BUCKET = 'resumeai-private-test';
    process.env.S3_ENDPOINT = 'https://t3.storage.dev';
    process.env.S3_REGION = 'auto';
    process.env.S3_ACCESS_KEY_ID = 'test-access-key';
    process.env.S3_SECRET_ACCESS_KEY = 'test-secret-key';

    const provider = createResumeStorageProvider();
    expect(provider).toBeInstanceOf(TigrisResumeFileStorageProvider);
    expect(provider.providerName).toBe('tigris');
    expect(provider.getBaseDir()).toBe('tigris://resumeai-private-test');
  });

  it('supports upload, download, exists, delete, and UID-scoped private keys without public ACLs', async () => {
    const s3Mock = createInMemoryS3ClientMock();
    const provider = new TigrisResumeFileStorageProvider({
      bucket: 'resumeai-private-resumes-2026',
      endpoint: 'https://t3.storage.dev',
      client: s3Mock,
    });

    const hash = crypto.createHash('sha256').update(samplePdf).digest('hex');
    const stored = await provider.putObject({
      uid: 'uid-alice-123',
      objectId: 'res-001',
      ext: 'pdf',
      buffer: samplePdf,
      mimeType: 'application/pdf',
      contentHash: hash,
    });

    expect(stored.storageProvider).toBe('tigris');
    expect(stored.storageKey).toBe('users/uid-alice-123/resumes/res-001.pdf');
    expect(s3Mock.objects.get(stored.storageKey)?.acl).toBeUndefined();

    expect(await provider.existsObject(stored.storageKey, 'uid-alice-123')).toBe(true);
    const downloaded = await provider.getObject(stored.storageKey, 'uid-alice-123');
    expect(downloaded.equals(samplePdf)).toBe(true);

    expect(await provider.deleteObject(stored.storageKey, 'uid-alice-123')).toBe(true);
    expect(await provider.existsObject(stored.storageKey, 'uid-alice-123')).toBe(false);
  });

  it('enforces strict UID isolation and rejects path traversal on get, exists, and delete', async () => {
    const s3Mock = createInMemoryS3ClientMock();
    const provider = new TigrisResumeFileStorageProvider({
      bucket: 'resumeai-private-resumes-2026',
      endpoint: 'https://t3.storage.dev',
      client: s3Mock,
    });

    await provider.putObject({
      uid: 'uid-owner-1',
      objectId: 'res-secret',
      ext: 'pdf',
      buffer: samplePdf,
      mimeType: 'application/pdf',
      contentHash: 'hash-1',
    });

    await expect(
      provider.getObject('users/uid-owner-1/resumes/res-secret.pdf', 'uid-attacker-2')
    ).rejects.toThrow(/Cross-user storage key access denied/);
    await expect(
      provider.existsObject('users/uid-owner-1/resumes/res-secret.pdf', 'uid-attacker-2')
    ).rejects.toThrow(/Cross-user storage key access denied/);
    await expect(
      provider.deleteObject('users/uid-owner-1/resumes/res-secret.pdf', 'uid-attacker-2')
    ).rejects.toThrow(/Cross-user storage key access denied/);
    await expect(
      provider.getObject('../uid-owner-1/resumes/res-secret.pdf', 'uid-owner-1')
    ).rejects.toThrow(/Malformed resume storage key/);
  });

  it('retries transient upload/download failures and surfaces ENOENT on missing downloads', async () => {
    let attempts = 0;
    const client = {
      send: vi.fn(async (cmd: any) => {
        attempts++;
        if (cmd instanceof PutObjectCommand && attempts === 1) {
          const transient = new Error('Temporary 503') as Error & {
            $metadata: { httpStatusCode: number };
          };
          transient.$metadata = { httpStatusCode: 503 };
          throw transient;
        }
        if (cmd instanceof GetObjectCommand) {
          const err = new Error('Missing') as Error & { name: string };
          err.name = 'NoSuchKey';
          throw err;
        }
        return {};
      }),
    };

    const provider = new TigrisResumeFileStorageProvider({
      bucket: 'resumeai-private-resumes-2026',
      endpoint: 'https://t3.storage.dev',
      client,
      maxRetries: 2,
    });

    const stored = await provider.putObject({
      uid: 'uid-retry-1',
      objectId: 'res-retry',
      ext: 'docx',
      buffer: sampleDocx,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      contentHash: 'hash-retry',
    });
    expect(stored.storageKey).toBe('users/uid-retry-1/resumes/res-retry.docx');
    expect(attempts).toBe(2);

    await expect(provider.getObject(stored.storageKey, 'uid-retry-1')).rejects.toMatchObject({
      code: 'ENOENT',
    });

    // Non-transient 403 upload error fails fast without silent fallback
    const authFailClient = {
      send: vi.fn(async () => {
        const err = new Error('AccessDenied') as Error & {
          $metadata: { httpStatusCode: number };
        };
        err.$metadata = { httpStatusCode: 403 };
        throw err;
      }),
    };
    const failProvider = new TigrisResumeFileStorageProvider({
      bucket: 'resumeai-private-resumes-2026',
      endpoint: 'https://t3.storage.dev',
      client: authFailClient,
      maxRetries: 2,
    });
    await expect(
      failProvider.putObject({
        uid: 'uid-retry-1',
        objectId: 'res-fail',
        ext: 'pdf',
        buffer: samplePdf,
        mimeType: 'application/pdf',
        contentHash: 'hash-fail',
      })
    ).rejects.toThrow('AccessDenied');
  });

  it('works end-to-end on Vercel serverless mode for upload, deduplication, download, replace, delete, and account purge', async () => {
    process.env.VERCEL = '1';
    const tmpMetaDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'resumeai-tigris-meta-'));

    try {
      const s3Mock = createInMemoryS3ClientMock();
      const tigrisProvider = new TigrisResumeFileStorageProvider({
        bucket: 'resumeai-private-resumes-2026',
        endpoint: 'https://t3.storage.dev',
        client: s3Mock,
      });
      const metadataRepo = new ResumeMetadataRepository(tmpMetaDir);

      vi.spyOn(authRepo, 'verifyFirebaseToken').mockImplementation(async (token: string) => {
        const parts = token.split('.');
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
        return payload.sub || payload.user_id;
      });
      vi.spyOn(rateLimitRepository, 'checkAndRecordDetailed').mockResolvedValue({
        allowed: true,
        remaining: 10,
        limit: 30,
        retryAfterSeconds: 0,
        resetAtMs: Date.now() + 60000,
      });

      const controllers = createResumeStorageControllers({
        storageProvider: tigrisProvider,
        metadataRepository: metadataRepo,
      });

      const testApp = express();
      testApp.post('/api/resumes', handleResumeUpload, controllers.uploadResume);
      testApp.get('/api/resumes/:resumeId/download', controllers.downloadResume);
      testApp.put('/api/resumes/:resumeId/replace', handleResumeUpload, controllers.replaceResume);
      testApp.delete('/api/resumes/:resumeId', controllers.deleteResume);

      const aliceToken = makeFakeJwt('uid-alice');
      const bobToken = makeFakeJwt('uid-bob');

      // 1. Unauthenticated request returns 401
      const unauthRes = await request(testApp)
        .post('/api/resumes')
        .attach('resume', samplePdf, 'evil/../resume.pdf');
      expect(unauthRes.status).toBe(401);

      // 2. Upload PDF with dangerous filename -> sanitized metadata, UID-scoped key, no public downloadUrl
      const uploadRes = await request(testApp)
        .post('/api/resumes')
        .set('Authorization', `Bearer ${aliceToken}`)
        .field('targetRole', 'Full Stack Developer')
        .field('experienceLevel', 'Fresher')
        .attach('resume', samplePdf, '../../Sudhir_Resume.pdf');

      expect(uploadRes.status).toBe(201);
      expect(uploadRes.body.resume.storageProvider).toBe('tigris');
      expect(uploadRes.body.resume.downloadUrl).toBe('');
      expect(uploadRes.body.resume.storageKey).toMatch(/^users\/uid-alice\/resumes\/res-.*\.pdf$/);
      expect(uploadRes.body.resume.storageKey).not.toContain('Sudhir_Resume');

      const resumeId = uploadRes.body.resume.id;

      // 3. Deduplication returns existing active record
      const dupRes = await request(testApp)
        .post('/api/resumes')
        .set('Authorization', `Bearer ${aliceToken}`)
        .field('targetRole', 'Full Stack Developer')
        .field('experienceLevel', 'Fresher')
        .attach('resume', samplePdf, 'Sudhir_Resume.pdf');
      expect(dupRes.status).toBe(200);
      expect(dupRes.body.deduplicated).toBe(true);
      expect(dupRes.body.resume.id).toBe(resumeId);

      // 4. Owner download succeeds; cross-user download denied with 403
      const dlRes = await request(testApp)
        .get(`/api/resumes/${resumeId}/download`)
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(dlRes.status).toBe(200);
      expect(Buffer.from(dlRes.body).equals(samplePdf)).toBe(true);

      const bobDlRes = await request(testApp)
        .get(`/api/resumes/${resumeId}/download`)
        .set('Authorization', `Bearer ${bobToken}`);
      expect(bobDlRes.status).toBe(403);

      // 5. Replace with DOCX cleans up old PDF object and stores new DOCX
      const replaceRes = await request(testApp)
        .put(`/api/resumes/${resumeId}/replace`)
        .set('Authorization', `Bearer ${aliceToken}`)
        .attach('resume', sampleDocx, 'updated_resume.docx');
      expect(replaceRes.status).toBe(200);
      expect(replaceRes.body.resume.storageProvider).toBe('tigris');
      expect(replaceRes.body.resume.storageKey).toMatch(/\.docx$/);
      expect(s3Mock.objects.size).toBe(1);

      // 6. Account purge removes all Tigris objects for uid-alice
      const purge = await tigrisProvider.purgeUser('uid-alice');
      expect(purge.deletedFiles).toBe(1);
      expect(s3Mock.objects.size).toBe(0);

      // 7. Delete missing object cleans metadata cleanly
      const delRes = await request(testApp)
        .delete(`/api/resumes/${resumeId}?forcePermanent=true`)
        .set('Authorization', `Bearer ${aliceToken}`);
      expect(delRes.status).toBe(200);

      // 8. Large PDF within 5 MB limit (~4 MB) succeeds while >5 MB is rejected with 413
      const largePdf = Buffer.concat([samplePdf, Buffer.alloc(4 * 1024 * 1024, 0x20)]);
      const largeRes = await request(testApp)
        .post('/api/resumes')
        .set('Authorization', `Bearer ${aliceToken}`)
        .field('targetRole', 'Backend Engineer')
        .field('experienceLevel', 'Mid')
        .attach('resume', largePdf, 'large_resume.pdf');
      expect(largeRes.status).toBe(201);
      expect(largeRes.body.resume.storageProvider).toBe('tigris');

      const oversizedPdf = Buffer.concat([samplePdf, Buffer.alloc(5 * 1024 * 1024 + 1024, 0x20)]);
      const oversizedRes = await request(testApp)
        .post('/api/resumes')
        .set('Authorization', `Bearer ${aliceToken}`)
        .field('targetRole', 'Backend Engineer')
        .field('experienceLevel', 'Mid')
        .attach('resume', oversizedPdf, 'too_big.pdf');
      expect(oversizedRes.status).toBe(413);
    } finally {
      await fs.promises.rm(tmpMetaDir, { recursive: true, force: true });
    }
  });
});
