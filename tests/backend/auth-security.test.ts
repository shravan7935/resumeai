import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import {
  app,
  verifyFirebaseToken,
  verifyResumeOwnership,
  getAuthenticatedAnalysis,
  getAuthenticatedJobMatch,
  recentAnalysesCache,
} from '../../server';

describe('Authentication & Zero-Trust Security Verification', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    recentAnalysesCache.clear();
  });

  describe('verifyFirebaseToken', () => {
    it('rejects null, undefined, or empty tokens', async () => {
      expect(await verifyFirebaseToken(null as any)).toBeNull();
      expect(await verifyFirebaseToken(undefined as any)).toBeNull();
      expect(await verifyFirebaseToken('')).toBeNull();
      expect(await verifyFirebaseToken('   ')).toBeNull();
    });

    it('rejects fabricated or malformed tokens that do not match 3-part JWT structure', async () => {
      expect(await verifyFirebaseToken('local-session:user-123')).toBeNull();
      expect(await verifyFirebaseToken('random-unverified-string')).toBeNull();
      expect(await verifyFirebaseToken('part1.part2')).toBeNull();
      expect(await verifyFirebaseToken('part1.part2.part3.extra')).toBeNull();
      expect(await verifyFirebaseToken('invalid$chars!.token@payload.sig#')).toBeNull();
    });

    it('rejects token when Google Identity Toolkit returns error or empty users array', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => ({ error: { message: 'INVALID_ID_TOKEN' } }),
      });
      vi.stubGlobal('fetch', mockFetch);

      const fakeJwt = 'header.payload.signature';
      const result = await verifyFirebaseToken(fakeJwt);
      expect(result).toBeNull();
      expect(mockFetch).toHaveBeenCalled();
    });

    it('successfully extracts UID when Google Identity Toolkit validates token', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          users: [{ localId: 'verified-user-456' }],
        }),
      });
      vi.stubGlobal('fetch', mockFetch);

      const validJwt = 'validHeader123.validPayload456.validSignature789';
      const result = await verifyFirebaseToken(validJwt);
      expect(result).toBe('verified-user-456');
    });
  });

  describe('verifyResumeOwnership (Fail-Closed Zero-Trust)', () => {
    it('fails closed when resumeId, authenticatedUid, or idToken is missing', async () => {
      expect(await verifyResumeOwnership('', 'user-1', 'token')).toEqual({ exists: false, owned: false });
      expect(await verifyResumeOwnership('res-1', '', 'token')).toEqual({ exists: false, owned: false });
      expect(await verifyResumeOwnership('res-1', 'user-1', '')).toEqual({ exists: false, owned: false });
    });

    it('returns exists: false, owned: false when document is not found (404)', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      });
      vi.stubGlobal('fetch', mockFetch);

      const result = await verifyResumeOwnership('non-existent-res', 'user-1', 'valid-token');
      expect(result).toEqual({ exists: false, owned: false });
    });

    it('returns exists: true, owned: false when document belongs to another user', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          fields: {
            userId: { stringValue: 'different-user-999' },
            fileName: { stringValue: 'Secret_Resume.pdf' },
          },
        }),
      });
      vi.stubGlobal('fetch', mockFetch);

      const result = await verifyResumeOwnership('res-123', 'user-1', 'valid-token');
      expect(result.exists).toBe(true);
      expect(result.owned).toBe(false);
    });

    it('returns exists: true, owned: true when document owner matches requester', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          fields: {
            userId: { stringValue: 'user-1' },
            fileName: { stringValue: 'My_Resume.pdf' },
            targetRole: { stringValue: 'Frontend Engineer' },
          },
        }),
      });
      vi.stubGlobal('fetch', mockFetch);

      const result = await verifyResumeOwnership('res-123', 'user-1', 'valid-token');
      expect(result.exists).toBe(true);
      expect(result.owned).toBe(true);
      expect(result.fileName).toBe('My_Resume.pdf');
    });
  });

  describe('getAuthenticatedAnalysis (Fail-Closed Cache & DB)', () => {
    it('rejects cached analysis if cached record belongs to another user', async () => {
      recentAnalysesCache.set('analysis-101', {
        id: 'analysis-101',
        userId: 'other-user-789',
        targetRole: 'Architect',
      });

      const result = await getAuthenticatedAnalysis('analysis-101', 'requester-user-123', 'dummy-token');
      expect(result.exists).toBe(true);
      expect(result.owned).toBe(false);
    });

    it('accepts cached analysis when owner matches requester', async () => {
      recentAnalysesCache.set('analysis-202', {
        id: 'analysis-202',
        userId: 'owner-user-555',
        targetRole: 'Data Scientist',
      });

      const result = await getAuthenticatedAnalysis('analysis-202', 'owner-user-555', 'dummy-token');
      expect(result.exists).toBe(true);
      expect(result.owned).toBe(true);
      expect(result.data.targetRole).toBe('Data Scientist');
    });

    it('fails closed on network or Firestore error', async () => {
      const mockFetch = vi.fn().mockRejectedValue(new Error('Connection reset by peer'));
      vi.stubGlobal('fetch', mockFetch);

      const result = await getAuthenticatedAnalysis('analysis-303', 'user-1', 'token-1');
      expect(result).toEqual({ exists: false, owned: false });
    });
  });

  describe('Protected Endpoints Authorization Enforcement', () => {
    it('POST /api/analyze-resume returns 401 when Authorization header is missing', async () => {
      const res = await request(app)
        .post('/api/analyze-resume')
        .send({ resumeText: 'Sample text' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('POST /api/skill-gap returns 401 when token is invalid or fabricated', async () => {
      const res = await request(app)
        .post('/api/skill-gap')
        .set('Authorization', 'Bearer invalid.fabricated.token')
        .send({ resumeId: 'res-1', targetRole: 'DevOps' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    });

    it('DELETE /api/account returns 401 when Authorization header is missing', async () => {
      const res = await request(app).delete('/api/account');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    });

    it('POST /api/cover-letter/export/pdf returns 401 when Authorization header is missing', async () => {
      const res = await request(app)
        .post('/api/cover-letter/export/pdf')
        .send({ letterBody: 'Cover letter body text' });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('enforces HTTP 405 Method Not Allowed on invalid verbs', async () => {
      const getRes = await request(app).get('/api/cover-letter');
      expect(getRes.status).toBe(405);
      expect(getRes.headers.allow).toContain('POST');

      const postRes = await request(app).post('/api/account');
      expect(postRes.status).toBe(405);
      expect(postRes.headers.allow).toContain('DELETE');
    });
  });
});
