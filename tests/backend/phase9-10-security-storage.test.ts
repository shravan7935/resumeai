import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import PDFDocument from 'pdfkit';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { app, resetGeminiClient, userAiRequestTimestamps, activeOperationLocks } from '../../server';
import { getServerConfig, resolveTrustProxyConfig, validateStorageConfig } from '../../server/config/env';
import { createIpRateLimitMiddleware, resolveClientIp } from '../../server/middleware/rateLimitMiddleware';
import { rateLimitRepository } from '../../server/repositories/rateLimitRepository';
import { LocalDiskResumeFileStorageProvider } from '../../server/services/resumeStorageService';
import { createResumeStorageControllers } from '../../server/controllers/resumeStorageController';
import { ResumeMetadataRepository } from '../../server/repositories/resumeMetadataRepository';
import { notificationRepository } from '../../server/repositories/notificationRepository';
import * as authRepository from '../../server/repositories/authRepository';

const mockGenerateContent = vi.fn();

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  class MockGoogleGenAI {
    apiKey: string;
    models: { generateContent: any };
    constructor(config: { apiKey: string }) {
      this.apiKey = config.apiKey;
      this.models = { generateContent: mockGenerateContent };
    }
  }
  return { ...actual, GoogleGenAI: MockGoogleGenAI };
});

function createPdfBuffer(text: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.text(text);
    doc.end();
  });
}

