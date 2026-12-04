import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app } from '../../server';
import { RateLimitRepository } from '../../server/repositories/rateLimitRepository';
import { LockRepository } from '../../server/repositories/lockRepository';
import { AnalysisCacheRepository } from '../../server/repositories/analysisCacheRepository';
import { NotificationRepository } from '../../server/repositories/notificationRepository';
import { NotificationService } from '../../server/services/notificationService';
import { NotificationWorker } from '../../server/services/notificationWorker';
import { ConfiguredEmailProvider, EmailProviderAdapter } from '../../server/services/emailProvider';
import { EmailDeliveryResult, EmailMessage, UserNotificationProfile } from '../../server/types';

function createTempFile(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resumeai-state-test-'));
  return path.join(dir, name);
}

describe('Backend Architecture: Persistent State, Distributed Locking & Notification Delivery', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // -------------------------------------------------------------------------
  // 1. Persistent & Atomic Rate Limiting
  // -------------------------------------------------------------------------
  describe('Persistent & Atomic Rate Limiting', () => {
    it('persists rate limit state across repository restarts', async () => {
      const filePath = createTempFile('rate-limits.json');
      const repo1 = new RateLimitRepository({ filePath });

      for (let i = 0; i < 20; i++) {
        expect(await repo1.checkAndRecord('user-restart-1', undefined, { now: 1000 + i })).toBe(
          true
        );
      }
      expect(await repo1.checkAndRecord('user-restart-1', undefined, { now: 1050 })).toBe(false);

      // Simulate new server process loading from persistent store
      const repo2 = new RateLimitRepository({ filePath });
      expect(await repo2.checkAndRecord('user-restart-1', undefined, { now: 1060 })).toBe(false);

      // After 1 hour window expires, requests are allowed again
      expect(
        await repo2.checkAndRecord('user-restart-1', undefined, { now: 1000 + 60 * 60 * 1000 + 1 })
      ).toBe(true);
    });

    it('enforces rate limit accurately under concurrent requests', async () => {
      const repo = new RateLimitRepository({ disableDisk: true });
      const results = await Promise.all(
        Array.from({ length: 25 }, () => repo.checkAndRecord('user-concurrent-1'))
      );

      const allowed = results.filter(Boolean).length;
      const blocked = results.filter((r) => !r).length;
      expect(allowed).toBe(20);
      expect(blocked).toBe(5);
    });

    it('uses atomic Firestore beginTransaction + commit and retries on transaction conflict', async () => {
      const repo = new RateLimitRepository({ disableDisk: true });
      let txCount = 0;
      let commitAttempts = 0;

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string) => {
          if (url.endsWith(':beginTransaction')) {
            txCount++;
            return { ok: true, status: 200, json: async () => ({ transaction: `tx-${txCount}` }) };
          }
          if (url.includes('/rateLimits/user-fs-1')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                fields: {
                  timestamps: { arrayValue: { values: [{ integerValue: '1000' }] } },
                },
              }),
            };
          }
          if (url.endsWith(':commit')) {
            commitAttempts++;
            if (commitAttempts === 1) {
              return { ok: false, status: 409, json: async () => ({}) };
            }
            return { ok: true, status: 200, json: async () => ({}) };
          }
          return { ok: true, status: 200, json: async () => ({}) };
        })
      );

      const allowed = await repo.checkAndRecord('user-fs-1', 'valid.jwt.token', {
        forceRemote: true,
        now: 5000,
      });

      expect(allowed).toBe(true);
      expect(txCount).toBe(2);
      expect(commitAttempts).toBe(2);
    });
  });

  // -------------------------------------------------------------------------
  // 2. Distributed Locking & Expiration
  // -------------------------------------------------------------------------
  describe('Distributed Concurrency Locking', () => {
    it('allows only one concurrent instance to acquire a Firestore lock via exists=false precondition', async () => {
      const repoA = new LockRepository({ disableDisk: true });
      const repoB = new LockRepository({ disableDisk: true });

      let lockCreated = false;
      let storedOwner = '';

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.endsWith(':commit')) {
            const body = JSON.parse(init.body);
            const write = body.writes[0];
            if (write.currentDocument?.exists === false) {
              if (!lockCreated) {
                lockCreated = true;
                storedOwner = write.update.fields.ownerToken.stringValue;
                return { ok: true, status: 200, json: async () => ({}) };
              }
              return { ok: false, status: 409, json: async () => ({}) };
            }
          }
          if (url.includes('/operationLocks/')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                updateTime: '2026-12-04T10:00:00Z',
                fields: {
                  ownerToken: { stringValue: storedOwner },
                  expiresAtMs: { integerValue: String(Date.now() + 60000) },
                },
              }),
            };
          }
          return { ok: false, status: 500, json: async () => ({}) };
        })
      );

      const [resA, resB] = await Promise.all([
        repoA.acquire('user-1:analyze:abc', 'analyze', 'user-1', 'tok-a', { forceRemote: true }),
        repoB.acquire('user-1:analyze:abc', 'analyze', 'user-1', 'tok-b', { forceRemote: true }),
      ]);

      expect([Boolean(resA), Boolean(resB)].filter(Boolean)).toHaveLength(1);
    });

    it('takes over an expired lock atomically and prevents stale owner release', async () => {
      const repo = new LockRepository({ disableDisk: true });
      const now = 100_000;
      let currentOwner = 'crashed-worker-token';
      let currentUpdateTime = '2026-12-04T09:00:00Z';
      let deleted = false;

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.endsWith(':commit')) {
            const body = JSON.parse(init.body);
            const write = body.writes[0];
            if (write.currentDocument?.exists === false) {
              return { ok: false, status: 409, json: async () => ({}) };
            }
            if (write.update && write.currentDocument?.updateTime === currentUpdateTime) {
              currentOwner = write.update.fields.ownerToken.stringValue;
              currentUpdateTime = '2026-12-04T10:01:00Z';
              return { ok: true, status: 200, json: async () => ({}) };
            }
            if (write.delete && write.currentDocument?.updateTime === currentUpdateTime) {
              deleted = true;
              return { ok: true, status: 200, json: async () => ({}) };
            }
            return { ok: false, status: 412, json: async () => ({}) };
          }
          if (url.includes('/operationLocks/')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                updateTime: currentUpdateTime,
                fields: {
                  ownerToken: { stringValue: currentOwner },
                  expiresAtMs: { integerValue: String(now - 5000) }, // expired!
                },
              }),
            };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        })
      );

      // New worker atomically takes over the expired lock
      const acquired = await repo.acquire('user-1:op', 'analyze', 'user-1', 'tok-new', {
        forceRemote: true,
        now,
      });
      expect(acquired).not.toBeNull();
      expect(acquired?.ownerToken).toBe(currentOwner);

      // Stale worker attempts to release with its old ownerToken -> must NOT delete new worker's lock
      await repo.release(
        { lockKey: 'user-1:op', ownerToken: 'crashed-worker-token', backend: 'firestore' },
        'tok-old',
        { forceRemote: true }
      );
      expect(deleted).toBe(false);

      // Actual current owner releases cleanly
      await repo.release(acquired!, 'tok-new', { forceRemote: true });
      expect(deleted).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // 3. Shared Analysis Cache: Persistence, Expiration & User Isolation
  // -------------------------------------------------------------------------
  describe('Shared Analysis Cache', () => {
    it('survives restarts, expires TTL entries, and isolates entries strictly by userId', async () => {
      const filePath = createTempFile('analysis-cache.json');
      const cache1 = new AnalysisCacheRepository({ filePath });

      await cache1.set(
        'analysis-1',
        'owner-uid',
        { id: 'analysis-1', userId: 'owner-uid', overallScore: 91 },
        undefined,
        { now: 1000, ttlMs: 5000 }
      );

      const cache2 = new AnalysisCacheRepository({ filePath });

      // Cross-user access denied
      const otherAccess = await cache2.get('analysis-1', 'attacker-uid', undefined, { now: 2000 });
      expect(otherAccess).toEqual({ hit: true, owned: false });

      // Owner access succeeds within TTL
      const ownerAccess = await cache2.get('analysis-1', 'owner-uid', undefined, { now: 3000 });
      expect(ownerAccess.hit).toBe(true);
      expect(ownerAccess.owned).toBe(true);
      expect(ownerAccess.data?.overallScore).toBe(91);

      // Expired entry returns miss and is evicted
      const expiredAccess = await cache2.get('analysis-1', 'owner-uid', undefined, { now: 7000 });
      expect(expiredAccess).toEqual({ hit: false, owned: false });
    });
  });

  // -------------------------------------------------------------------------
  // 4. Notification Preferences, Retries, Dedupe, Expiration & Provider Failure
  // -------------------------------------------------------------------------
  describe('Preference-Aware Notification Service & Worker', () => {
    const enabledProfile: UserNotificationProfile = {
      uid: 'user-notif-1',
      email: 'candidate@example.com',
      displayName: 'Candidate',
      emailAlerts: true,
      matchAlerts: true,
    };

    it('respects emailAlerts and matchAlerts preferences and high match threshold', async () => {
      const repo = new NotificationRepository({ disableDisk: true });
      const service = new NotificationService(repo, async () => ({
        ...enabledProfile,
        emailAlerts: false,
        matchAlerts: true,
      }));

      // emailAlerts disabled -> analysis email is not queued
      const analysisOutcome = await service.notifyAnalysisCompleted({
        userId: 'user-notif-1',
        analysisKey: 'an-1',
        targetRole: 'Software Engineer',
        overallScore: 88,
        atsScore: 90,
      });
      expect(analysisOutcome.enqueued).toBe(false);
      expect(analysisOutcome.reason).toBe('preference_disabled');

      // matchScore < 90 -> below threshold
      const lowMatchOutcome = await service.notifyHighJobMatch({
        userId: 'user-notif-1',
        matchKey: 'jm-low',
        targetRole: 'Backend Engineer',
        matchScore: 85,
        readinessLevel: 'Good Match',
      });
      expect(lowMatchOutcome.enqueued).toBe(false);
      expect(lowMatchOutcome.reason).toBe('below_threshold');

      // matchScore >= 90 and matchAlerts enabled -> queued
      const highMatchOutcome = await service.notifyHighJobMatch({
        userId: 'user-notif-1',
        matchKey: 'jm-high',
        targetRole: 'Senior React Engineer',
        matchScore: 94,
        readinessLevel: 'Strong Match',
      });
      expect(highMatchOutcome.enqueued).toBe(true);
      expect(highMatchOutcome.reason).toBe('queued');

      // Duplicate high match event prevented
      const dupOutcome = await service.notifyHighJobMatch({
        userId: 'user-notif-1',
        matchKey: 'jm-high',
        targetRole: 'Senior React Engineer',
        matchScore: 94,
        readinessLevel: 'Strong Match',
      });
      expect(dupOutcome.enqueued).toBe(false);
      expect(dupOutcome.reason).toBe('duplicate');
    });

    it('retries transient provider failures, delivers on recovery, and handles disabled preferences at delivery time', async () => {
      const repo = new NotificationRepository({ disableDisk: true });
      const locks = new LockRepository({ disableDisk: true });
      let currentProfile: UserNotificationProfile = { ...enabledProfile };

      const service = new NotificationService(repo, async () => currentProfile);

      let sendAttempts = 0;
      const mockProvider: EmailProviderAdapter = {
        providerName: 'mock-provider',
        isConfigured: () => true,
        sendEmail: async (_msg: EmailMessage): Promise<EmailDeliveryResult> => {
          sendAttempts++;
          if (sendAttempts === 1) {
            return {
              delivered: false,
              provider: 'mock-provider',
              error: 'HTTP 503 upstream',
              retryable: true,
            };
          }
          return { delivered: true, provider: 'mock-provider', messageId: 'msg-123' };
        },
      };

      const worker = new NotificationWorker(repo, locks, mockProvider, async () => currentProfile);

      const q1 = await service.notifyAnalysisCompleted({
        userId: 'user-notif-1',
        analysisKey: 'an-retry',
        targetRole: 'Full Stack Developer',
        overallScore: 90,
        atsScore: 92,
      });
      expect(q1.enqueued).toBe(true);

      const t0 = Date.now();

      // Tick 1: transient failure -> scheduled for retry
      const res1 = await worker.processPendingJobs(t0);
      expect(res1.retried).toBe(1);
      expect(repo.getJobById(q1.jobId!)?.status).toBe('pending');
      expect(repo.getJobById(q1.jobId!)?.attempts).toBe(1);

      // Tick 2 before backoff elapses -> nothing processed
      const resEarly = await worker.processPendingJobs(t0 + 1000);
      expect(resEarly.processed).toBe(0);

      // Tick 3 after backoff elapses -> delivered!
      const res2 = await worker.processPendingJobs(t0 + 100_000);
      expect(res2.sent).toBe(1);
      expect(repo.getJobById(q1.jobId!)?.status).toBe('sent');

      // Queue another job, then disable emailAlerts before worker runs -> skipped!
      const q2 = await service.notifyApplicationMilestone({
        userId: 'user-notif-1',
        applicationId: 'app-9',
        company: 'Acme Corp',
        role: 'SWE',
        status: 'interview',
      });
      expect(q2.enqueued).toBe(true);
      currentProfile = { ...currentProfile, emailAlerts: false };

      const res3 = await worker.processPendingJobs(Date.now() + 1000);
      expect(res3.skipped).toBe(1);
      expect(repo.getJobById(q2.jobId!)?.status).toBe('skipped');
      expect(sendAttempts).toBe(2); // Provider was NOT called for q2
    });

    it('marks expired jobs as expired and fails safely when email provider is unconfigured', async () => {
      const repo = new NotificationRepository({ disableDisk: true });
      const locks = new LockRepository({ disableDisk: true });
      const service = new NotificationService(repo, async () => enabledProfile);

      delete process.env.EMAIL_PROVIDER;
      delete process.env.RESEND_API_KEY;
      delete process.env.SENDGRID_API_KEY;
      delete process.env.EMAIL_WEBHOOK_URL;

      const unconfiguredProvider = new ConfiguredEmailProvider();
      expect(unconfiguredProvider.isConfigured()).toBe(false);

      const worker = new NotificationWorker(repo, locks, unconfiguredProvider, async () => enabledProfile);

      const q1 = await service.notifyAnalysisCompleted({
        userId: 'user-notif-1',
        analysisKey: 'an-unconf',
        targetRole: 'Data Engineer',
        overallScore: 86,
        atsScore: 89,
      });
      const resFail = await worker.processPendingJobs();
      expect(resFail.failed).toBe(1);
      expect(repo.getJobById(q1.jobId!)?.status).toBe('failed');

      // Expired job check
      const q2 = await service.notifyAnalysisCompleted({
        userId: 'user-notif-1',
        analysisKey: 'an-exp',
        targetRole: 'DevOps',
        overallScore: 82,
        atsScore: 84,
      });
      const resExp = await worker.processPendingJobs(Date.now() + 48 * 60 * 60 * 1000);
      expect(resExp.expired).toBe(1);
      expect(repo.getJobById(q2.jobId!)?.status).toBe('expired');
    });
  });

  // -------------------------------------------------------------------------
  // 5. Backend Route Compatibility & Notification Endpoints
  // -------------------------------------------------------------------------
  describe('Notification & Health Route Contracts', () => {
    it('enforces authentication on /api/notifications/status and /api/notifications/events', async () => {
      const resStatus = await request(app).get('/api/notifications/status');
      expect(resStatus.status).toBe(401);

      const resEvent = await request(app).post('/api/notifications/events').send({});
      expect(resEvent.status).toBe(401);
    });

    it('returns user-scoped notification status and queues valid application milestones', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('identitytoolkit.googleapis.com')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                users: [{ localId: 'route-user-1', email: 'route@example.com' }],
              }),
            };
          }
          if (url.includes('/users/route-user-1')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                fields: {
                  email: { stringValue: 'route@example.com' },
                  emailAlerts: { booleanValue: true },
                  matchAlerts: { booleanValue: true },
                },
              }),
            };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        })
      );

      const statusRes = await request(app)
        .get('/api/notifications/status')
        .set('Authorization', 'Bearer header.payload.sig');

      expect(statusRes.status).toBe(200);
      expect(statusRes.body.success).toBe(true);
      expect(statusRes.body.data.preferences).toEqual({
        emailAlerts: true,
        matchAlerts: true,
      });

      const eventRes = await request(app)
        .post('/api/notifications/events')
        .set('Authorization', 'Bearer header.payload.sig')
        .send({
          applicationId: 'app-123',
          company: 'Stripe',
          role: 'Backend Engineer',
          status: 'interview',
        });

      expect(eventRes.status).toBe(200);
      expect(eventRes.body.success).toBe(true);
      expect(eventRes.body.data.enqueued).toBe(true);
    });
  });
});
