import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app } from '../../server';
import { queryFirestoreCollection, resetServiceAccountTokenCache } from '../../server/repositories/firestoreClient';
import { verifyFirebaseSession } from '../../server/repositories/authRepository';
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
      expect((await repo.getJobById(q1.jobId!))?.status).toBe('pending');
      expect((await repo.getJobById(q1.jobId!))?.attempts).toBe(1);

      // Tick 2 before backoff elapses -> nothing processed
      const resEarly = await worker.processPendingJobs(t0 + 1000);
      expect(resEarly.processed).toBe(0);

      // Tick 3 after backoff elapses -> delivered!
      const res2 = await worker.processPendingJobs(t0 + 100_000);
      expect(res2.sent).toBe(1);
      expect((await repo.getJobById(q1.jobId!))?.status).toBe('sent');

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
      expect((await repo.getJobById(q2.jobId!))?.status).toBe('skipped');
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
      expect((await repo.getJobById(q1.jobId!))?.status).toBe('failed');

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
      expect((await repo.getJobById(q2.jobId!))?.status).toBe('expired');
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

  // -------------------------------------------------------------------------
  // 6. Remote Firestore Parity for NotificationRepository
  // -------------------------------------------------------------------------
  describe('NotificationRepository Remote Firestore Parity & Local Fallback', () => {
    function buildFirestoreJobFields(overrides: Record<string, any> = {}) {
      return {
        id: { stringValue: overrides.id || 'job-1' },
        userId: { stringValue: overrides.userId || 'user-fs-notif' },
        recipientEmail: { stringValue: overrides.recipientEmail || 'user@example.com' },
        category: { stringValue: overrides.category || 'email_alert' },
        eventType: { stringValue: overrides.eventType || 'analysis_completed' },
        dedupeKey: { stringValue: overrides.dedupeKey || 'dedupe-1' },
        subject: { stringValue: overrides.subject || 'Subject' },
        summaryText: { stringValue: overrides.summaryText || 'Summary' },
        metadataJson: { stringValue: JSON.stringify(overrides.metadata || { overallScore: 92 }) },
        status: { stringValue: overrides.status || 'pending' },
        attempts: { integerValue: String(overrides.attempts ?? 0) },
        maxAttempts: { integerValue: String(overrides.maxAttempts ?? 3) },
        nextAttemptAtMs: { integerValue: String(overrides.nextAttemptAtMs ?? 1000) },
        expiresAtMs: { integerValue: String(overrides.expiresAtMs ?? 900_000) },
        createdAtMs: { integerValue: String(overrides.createdAtMs ?? 1000) },
        updatedAtMs: { integerValue: String(overrides.updatedAtMs ?? 1000) },
        ...(overrides.processingLeaseUntilMs !== undefined
          ? { processingLeaseUntilMs: { integerValue: String(overrides.processingLeaseUntilMs) } }
          : {}),
        ...(overrides.claimToken
          ? { claimToken: { stringValue: String(overrides.claimToken) } }
          : {}),
      };
    }

    it('getProcessableJobs reads due pending and lease-expired jobs, ignores future jobs, recovers on restart, and prevents duplicate claims', async () => {
      const now = 50_000;
      const docs = new Map<
        string,
        { fields: Record<string, any>; updateTime: string }
      >([
        [
          'job-due-pending',
          {
            fields: buildFirestoreJobFields({
              id: 'job-due-pending',
              status: 'pending',
              nextAttemptAtMs: 40_000,
              createdAtMs: 1000,
            }),
            updateTime: 'v1',
          },
        ],
        [
          'job-future',
          {
            fields: buildFirestoreJobFields({
              id: 'job-future',
              status: 'pending',
              nextAttemptAtMs: 80_000,
              createdAtMs: 1100,
            }),
            updateTime: 'v1',
          },
        ],
        [
          'job-expired-lease',
          {
            fields: buildFirestoreJobFields({
              id: 'job-expired-lease',
              status: 'processing',
              nextAttemptAtMs: 1000,
              processingLeaseUntilMs: 45_000,
              createdAtMs: 1200,
              updatedAtMs: 15_000,
            }),
            updateTime: 'v1',
          },
        ],
        [
          'job-active-lease',
          {
            fields: buildFirestoreJobFields({
              id: 'job-active-lease',
              status: 'processing',
              nextAttemptAtMs: 1000,
              processingLeaseUntilMs: 90_000,
              createdAtMs: 1300,
              updatedAtMs: 49_000,
            }),
            updateTime: 'v1',
          },
        ],
      ]);

      let txCounter = 0;
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.endsWith(':runQuery')) {
            const parsed = JSON.parse(init.body);
            const filters = parsed.structuredQuery?.where?.compositeFilter?.filters || [];
            const statusFilter = filters.find((f: any) => f.fieldFilter?.field?.fieldPath === 'status')?.fieldFilter?.value?.stringValue;
            const maxNext = Number(
              filters.find((f: any) => f.fieldFilter?.field?.fieldPath === 'nextAttemptAtMs')?.fieldFilter?.value?.integerValue ?? Infinity
            );
            const matched: any[] = [];
            for (const [id, entry] of docs.entries()) {
              if (
                entry.fields.status.stringValue === statusFilter &&
                Number(entry.fields.nextAttemptAtMs.integerValue) <= maxNext
              ) {
                matched.push({
                  document: {
                    name: `projects/p/databases/(default)/documents/notificationJobs/${id}`,
                    fields: entry.fields,
                    updateTime: entry.updateTime,
                  },
                });
              }
            }
            return { ok: true, status: 200, json: async () => matched };
          }
          if (url.endsWith(':beginTransaction')) {
            txCounter++;
            return { ok: true, status: 200, json: async () => ({ transaction: `tx-${txCounter}` }) };
          }
          if (url.endsWith(':rollback')) {
            return { ok: true, status: 200, json: async () => ({}) };
          }
          if (url.endsWith(':commit')) {
            const body = JSON.parse(init.body);
            const write = body.writes[0];
            const id = write.update.name.split('/').pop()!;
            const current = docs.get(id);
            if (!current || write.currentDocument?.updateTime !== current.updateTime) {
              return { ok: false, status: 409, json: async () => ({}) };
            }
            docs.set(id, {
              fields: write.update.fields,
              updateTime: `${current.updateTime}-claimed`,
            });
            return { ok: true, status: 200, json: async () => ({}) };
          }
          if (url.includes('/notificationJobs/')) {
            const id = url.split('/notificationJobs/')[1].split('?')[0];
            const entry = docs.get(id);
            if (!entry) return { ok: false, status: 404, json: async () => ({}) };
            return {
              ok: true,
              status: 200,
              json: async () => ({ fields: entry.fields, updateTime: entry.updateTime }),
            };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        })
      );

      // Concurrent worker instances competing to claim jobs (after fresh restart / empty local store)
      const workerRepoA = new NotificationRepository({ disableDisk: true });
      const workerRepoB = new NotificationRepository({ disableDisk: true });

      const [claimedA, claimedB] = await Promise.all([
        workerRepoA.getProcessableJobs(now, 20, { forceRemote: true, idToken: 'tok-a' }),
        workerRepoB.getProcessableJobs(now, 20, { forceRemote: true, idToken: 'tok-b' }),
      ]);

      const allClaimed = [...claimedA, ...claimedB];
      const claimedIds = allClaimed.map((j) => j.id).sort();

      // Only the due pending job and expired-lease job should be claimed; zero duplicates!
      expect(claimedIds).toEqual(['job-due-pending', 'job-expired-lease']);
      expect(new Set(claimedIds).size).toBe(2);
      expect(allClaimed.every((j) => j.status === 'processing' && Boolean(j.claimToken))).toBe(true);
      expect(allClaimed.find((j) => j.id === 'job-due-pending')?.metadata).toEqual({ overallScore: 92 });
    });

    it('getUserJobs retrieves ordered persistent history, enforces user isolation, and handles empty results', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (!url.endsWith(':runQuery')) return { ok: false, status: 404, json: async () => ({}) };
          const body = JSON.parse(init.body);
          const targetUid = body.structuredQuery?.where?.fieldFilter?.value?.stringValue;

          if (targetUid === 'user-empty') {
            return { ok: true, status: 200, json: async () => [] };
          }
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                document: {
                  name: 'projects/p/databases/(default)/documents/notificationJobs/j-older',
                  fields: buildFirestoreJobFields({
                    id: 'j-older',
                    userId: 'user-owner',
                    createdAtMs: 1000,
                  }),
                },
              },
              {
                document: {
                  name: 'projects/p/databases/(default)/documents/notificationJobs/j-newer',
                  fields: buildFirestoreJobFields({
                    id: 'j-newer',
                    userId: 'user-owner',
                    createdAtMs: 2000,
                  }),
                },
              },
              {
                // Injected cross-user document to test client-side defense-in-depth isolation
                document: {
                  name: 'projects/p/databases/(default)/documents/notificationJobs/j-other-user',
                  fields: buildFirestoreJobFields({
                    id: 'j-other-user',
                    userId: 'attacker-user',
                    createdAtMs: 3000,
                  }),
                },
              },
            ],
          };
        })
      );

      const repo = new NotificationRepository({ disableDisk: true });
      const ownerJobs = await repo.getUserJobs('user-owner', { forceRemote: true, idToken: 'tok' });
      expect(ownerJobs.map((j) => j.id)).toEqual(['j-newer', 'j-older']);
      expect(ownerJobs.every((j) => j.userId === 'user-owner')).toBe(true);

      const emptyJobs = await repo.getUserJobs('user-empty', { forceRemote: true, idToken: 'tok' });
      expect(emptyJobs).toEqual([]);
    });

    it('getJobById retrieves valid remote jobs, returns undefined for missing/malformed docs, and handles REST errors', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('/notificationJobs/job-valid')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                fields: buildFirestoreJobFields({ id: 'job-valid', subject: 'Recovered Job' }),
              }),
            };
          }
          if (url.includes('/notificationJobs/job-malformed')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ fields: { status: { stringValue: 'unknown-status' } } }),
            };
          }
          if (url.includes('/notificationJobs/job-error')) {
            return { ok: false, status: 503, json: async () => ({}) };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        })
      );

      const repo = new NotificationRepository({ disableDisk: true });

      const found = await repo.getJobById('job-valid', { forceRemote: true, idToken: 'tok' });
      expect(found?.id).toBe('job-valid');
      expect(found?.subject).toBe('Recovered Job');

      expect(
        await repo.getJobById('job-missing', { forceRemote: true, idToken: 'tok' })
      ).toBeUndefined();
      expect(
        await repo.getJobById('job-malformed', { forceRemote: true, idToken: 'tok' })
      ).toBeUndefined();
      expect(
        await repo.getJobById('job-error', { forceRemote: true, idToken: 'tok' })
      ).toBeUndefined();
    });

    it('persists hourly notification rate limits atomically in Firestore, handles restarts/concurrency/expiration, and dedupes retries', async () => {
      process.env.NOTIFICATION_MAX_PER_USER_PER_HOUR = '3';
      let storedDoc: Record<string, any> | null = null;
      let storedVersion = 0;
      const txReadVersion = new Map<string, number>();
      let txCounter = 0;

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.endsWith(':beginTransaction')) {
            txCounter++;
            return { ok: true, status: 200, json: async () => ({ transaction: `rtx-${txCounter}` }) };
          }
          if (url.endsWith(':rollback')) {
            return { ok: true, status: 200, json: async () => ({}) };
          }
          if (url.includes('/notificationRateLimits/user-rate-1')) {
            const parsedUrl = new URL(url);
            const txId = parsedUrl.searchParams.get('transaction');
            if (txId) {
              txReadVersion.set(txId, storedVersion);
            }
            if (!storedDoc) {
              return { ok: false, status: 404, json: async () => ({}) };
            }
            return { ok: true, status: 200, json: async () => ({ fields: storedDoc }) };
          }
          if (url.endsWith(':commit')) {
            const body = JSON.parse(init.body);
            const txId = body.transaction;
            if (txId && txReadVersion.get(txId) !== storedVersion) {
              return { ok: false, status: 409, json: async () => ({}) };
            }
            storedDoc = body.writes[0].update.fields;
            storedVersion++;
            return { ok: true, status: 200, json: async () => ({}) };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        })
      );

      const repo1 = new NotificationRepository({ disableDisk: true });
      const baseNow = 100_000;

      expect(
        await repo1.canSendNotification('user-rate-1', baseNow, { forceRemote: true, idToken: 'tok' })
      ).toBe(true);

      await Promise.all([
        repo1.recordNotificationSent('user-rate-1', baseNow + 1, {
          forceRemote: true,
          idToken: 'tok',
          jobId: 'j1',
        }),
        repo1.recordNotificationSent('user-rate-1', baseNow + 2, {
          forceRemote: true,
          idToken: 'tok',
          jobId: 'j2',
        }),
      ]);

      // Retry replay with same jobId 'j2' must NOT double count!
      await repo1.recordNotificationSent('user-rate-1', baseNow + 3, {
        forceRemote: true,
        idToken: 'tok',
        jobId: 'j2',
      });

      // Restart simulation: new repository reads persisted Firestore rate limit state
      const repo2 = new NotificationRepository({ disableDisk: true });
      expect(
        await repo2.canSendNotification('user-rate-1', baseNow + 10, {
          forceRemote: true,
          idToken: 'tok',
        })
      ).toBe(true); // 2 < 3

      await repo2.recordNotificationSent('user-rate-1', baseNow + 10, {
        forceRemote: true,
        idToken: 'tok',
        jobId: 'j3',
      });

      // Reached cap of 3
      expect(
        await repo2.canSendNotification('user-rate-1', baseNow + 20, {
          forceRemote: true,
          idToken: 'tok',
        })
      ).toBe(false);

      // After 1 hour window expires, user is allowed again
      expect(
        await repo2.canSendNotification('user-rate-1', baseNow + 60 * 60 * 1000 + 50, {
          forceRemote: true,
          idToken: 'tok',
        })
      ).toBe(true);
    });

    it('operates fully in PERSISTENT_STATE_MODE=local using DurableJsonStore without Firebase credentials or network calls', async () => {
      process.env.PERSISTENT_STATE_MODE = 'local';
      process.env.NOTIFICATION_MAX_PER_USER_PER_HOUR = '2';
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);

      const jobsFilePath = createTempFile('local-jobs.json');
      const deliveriesFilePath = createTempFile('local-deliveries.json');
      const windowFilePath = createTempFile('local-window.json');

      const repo1 = new NotificationRepository({
        jobsFilePath,
        deliveriesFilePath,
        windowFilePath,
      });

      await repo1.enqueueJob({
        id: 'local-job-1',
        userId: 'local-user-1',
        recipientEmail: 'local@example.com',
        category: 'email_alert',
        eventType: 'analysis_completed',
        dedupeKey: 'local-dedupe-1',
        subject: 'Offline Job',
        summaryText: 'Saved locally',
        metadata: { offline: true },
        status: 'pending',
        attempts: 0,
        maxAttempts: 3,
        nextAttemptAtMs: 1000,
        expiresAtMs: 500_000,
        createdAtMs: 1000,
        updatedAtMs: 1000,
      });

      await repo1.recordNotificationSent('local-user-1', 2000, { jobId: 'local-job-prev' });

      // Simulate restart loading from DurableJsonStore files on disk
      const repo2 = new NotificationRepository({
        jobsFilePath,
        deliveriesFilePath,
        windowFilePath,
      });

      const history = await repo2.getUserJobs('local-user-1');
      expect(history.map((j) => j.id)).toEqual(['local-job-1']);
      expect((await repo2.getJobById('local-job-1'))?.subject).toBe('Offline Job');
      expect(await repo2.canSendNotification('local-user-1', 2500)).toBe(true);

      const claimed = await repo2.getProcessableJobs(3000, 10);
      expect(claimed).toHaveLength(1);
      expect(claimed[0].status).toBe('processing');

      // Zero external Firestore REST calls occurred in local mode
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('enforces local lock expiration without Firebase credentials in PERSISTENT_STATE_MODE=local', async () => {
      process.env.PERSISTENT_STATE_MODE = 'local';
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

      const filePath = createTempFile('local-locks.json');
      const locks = new LockRepository({ filePath });

      const first = await locks.acquire('user-1:op', 'analyze', 'user-1', undefined, {
        now: 1000,
        ttlMs: 500,
      });
      expect(first?.backend).toBe('local');

      // Concurrent acquire before expiry fails
      expect(
        await locks.acquire('user-1:op', 'analyze', 'user-1', undefined, { now: 1200, ttlMs: 500 })
      ).toBeNull();

      // Restarted repository takes over expired lock after TTL elapses
      const locksAfterRestart = new LockRepository({ filePath });
      const recovered = await locksAfterRestart.acquire('user-1:op', 'analyze', 'user-1', undefined, {
        now: 1600,
        ttlMs: 500,
      });
      expect(recovered?.backend).toBe('local');
      expect(recovered?.ownerToken).not.toBe(first?.ownerToken);
    });

    it('persists enqueueJob, updateJob, markDelivered, and purges only target user remote notification data', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });
      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
        private_key: privateKey,
        token_uri: 'https://oauth2.googleapis.com/token',
      });
      resetServiceAccountTokenCache();

      const commits: Array<{ path: string; fields: Record<string, any> }> = [];
      const deletedPaths: string[] = [];

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.includes('oauth2.googleapis.com/token')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ access_token: 'sa-tok-purge', expires_in: 3600 }),
            };
          }
          if (url.endsWith(':commit')) {
            const body = JSON.parse(init.body);
            for (const w of body.writes) {
              if (w.update) {
                commits.push({ path: w.update.name, fields: w.update.fields });
              }
            }
            return { ok: true, status: 200, json: async () => ({}) };
          }
          if (url.endsWith(':runQuery')) {
            const body = JSON.parse(init.body);
            const col = body.structuredQuery?.from?.[0]?.collectionId;
            if (col === 'notificationJobs') {
              return {
                ok: true,
                status: 200,
                json: async () => [
                  {
                    document: {
                      name: 'projects/p/databases/(default)/documents/notificationJobs/job-purge-1',
                      fields: { userId: { stringValue: 'user-purge-target' } },
                    },
                  },
                ],
              };
            }
            if (col === 'notificationDeliveries') {
              return {
                ok: true,
                status: 200,
                json: async () => [
                  {
                    document: {
                      name: 'projects/p/databases/(default)/documents/notificationDeliveries/del-purge-1',
                      fields: { userId: { stringValue: 'user-purge-target' } },
                    },
                  },
                ],
              };
            }
            return { ok: true, status: 200, json: async () => [] };
          }
          if (init?.method === 'DELETE') {
            deletedPaths.push(url);
            return { ok: true, status: 200, json: async () => ({}) };
          }
          return { ok: false, status: 404, json: async () => ({}) };
        })
      );

      const repo = new NotificationRepository({ disableDisk: true });
      const job = {
        id: 'job-purge-1',
        userId: 'user-purge-target',
        recipientEmail: 'purge@example.com',
        category: 'email_alert' as const,
        eventType: 'analysis_completed' as const,
        dedupeKey: 'dedupe-purge-1',
        subject: 'Done',
        summaryText: 'Completed',
        metadata: { score: 91 },
        status: 'pending' as const,
        attempts: 0,
        maxAttempts: 3,
        nextAttemptAtMs: 1000,
        expiresAtMs: 900_000,
        createdAtMs: 1000,
        updatedAtMs: 1000,
      };

      await repo.enqueueJob(job);
      await repo.updateJob({ ...job, status: 'sent', sentAtMs: 2000, updatedAtMs: 2000 });
      await repo.markDelivered(job.dedupeKey, job.userId);
      await repo.purgeUser('user-purge-target');

      expect(commits.some((c) => c.path.endsWith('/notificationJobs/job-purge-1'))).toBe(true);
      expect(commits.some((c) => c.path.endsWith('/notificationDeliveries/' + c.path.split('/').pop()))).toBe(true);
      expect(deletedPaths.some((p) => p.includes('/notificationJobs/job-purge-1'))).toBe(true);
      expect(deletedPaths.some((p) => p.includes('/notificationDeliveries/del-purge-1'))).toBe(true);
      expect(deletedPaths.some((p) => p.includes('/notificationRateLimits/user-purge-target'))).toBe(true);

      // Strict firestore mode surfaces failures cleanly when remote writes fail
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('oauth2.googleapis.com/token')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ access_token: 'sa-tok-purge', expires_in: 3600 }),
            };
          }
          return { ok: false, status: 503, json: async () => ({}) };
        })
      );
      await expect(repo.enqueueJob({ ...job, id: 'job-fail-remote' })).rejects.toThrow(
        /Failed to persist notification job/i
      );

      // Strict firestore mode surfaces Firestore REST error reason (e.g. 403 SERVICE_DISABLED) on query failure
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string) => {
          if (url.includes('oauth2.googleapis.com/token')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ access_token: 'sa-tok-purge', expires_in: 3600 }),
            };
          }
          return {
            ok: false,
            status: 403,
            json: async () => [
              {
                error: {
                  code: 403,
                  status: 'PERMISSION_DENIED',
                  message: 'Cloud Firestore API has not been used in project ai-resume-analyzer-e1d58 before or it is disabled.',
                  details: [{ reason: 'SERVICE_DISABLED' }],
                },
              },
            ],
          };
        })
      );
      await expect(repo.getProcessableJobs(Date.now(), 20)).rejects.toThrow(
        /HTTP 403 \/ SERVICE_DISABLED.*Cloud Firestore API has not been used/i
      );
    });
  });

  // -------------------------------------------------------------------------
  // 7. Health Readiness Diagnostics (Safe Persistence, Service Account & Email)
  // -------------------------------------------------------------------------
  describe('/api/health Readiness Diagnostics', () => {
    const diagToken = 'test-internal-diag-secret-token-phase9';

    beforeEach(() => {
      resetServiceAccountTokenCache();
      process.env.HEALTH_DIAGNOSTICS_TOKEN = diagToken;
    });

    it('keeps public /api/health minimal while reporting readiness safely on authenticated /api/health/diagnostics', async () => {
      process.env.PERSISTENT_STATE_MODE = 'local';
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
      delete process.env.EMAIL_PROVIDER;
      delete process.env.RESEND_API_KEY;
      delete process.env.SENDGRID_API_KEY;
      delete process.env.EMAIL_WEBHOOK_URL;
      process.env.EMAIL_FROM = 'Unrelated <noreply@example.com>';

      const publicRes = await request(app).get('/api/health');
      expect(publicRes.status).toBe(200);
      expect(publicRes.body.status).toBe('ok');
      expect(publicRes.body.service).toBe('ResumeAI Backend');
      expect(publicRes.body.metrics).toBeUndefined();
      expect(publicRes.body.readiness).toBeUndefined();

      const res = await request(app)
        .get('/api/health/diagnostics')
        .set('X-Diagnostics-Token', diagToken);

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ok');
      expect(res.body.service).toBe('ResumeAI Backend');
      expect(typeof res.body.uptimeSeconds).toBe('number');
      expect(res.body.metrics).toBeDefined();
      expect(res.body.readiness.persistence).toEqual({
        mode: 'local',
        configuredMode: 'local',
        serviceAccount: 'not_configured',
      });
      expect(res.body.readiness.emailProvider).toEqual({
        status: 'disabled',
        configured: false,
        provider: 'disabled',
      });
      expect(typeof res.body.readiness.storage.writable).toBe('boolean');
    });

    it('detects invalid service account credentials and missing email API keys without exposing secrets', async () => {
      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = '{invalid-json';
      process.env.EMAIL_PROVIDER = 'resend';
      delete process.env.RESEND_API_KEY;

      const res = await request(app)
        .get('/api/health/diagnostics')
        .set('X-Diagnostics-Token', diagToken);

      expect(res.status).toBe(200);
      // Even with PERSISTENT_STATE_MODE=firestore, invalid credentials must not falsely claim active Firestore
      expect(res.body.readiness.persistence).toEqual({
        mode: 'local',
        configuredMode: 'firestore',
        serviceAccount: 'invalid',
      });
      expect(res.body.readiness.emailProvider).toEqual({
        status: 'disabled',
        configured: false,
        provider: 'disabled',
      });
      const bodyStr = JSON.stringify(res.body);
      expect(bodyStr).not.toContain('invalid-json');
    });

    it('reports firestore mode and configured email provider when authenticated, caching probes and leaking no secrets', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      const serviceAccountJson = JSON.stringify({
        client_email: 'worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
        private_key: privateKey,
        token_uri: 'https://oauth2.googleapis.com/token',
      });

      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = serviceAccountJson;
      process.env.EMAIL_PROVIDER = 'resend';
      process.env.RESEND_API_KEY = 're_super_secret_test_key_value';

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ access_token: 'secret-oauth-token-123', expires_in: 3600 }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const res1 = await request(app)
        .get('/api/health/diagnostics')
        .set('X-Diagnostics-Token', diagToken);
      const res2 = await request(app)
        .get('/api/health/diagnostics')
        .set('X-Diagnostics-Token', diagToken);

      expect(res1.status).toBe(200);
      expect(res1.body.readiness.persistence).toEqual({
        mode: 'firestore',
        configuredMode: 'firestore',
        serviceAccount: 'authenticated',
      });
      expect(res1.body.readiness.emailProvider).toEqual({
        status: 'configured',
        configured: true,
        provider: 'resend',
      });
      // Cached OAuth probe should only hit token endpoint once across both diagnostics checks
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const serialized = JSON.stringify(res2.body);
      expect(serialized).not.toContain('secret-oauth-token-123');
      expect(serialized).not.toContain('re_super_secret_test_key_value');
      expect(serialized).not.toContain('PRIVATE KEY');
      expect(serialized).not.toContain('worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com');
    });

    it('reports temporarily_unavailable when valid service account cannot reach Google OAuth endpoint', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
        private_key: privateKey,
        token_uri: 'https://oauth2.googleapis.com/token',
      });
      delete process.env.EMAIL_PROVIDER;
      delete process.env.RESEND_API_KEY;

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 503,
          json: async () => ({}),
        })
      );

      const res = await request(app)
        .get('/api/health/diagnostics')
        .set('X-Diagnostics-Token', diagToken);

      expect(res.status).toBe(200);
      expect(res.body.readiness.persistence).toEqual({
        mode: 'local',
        configuredMode: 'firestore',
        serviceAccount: 'temporarily_unavailable',
      });
      const bodyStr = JSON.stringify(res.body);
      expect(bodyStr).not.toContain('PRIVATE KEY');
      expect(bodyStr).not.toContain('worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com');
    });

    it('loads FIREBASE_SERVICE_ACCOUNT_JSON cleanly from a local JSON file path', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      const saFilePath = createTempFile('firebase-service-account.json');
      fs.writeFileSync(
        saFilePath,
        JSON.stringify({
          client_email: 'file-worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
          private_key: privateKey,
          token_uri: 'https://oauth2.googleapis.com/token',
        }),
        'utf8'
      );

      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = saFilePath;
      delete process.env.EMAIL_PROVIDER;

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ access_token: 'file-oauth-token-456', expires_in: 3600 }),
        })
      );

      const res = await request(app)
        .get('/api/health/diagnostics')
        .set('X-Diagnostics-Token', diagToken);

      expect(res.status).toBe(200);
      expect(res.body.readiness.persistence).toEqual({
        mode: 'firestore',
        configuredMode: 'firestore',
        serviceAccount: 'authenticated',
      });
      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('file-oauth-token-456');
      expect(serialized).not.toContain('PRIVATE KEY');
      expect(serialized).not.toContain('file-worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com');
    });
  });

  // -------------------------------------------------------------------------
  // 8. Firestore Client Query Error Preservation & NotificationWorker Resilience
  // -------------------------------------------------------------------------
  describe('Firestore Client Query Diagnostics & NotificationWorker Resilience', () => {
    beforeEach(() => {
      resetServiceAccountTokenCache();
    });

    it('preserves network exceptions, timeouts, non-JSON HTTP errors, and invalid payloads while sanitizing secrets', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      // 1. TimeoutError from AbortSignal.timeout
      const timeoutErr = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(timeoutErr));

      const timeoutRes = await queryFirestoreCollection(
        'notificationJobs',
        { filters: [{ fieldPath: 'status', op: 'EQUAL', value: 'pending' }] },
        'ya29.secret-access-token-12345'
      );
      expect(timeoutRes.ok).toBe(false);
      expect(timeoutRes.status).toBe(504);
      expect(timeoutRes.errorReason).toBe('TIMEOUT');
      expect(timeoutRes.errorMessage).toContain('timed out');

      // 2. Network / socket failure with nested cause code
      const netErr = Object.assign(new TypeError('fetch failed'), {
        cause: { code: 'ECONNRESET', message: 'Connection reset using Bearer ya29.secret-access-token-12345' },
      });
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(netErr));

      const netRes = await queryFirestoreCollection(
        'notificationJobs',
        { filters: [{ fieldPath: 'status', op: 'EQUAL', value: 'pending' }] },
        'ya29.secret-access-token-12345'
      );
      expect(netRes.ok).toBe(false);
      expect(netRes.status).toBe(503);
      expect(netRes.errorReason).toBe('ECONNRESET');
      expect(netRes.errorMessage).not.toContain('ya29.secret-access-token-12345');

      // 3. Non-JSON 502 error response from proxy
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 502,
          statusText: 'Bad Gateway',
          text: async () => 'Upstream proxy error with Bearer secret-token-xyz',
        })
      );
      const http502Res = await queryFirestoreCollection(
        'notificationJobs',
        { filters: [{ fieldPath: 'status', op: 'EQUAL', value: 'pending' }] },
        'secret-token-xyz'
      );
      expect(http502Res.ok).toBe(false);
      expect(http502Res.status).toBe(502);
      expect(http502Res.errorMessage).toContain('Upstream proxy error');
      expect(http502Res.errorMessage).not.toContain('secret-token-xyz');

      // 4. Non-array 200 payload from :runQuery
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ unexpected: true }),
        })
      );
      const invalidPayloadRes = await queryFirestoreCollection(
        'notificationJobs',
        { filters: [{ fieldPath: 'status', op: 'EQUAL', value: 'pending' }] },
        'tok'
      );
      expect(invalidPayloadRes.ok).toBe(false);
      expect(invalidPayloadRes.errorReason).toBe('INVALID_RESPONSE');

      const allWarnArgs = warnSpy.mock.calls.flat().join(' ');
      expect(allWarnArgs).not.toContain('ya29.secret-access-token-12345');
      expect(allWarnArgs).not.toContain('secret-token-xyz');
      warnSpy.mockRestore();
    });

    it('preserves pending query results when processing query fails partially in strict Firestore mode', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'partial-worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
        private_key: privateKey,
        token_uri: 'https://oauth2.googleapis.com/token',
      });

      const pendingJobFields = {
        id: { stringValue: 'job-partial-ok' },
        userId: { stringValue: 'user-partial-1' },
        recipientEmail: { stringValue: 'partial@example.com' },
        category: { stringValue: 'email_alert' },
        eventType: { stringValue: 'analysis_completed' },
        dedupeKey: { stringValue: 'dedupe-partial-1' },
        subject: { stringValue: 'Partial Subject' },
        summaryText: { stringValue: 'Partial Summary' },
        metadataJson: { stringValue: JSON.stringify({ overallScore: 88 }) },
        status: { stringValue: 'pending' },
        attempts: { integerValue: '0' },
        maxAttempts: { integerValue: '3' },
        nextAttemptAtMs: { integerValue: '1000' },
        expiresAtMs: { integerValue: '999999' },
        createdAtMs: { integerValue: '1000' },
        updatedAtMs: { integerValue: '1000' },
      };

      const docs = new Map<string, { fields: Record<string, any>; updateTime: string }>([
        ['job-partial-ok', { fields: pendingJobFields, updateTime: 'u1' }],
      ]);

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.includes('oauth2.googleapis.com/token')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ access_token: 'sa-partial-tok', expires_in: 3600 }),
            };
          }
          if (url.endsWith(':runQuery')) {
            const parsed = JSON.parse(init.body);
            const filters = parsed.structuredQuery?.where?.compositeFilter?.filters || [];
            const statusFilter = filters.find(
              (f: any) => f.fieldFilter?.field?.fieldPath === 'status'
            )?.fieldFilter?.value?.stringValue;

            if (statusFilter === 'processing') {
              return {
                ok: false,
                status: 500,
                text: async () =>
                  JSON.stringify([{ error: { code: 500, status: 'INTERNAL', message: 'Transient backend error' } }]),
              };
            }
            const entry = docs.get('job-partial-ok')!;
            return {
              ok: true,
              status: 200,
              json: async () => [
                {
                  document: {
                    name: 'projects/p/databases/(default)/documents/notificationJobs/job-partial-ok',
                    fields: entry.fields,
                    updateTime: entry.updateTime,
                  },
                },
              ],
            };
          }
          if (url.endsWith(':beginTransaction')) {
            return { ok: true, status: 200, json: async () => ({ transaction: 'tx-partial' }) };
          }
          if (url.includes('/notificationJobs/job-partial-ok')) {
            const entry = docs.get('job-partial-ok')!;
            return { ok: true, status: 200, json: async () => ({ fields: entry.fields, updateTime: entry.updateTime }) };
          }
          if (url.endsWith(':commit')) {
            const body = JSON.parse(init.body);
            docs.set('job-partial-ok', { fields: body.writes[0].update.fields, updateTime: 'u2' });
            return { ok: true, status: 200, json: async () => ({}) };
          }
          return { ok: false, status: 404, text: async () => '{}' };
        })
      );

      const repo = new NotificationRepository({ disableDisk: true });
      const claimed = await repo.getProcessableJobs(5000, 20);
      expect(claimed.map((j) => j.id)).toEqual(['job-partial-ok']);
      expect(claimed[0].status).toBe('processing');
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('throws authentication error in strict Firestore mode when OAuth2 token exchange fails', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'bad-auth-worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
        private_key: privateKey,
        token_uri: 'https://oauth2.googleapis.com/token',
      });

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          text: async () => '{"error":"invalid_grant","error_description":"Invalid JWT Signature."}',
        })
      );

      const repo = new NotificationRepository({ disableDisk: true });
      await expect(repo.getProcessableJobs(Date.now(), 20)).rejects.toThrow(
        /authentication token unavailable/i
      );
      expect(warnSpy.mock.calls.flat().join(' ')).toContain('OAuth2 token exchange failed (HTTP 401');
      warnSpy.mockRestore();
    });

    it('retrieves due jobs in NotificationWorker with retry and duplicate delivery protection in strict Firestore mode', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'e2e-worker@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
        private_key: privateKey,
        token_uri: 'https://oauth2.googleapis.com/token',
      });

      const jobDocs = new Map<string, { fields: Record<string, any>; updateTime: string }>();
      const deliveryDocs = new Map<string, { fields: Record<string, any>; updateTime: string }>();
      const rateDocs = new Map<string, { fields: Record<string, any>; updateTime: string }>();

      const makeFields = (id: string, dedupeKey: string) => ({
        id: { stringValue: id },
        userId: { stringValue: 'uid-e2e-notif' },
        recipientEmail: { stringValue: 'candidate@example.com' },
        category: { stringValue: 'email_alert' },
        eventType: { stringValue: 'analysis_completed' },
        dedupeKey: { stringValue: dedupeKey },
        subject: { stringValue: 'Resume Analysis Complete' },
        summaryText: { stringValue: 'Your resume scored 85/100.' },
        metadataJson: { stringValue: JSON.stringify({ overallScore: 85 }) },
        status: { stringValue: 'pending' },
        attempts: { integerValue: '0' },
        maxAttempts: { integerValue: '3' },
        nextAttemptAtMs: { integerValue: '1000' },
        expiresAtMs: { integerValue: '9999999' },
        createdAtMs: { integerValue: '1000' },
        updatedAtMs: { integerValue: '1000' },
      });

      jobDocs.set('job-e2e-1', { fields: makeFields('job-e2e-1', 'dedupe-same'), updateTime: 'v1' });
      jobDocs.set('job-e2e-dup', { fields: makeFields('job-e2e-dup', 'dedupe-same'), updateTime: 'v1' });

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.includes('oauth2.googleapis.com/token')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ access_token: 'sa-e2e-tok', expires_in: 3600 }),
            };
          }
          if (url.endsWith(':runQuery')) {
            const parsed = JSON.parse(init.body);
            const filters = parsed.structuredQuery?.where?.compositeFilter?.filters || [];
            const statusFilter = filters.find(
              (f: any) => f.fieldFilter?.field?.fieldPath === 'status'
            )?.fieldFilter?.value?.stringValue;
            const maxNext = Number(
              filters.find((f: any) => f.fieldFilter?.field?.fieldPath === 'nextAttemptAtMs')?.fieldFilter?.value?.integerValue ?? Infinity
            );
            const results: any[] = [];
            for (const [id, entry] of jobDocs.entries()) {
              if (
                entry.fields.status.stringValue === statusFilter &&
                Number(entry.fields.nextAttemptAtMs.integerValue) <= maxNext
              ) {
                results.push({
                  document: {
                    name: `projects/p/databases/(default)/documents/notificationJobs/${id}`,
                    fields: entry.fields,
                    updateTime: entry.updateTime,
                  },
                });
              }
            }
            return { ok: true, status: 200, json: async () => results };
          }
          if (url.endsWith(':beginTransaction')) {
            return { ok: true, status: 200, json: async () => ({ transaction: `tx-${Math.random()}` }) };
          }
          if (url.endsWith(':rollback')) {
            return { ok: true, status: 200, json: async () => ({}) };
          }
          if (url.endsWith(':commit')) {
            const body = JSON.parse(init.body);
            for (const write of body.writes) {
              if (write.update?.name) {
                const parts = write.update.name.split('/');
                const id = parts.pop()!;
                const col = parts.pop()!;
                const target = col === 'notificationJobs' ? jobDocs : col === 'notificationDeliveries' ? deliveryDocs : rateDocs;
                target.set(id, { fields: write.update.fields, updateTime: `v-${Date.now()}-${Math.random()}` });
              }
            }
            return { ok: true, status: 200, json: async () => ({}) };
          }
          if (url.includes('/notificationJobs/')) {
            const id = url.split('/notificationJobs/')[1].split('?')[0];
            const entry = jobDocs.get(id);
            return entry
              ? { ok: true, status: 200, json: async () => ({ fields: entry.fields, updateTime: entry.updateTime }) }
              : { ok: false, status: 404, text: async () => '{}' };
          }
          if (url.includes('/notificationDeliveries/')) {
            const id = url.split('/notificationDeliveries/')[1].split('?')[0];
            const entry = deliveryDocs.get(id);
            return entry
              ? { ok: true, status: 200, json: async () => ({ fields: entry.fields, updateTime: entry.updateTime }) }
              : { ok: false, status: 404, text: async () => '{}' };
          }
          if (url.includes('/notificationRateLimits/')) {
            const id = url.split('/notificationRateLimits/')[1].split('?')[0];
            const entry = rateDocs.get(id);
            return entry
              ? { ok: true, status: 200, json: async () => ({ fields: entry.fields, updateTime: entry.updateTime }) }
              : { ok: false, status: 404, text: async () => '{}' };
          }
          return { ok: false, status: 404, text: async () => '{}' };
        })
      );

      let emailCallCount = 0;
      const flakyThenSuccessProvider: EmailProviderAdapter = {
        providerName: 'mock-e2e',
        isConfigured: () => true,
        async sendEmail(): Promise<EmailDeliveryResult> {
          emailCallCount++;
          if (emailCallCount === 1) {
            return { delivered: false, retryable: true, provider: 'mock-e2e', error: 'Transient SMTP 421' };
          }
          return { delivered: true, provider: 'mock-e2e' };
        },
      };

      const repo = new NotificationRepository({ disableDisk: true });
      const locks = new LockRepository({ disableDisk: true });
      const worker = new NotificationWorker(repo, locks, flakyThenSuccessProvider, async () => null);

      // Tick 1: job-e2e-1 hits transient failure -> rescheduled; job-e2e-dup sees job-e2e-1 pending -> skipped!
      const tick1 = await worker.processPendingJobs(2000);
      expect(tick1.processed).toBe(2);
      expect(tick1.retried).toBe(1);
      expect(tick1.skipped).toBe(1);

      // Tick 2 (after retry backoff expires): job-e2e-1 succeeds cleanly -> delivered ONCE!
      const tick2 = await worker.processPendingJobs(120_000);
      expect(tick2.processed).toBe(1);
      expect(tick2.sent).toBe(1);
      expect(emailCallCount).toBe(2);
    });

    it('verifies Firebase ID tokens via service-account OAuth2 lookup without depending on Web API key referrers', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'auth-lookup@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
        private_key: privateKey,
        token_uri: 'https://oauth2.googleapis.com/token',
      });
      process.env.VITE_FIREBASE_PROJECT_ID = 'ai-resume-analyzer-e1d58';
      delete process.env.VITE_FIREBASE_API_KEY;

      let capturedUrl = '';
      let capturedAuthHeader = '';

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.includes('oauth2.googleapis.com/token')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ access_token: 'sa-auth-lookup-tok', expires_in: 3600 }),
            };
          }
          capturedUrl = url;
          capturedAuthHeader = init?.headers?.Authorization || '';
          return {
            ok: true,
            status: 200,
            json: async () => ({
              users: [{ localId: 'uid-oauth-verified', email: 'user@example.com' }],
            }),
          };
        })
      );

      const session = await verifyFirebaseSession('header.payload.sig');
      expect(session?.uid).toBe('uid-oauth-verified');
      expect(capturedUrl).toBe(
        'https://identitytoolkit.googleapis.com/v1/projects/ai-resume-analyzer-e1d58/accounts:lookup'
      );
      expect(capturedUrl).not.toContain('key=');
      expect(capturedAuthHeader).toBe('Bearer sa-auth-lookup-tok');
    });

    it('rejects disabled Firebase user accounts and preserves emailVerified status in verifyFirebaseSession', async () => {
      process.env.VITE_FIREBASE_API_KEY = 'web-key-123';
      delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (_url: string, init?: any) => {
          const parsed = JSON.parse(init?.body || '{}');
          if (parsed.idToken === 'disabled.user.jwt') {
            return {
              ok: true,
              status: 200,
              json: async () => ({
                users: [{ localId: 'uid-disabled', disabled: true, emailVerified: true }],
              }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              users: [{ localId: 'uid-active', email: 'active@example.com', emailVerified: false }],
            }),
          };
        })
      );

      expect(await verifyFirebaseSession('disabled.user.jwt')).toBeNull();
      const active = await verifyFirebaseSession('active.user.jwt');
      expect(active).toEqual({
        uid: 'uid-active',
        email: 'active@example.com',
        displayName: undefined,
        emailVerified: false,
      });
    });

    it('uses service-account OAuth tokens for rateLimits, operationLocks, and analysisCache instead of client ID tokens', async () => {
      const { privateKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });

      process.env.PERSISTENT_STATE_MODE = 'firestore';
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
        client_email: 'backend-ops@ai-resume-analyzer-e1d58.iam.gserviceaccount.com',
        private_key: privateKey,
        token_uri: 'https://oauth2.googleapis.com/token',
      });

      const authHeadersSeen: string[] = [];
      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation(async (url: string, init?: any) => {
          if (url.includes('oauth2.googleapis.com/token')) {
            return {
              ok: true,
              status: 200,
              json: async () => ({ access_token: 'sa-privileged-tok', expires_in: 3600 }),
            };
          }
          authHeadersSeen.push(String(init?.headers?.Authorization || ''));
          if (url.endsWith(':beginTransaction')) {
            return { ok: true, status: 200, json: async () => ({ transaction: 'tx-sa' }) };
          }
          if (url.endsWith(':commit')) {
            return { ok: true, status: 200, json: async () => ({}) };
          }
          return { ok: false, status: 404, text: async () => '{}' };
        })
      );

      const rateRepo = new RateLimitRepository({ disableDisk: true });
      const lockRepo = new LockRepository({ disableDisk: true });
      const cacheRepo = new AnalysisCacheRepository({ disableDisk: true });

      expect(await rateRepo.checkAndRecord('u-sa', 'client-user-jwt')).toBe(true);
      const lock = await lockRepo.acquire('u-sa:analyze:1', 'analyze', 'u-sa', 'client-user-jwt');
      expect(lock).not.toBeNull();
      await cacheRepo.set('k-sa', 'u-sa', { overallScore: 88 }, 'client-user-jwt');

      expect(authHeadersSeen.length).toBeGreaterThanOrEqual(3);
      expect(authHeadersSeen.every((h) => h === 'Bearer sa-privileged-tok')).toBe(true);
      expect(authHeadersSeen).not.toContain('Bearer client-user-jwt');
    });
  });
});