describe('Phase 9 & Phase 10 — API Rate Limiting, Health Hardening & Storage Resilience', () => {
  const originalEnv = process.env;
  let tempRoot: string;

  beforeEach(async () => {
    vi.restoreAllMocks();
    mockGenerateContent.mockReset();
    process.env = { ...originalEnv };
    resetGeminiClient();
    userAiRequestTimestamps.clear();
    activeOperationLocks.clear();
    tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'resumeai-p910-'));
    process.env.RESUME_STORAGE_DIR = path.join(tempRoot, 'resumes');
    process.env.STATE_STORAGE_DIR = path.join(tempRoot, 'state');
    process.env.PERSISTENT_STATE_MODE = 'local';
  });

  afterEach(async () => {
    process.env = originalEnv;
    resetGeminiClient();
    userAiRequestTimestamps.clear();
    await fs.promises.rm(tempRoot, { recursive: true, force: true });
  });

  describe('Phase 9 — Centralized Rate Limiting & Health Endpoint Hardening', () => {
    it('allows requests within limits, emits rate-limit headers, and resets cleanly after window expiry', () => {
      const start = 1_700_000_000_000;
      const d1 = rateLimitRepository.checkAndRecordDetailedSync('test-bucket:uid-reset', {
        maxRequests: 2,
        windowMs: 60_000,
        now: start,
      });
      expect(d1.allowed).toBe(true);
      expect(d1.limit).toBe(2);
      expect(d1.remaining).toBe(1);

      const d2 = rateLimitRepository.checkAndRecordDetailedSync('test-bucket:uid-reset', {
        maxRequests: 2,
        windowMs: 60_000,
        now: start + 1000,
      });
      expect(d2.allowed).toBe(true);
      expect(d2.remaining).toBe(0);

      const blocked = rateLimitRepository.checkAndRecordDetailedSync('test-bucket:uid-reset', {
        maxRequests: 2,
        windowMs: 60_000,
        now: start + 2000,
      });
      expect(blocked.allowed).toBe(false);
      expect(blocked.retryAfterSeconds).toBe(58);

      // After 60s window expires, quota resets
      const resetOk = rateLimitRepository.checkAndRecordDetailedSync('test-bucket:uid-reset', {
        maxRequests: 2,
        windowMs: 60_000,
        now: start + 61_000,
      });
      expect(resetOk.allowed).toBe(true);
      expect(resetOk.remaining).toBe(1);
    });

    it('enforces per-user isolation, Retry-After headers, and distinct route category quotas', async () => {
      process.env.RATE_LIMIT_STORAGE_WRITE_MAX = '2';
      process.env.RATE_LIMIT_ACCOUNT_DELETE_MAX = '1';
      process.env.RATE_LIMIT_EXPORT_PDF_MAX = '2';
      process.env.RATE_LIMIT_NOTIFICATION_MAX = '2';

      const uidA = 'uid-rate-user-a';
      const uidB = 'uid-rate-user-b';

      vi.spyOn(authRepository, 'verifyFirebaseToken').mockImplementation(async (token: string) => {
        if (token === 'tokenA') return uidA;
        if (token === 'tokenB') return uidB;
        return null;
      });

      const pdfBuf = await createPdfBuffer('Experienced TypeScript backend engineer.');

      // User A hits storage write limit of 2
      const up1 = await request(app)
        .post('/api/resumes')
        .set('Authorization', 'Bearer tokenA')
        .field('targetRole', 'Backend Engineer')
        .field('experienceLevel', 'Senior')
        .attach('resume', pdfBuf, 'a1.pdf');
      expect(up1.status).toBe(201);
      expect(up1.headers['x-ratelimit-limit']).toBe('2');

      const pdfBuf2 = await createPdfBuffer('Second distinct resume content for rate limit check.');
      const up2 = await request(app)
        .post('/api/resumes')
        .set('Authorization', 'Bearer tokenA')
        .field('targetRole', 'Backend Engineer')
        .field('experienceLevel', 'Senior')
        .attach('resume', pdfBuf2, 'a2.pdf');
      expect(up2.status).toBe(201);

      const up3Blocked = await request(app)
        .post('/api/resumes')
        .set('Authorization', 'Bearer tokenA')
        .field('targetRole', 'Backend Engineer')
        .field('experienceLevel', 'Senior')
        .attach('resume', pdfBuf2, 'a3.pdf');
      expect(up3Blocked.status).toBe(429);
      expect(up3Blocked.body.error.code).toBe('RATE_LIMITED');
      expect(Number(up3Blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      // Never leak UID or IP in error payload
      expect(JSON.stringify(up3Blocked.body)).not.toContain(uidA);

      // User B must remain unaffected by User A's limit
      const upUserB = await request(app)
        .post('/api/resumes')
        .set('Authorization', 'Bearer tokenB')
        .field('targetRole', 'Backend Engineer')
        .field('experienceLevel', 'Senior')
        .attach('resume', pdfBuf, 'b1.pdf');
      expect(upUserB.status).toBe(201);

      // Cover letter PDF export throttled at 2
      for (let i = 0; i < 2; i++) {
        const expOk = await request(app)
          .post('/api/cover-letter/export/pdf')
          .set('Authorization', 'Bearer tokenA')
          .send({ letterBody: 'Dear Hiring Manager,\nI am excited to apply.' });
        expect(expOk.status).toBe(200);
      }
      const expBlocked = await request(app)
        .post('/api/cover-letter/export/pdf')
        .set('Authorization', 'Bearer tokenA')
        .send({ letterBody: 'Dear Hiring Manager,\nI am excited to apply.' });
      expect(expBlocked.status).toBe(429);
      expect(Number(expBlocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

      // Notification event throttled at 2
      for (let i = 0; i < 2; i++) {
        const notifOk = await request(app)
          .post('/api/notifications/events')
          .set('Authorization', 'Bearer tokenB')
          .send({
            applicationId: `app-${i}`,
            company: 'Acme',
            role: 'Engineer',
            status: 'submitted',
          });
        expect(notifOk.status).toBe(200);
      }
      const notifBlocked = await request(app)
        .post('/api/notifications/events')
        .set('Authorization', 'Bearer tokenB')
        .send({
          applicationId: 'app-3',
          company: 'Acme',
          role: 'Engineer',
          status: 'submitted',
        });
      expect(notifBlocked.status).toBe(429);
      expect(Number(notifBlocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);

      // Account deletion throttled at 1
      const del1 = await request(app)
        .delete('/api/account')
        .set('Authorization', 'Bearer tokenA');
      expect(del1.status).toBe(200);

      const del2Blocked = await request(app)
        .delete('/api/account')
        .set('Authorization', 'Bearer tokenA');
      expect(del2Blocked.status).toBe(429);
      expect(Number(del2Blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    });

    it('enforces IP-level throttling, rejects unauthenticated floods, and ignores spoofed X-Forwarded-For when TRUST_PROXY=false', async () => {
      process.env.TRUST_PROXY = 'false';
      process.env.RATE_LIMIT_IP_MAX_PER_WINDOW = '2';

      const untrustedIpApp = express();
      untrustedIpApp.set('trust proxy', false);
      untrustedIpApp.use('/limited', createIpRateLimitMiddleware('ai'), (_req, res) =>
        res.status(401).json({ error: 'AUTH_REQUIRED' })
      );

      // Attacker rotates spoofed X-Forwarded-For headers — must be ignored when TRUST_PROXY=false
      const r1 = await request(untrustedIpApp)
        .post('/limited')
        .set('X-Forwarded-For', '203.0.113.10');
      expect(r1.status).toBe(401);

      const r2 = await request(untrustedIpApp)
        .post('/limited')
        .set('X-Forwarded-For', '203.0.113.11');
      expect(r2.status).toBe(401);

      const r3Blocked = await request(untrustedIpApp)
        .post('/limited')
        .set('X-Forwarded-For', '203.0.113.12');
      expect(r3Blocked.status).toBe(429);
      expect(Number(r3Blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(r3Blocked.body)).not.toContain('127.0.0.1');

      // With TRUST_PROXY=1, legitimate distinct client X-Forwarded-For IPs are isolated
      process.env.TRUST_PROXY = '1';
      userAiRequestTimestamps.clear();

      const trustedIpApp = express();
      trustedIpApp.set('trust proxy', resolveTrustProxyConfig('1'));
      trustedIpApp.use('/limited', createIpRateLimitMiddleware('ai'), (req, res) =>
        res.status(200).json({ clientIp: resolveClientIp(req, getServerConfig()) })
      );

      expect(
        (await request(trustedIpApp).post('/limited').set('X-Forwarded-For', '198.51.100.1')).status
      ).toBe(200);
      expect(
        (await request(trustedIpApp).post('/limited').set('X-Forwarded-For', '198.51.100.1')).status
      ).toBe(200);
      expect(
        (await request(trustedIpApp).post('/limited').set('X-Forwarded-For', '198.51.100.1')).status
      ).toBe(429);

      // Different forwarded IP still allowed
      const otherIp = await request(trustedIpApp)
        .post('/limited')
        .set('X-Forwarded-For', '198.51.100.2');
      expect(otherIp.status).toBe(200);
      expect(otherIp.body.clientIp).toBe('198.51.100.2');
    });

    it('hardens /api/health to minimal public output and gates /api/health/diagnostics behind HEALTH_DIAGNOSTICS_TOKEN', async () => {
      delete process.env.HEALTH_DIAGNOSTICS_TOKEN;

      const pubHealth = await request(app).get('/api/health');
      expect(pubHealth.status).toBe(200);
      expect(pubHealth.body.status).toBe('ok');
      expect(pubHealth.body.service).toBe('ResumeAI Backend');
      expect(pubHealth.body.metrics).toBeUndefined();
      expect(pubHealth.body.readiness).toBeUndefined();
      expect(pubHealth.body.uptimeSeconds).toBeUndefined();

      // Disabled when token unset
      const diagDisabled = await request(app).get('/api/health/diagnostics');
      expect(diagDisabled.status).toBe(403);
      expect(diagDisabled.body.error.code).toBe('DIAGNOSTICS_DISABLED');

      // Requires matching token when enabled
      process.env.HEALTH_DIAGNOSTICS_TOKEN = 'super-secret-ops-diag-token';
      const diagUnauth = await request(app).get('/api/health/diagnostics');
      expect(diagUnauth.status).toBe(401);

      const diagWrong = await request(app)
        .get('/api/health/diagnostics')
        .set('X-Diagnostics-Token', 'wrong-token');
      expect(diagWrong.status).toBe(401);

      const diagOk = await request(app)
        .get('/api/health/diagnostics')
        .set('X-Diagnostics-Token', 'super-secret-ops-diag-token');
      expect(diagOk.status).toBe(200);
      expect(diagOk.body.readiness.storage.writable).toBe(true);
      expect(JSON.stringify(diagOk.body)).not.toContain('super-secret-ops-diag-token');
      expect(JSON.stringify(diagOk.body)).not.toContain(tempRoot);
    });

    it('rejects JWT tokens passed via ?token= query parameter on protected endpoints', async () => {
      vi.spyOn(authRepository, 'verifyFirebaseToken').mockResolvedValue('uid-query-token');
      const res = await request(app).get('/api/notifications/status?token=header.payload.sig');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });
  });

  describe('Phase 10 — Storage Reliability, Error Containment & Recovery Resilience', () => {
    it('validates unsafe storage directories and performs writability + stale temp file cleanup', async () => {
      const cfg = getServerConfig();
      expect(() => validateStorageConfig(cfg)).not.toThrow();

      expect(() =>
        validateStorageConfig({
          ...cfg,
          resumeStorageDir: path.join(process.cwd(), 'public', 'resumes'),
        })
      ).toThrow(/public\//i);

      expect(() =>
        validateStorageConfig({
          ...cfg,
          resumeStorageDir: 'C:\\Users\\demo\\OneDrive\\resumes',
        })
      ).toThrow(/OneDrive/i);

      const provider = new LocalDiskResumeFileStorageProvider(path.join(tempRoot, 'resumes'));
      const writableCheck = await provider.checkWritable();
      expect(writableCheck.writable).toBe(true);

      // Seed a committed file, a fresh temp upload, and an old crashed temp upload
      const uid = 'uid-temp-cleanup';
      const pdfBuf = await createPdfBuffer('Durable resume binary');
      const stored = await provider.putObject({
        uid,
        objectId: 'res-keep',
        ext: 'pdf',
        buffer: pdfBuf,
        mimeType: 'application/pdf',
        contentHash: 'abc123',
      });

      const userDir = path.join(tempRoot, 'resumes', uid);
      const staleTmp = path.join(userDir, '.upload-res-crashed-old.tmp');
      const freshTmp = path.join(userDir, '.upload-res-active-new.tmp');
      await fs.promises.writeFile(staleTmp, 'partial');
      await fs.promises.writeFile(freshTmp, 'partial');
      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
      await fs.promises.utimes(staleTmp, twoHoursAgo, twoHoursAgo);

      const cleanedCount = await provider.cleanupStaleTempFiles(60 * 60 * 1000);
      expect(cleanedCount).toBe(1);
      expect(fs.existsSync(staleTmp)).toBe(false);
      expect(fs.existsSync(freshTmp)).toBe(true);
      expect(await provider.existsObject(stored.storageKey, uid)).toBe(true);
    });

    it('handles ENOSPC and EACCES safely without leaking filesystem paths', async () => {
      const uid = 'uid-fs-errors';
      vi.spyOn(authRepository, 'verifyFirebaseToken').mockResolvedValue(uid);

      const storageProvider = new LocalDiskResumeFileStorageProvider(path.join(tempRoot, 'resumes'));
      const metadataRepository = new ResumeMetadataRepository(path.join(tempRoot, 'state'));
      const controllers = createResumeStorageControllers({ storageProvider, metadataRepository });

      const testApp = express();
      testApp.post('/upload', controllers.uploadResume);
      testApp.get('/download/:resumeId', controllers.downloadResume);

      // 1. Simulate ENOSPC during putObject
      vi.spyOn(storageProvider, 'putObject').mockRejectedValueOnce(
        Object.assign(new Error(`ENOSPC: no space left on device, open '${tempRoot}\\secret.tmp'`), {
          code: 'ENOSPC',
        })
      );

      // Mock express req.file via multer-like test route
      const diskFullApp = express();
      diskFullApp.post('/upload', (req, res, next) => {
        req.file = {
          originalname: 'Resume.pdf',
          mimetype: 'application/pdf',
          buffer: Buffer.from('%PDF-1.4 simulated pdf content'),
          size: 30,
        } as any;
        req.body = { targetRole: 'SWE', experienceLevel: 'Mid' };
        next();
      }, controllers.uploadResume);

      const enospcRes = await request(diskFullApp)
        .post('/upload')
        .set('Authorization', 'Bearer token');
      expect(enospcRes.status).toBe(507);
      expect(enospcRes.body.error.code).toBe('STORAGE_CAPACITY_EXCEEDED');
      expect(JSON.stringify(enospcRes.body)).not.toContain(tempRoot);

      // 2. Simulate EACCES during getObject
      await metadataRepository.save({
        id: 'res-eacces',
        userId: uid,
        fileName: 'Resume.pdf',
        fileType: 'application/pdf',
        fileSize: 30,
        storageProvider: 'backend_fs',
        storageKey: `users/${uid}/resumes/res-eacces.pdf`,
        storagePath: `users/${uid}/resumes/res-eacces/Resume.pdf`,
        downloadUrl: '',
        targetRole: 'SWE',
        experienceLevel: 'Mid',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      vi.spyOn(storageProvider, 'getObject').mockRejectedValueOnce(
        Object.assign(new Error(`EACCES: permission denied, open '${tempRoot}\\res-eacces.pdf'`), {
          code: 'EACCES',
        })
      );

      const eaccesRes = await request(testApp)
        .get('/download/res-eacces')
        .set('Authorization', 'Bearer token');
      expect(eaccesRes.status).toBe(503);
      expect(eaccesRes.body.error.code).toBe('STORAGE_UNAVAILABLE');
      expect(JSON.stringify(eaccesRes.body)).not.toContain(tempRoot);
    });

    it('continues local resume cleanup even when a remote purge fails during interrupted DELETE /api/account', async () => {
      const uid = 'uid-interrupted-delete';
      vi.spyOn(authRepository, 'verifyFirebaseToken').mockResolvedValue(uid);

      const pdfBuf = await createPdfBuffer('User file that must still be purged.');
      const upRes = await request(app)
        .post('/api/resumes')
        .set('Authorization', 'Bearer valid-tok')
        .field('targetRole', 'Developer')
        .field('experienceLevel', 'Mid')
        .attach('resume', pdfBuf, 'Cleanup_Check.pdf');
      expect(upRes.status).toBe(201);

      const storageProvider = new LocalDiskResumeFileStorageProvider(path.join(tempRoot, 'resumes'));
      expect((await storageProvider.getUserUsage(uid)).fileCount).toBe(1);

      // Force remote notification purge failure while local disk purge must still run
      vi.spyOn(notificationRepository, 'purgeUser').mockRejectedValueOnce(
        new Error('Simulated Firestore outage during purge')
      );

      const delRes = await request(app)
        .delete('/api/account')
        .set('Authorization', 'Bearer valid-tok');
      expect(delRes.status).toBe(503);
      expect(delRes.body.error.code).toBe('PARTIAL_PURGE_ERROR');

      // Local resume directory must already be cleanly removed despite remote failure
      expect((await storageProvider.getUserUsage(uid)).fileCount).toBe(0);
    });
  });
});
