import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { app, recentAnalysesCache } from '../../server';

describe('Server Export Endpoints & Zero-Trust Access Control', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    recentAnalysesCache.clear();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any, init?: any) => {
      const urlStr = String(url);

      if (urlStr.includes('identitytoolkit.googleapis.com')) {
        let idToken = '';
        try {
          idToken = JSON.parse(init?.body || '{}').idToken;
        } catch {
          // ignore
        }
        if (idToken === 'bad.token.here' || idToken.includes('bad')) {
          return { ok: false, status: 400, json: async () => ({ error: { message: 'INVALID_ID_TOKEN' } }) } as any;
        }
        if (idToken === 'attacker.jwt.token') {
          return { ok: true, status: 200, json: async () => ({ users: [{ localId: 'user-attacker' }] }) } as any;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ users: [{ localId: 'user-owner' }] }),
        } as any;
      }

      if (urlStr.includes('databases') && urlStr.includes('analyses/analysis-missing')) {
        return { ok: false, status: 404, json: async () => ({}) } as any;
      }

      return { ok: false, status: 404, json: async () => ({}) } as any;
    });
  });

  describe('GET /api/analyses/:id/export/pdf', () => {
    it('returns 400 when analysis ID contains invalid characters', async () => {
      const res = await request(app).get('/api/analyses/invalid%20id$/export/pdf');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_ID');
    });

    it('returns 401 when Authorization header is missing', async () => {
      const res = await request(app).get('/api/analyses/analysis-123/export/pdf');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('returns 401 when token verification fails', async () => {
      const res = await request(app)
        .get('/api/analyses/analysis-123/export/pdf')
        .set('Authorization', 'Bearer bad.token.here');

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_TOKEN');
    });

    it('returns 404 when analysis does not exist', async () => {
      const res = await request(app)
        .get('/api/analyses/analysis-missing/export/pdf')
        .set('Authorization', 'Bearer valid.jwt.token');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('returns 403 when analysis belongs to another user (anti-IDOR)', async () => {
      recentAnalysesCache.set('analysis-victim', {
        id: 'analysis-victim',
        userId: 'victim-owner-123',
        targetRole: 'Architect',
      });

      const res = await request(app)
        .get('/api/analyses/analysis-victim/export/pdf')
        .set('Authorization', 'Bearer attacker.jwt.token');

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('returns 200 with application/pdf and attachment header for authenticated owner', async () => {
      recentAnalysesCache.set('analysis-real', {
        id: 'analysis-real',
        userId: 'user-owner',
        targetRole: 'Senior Engineer',
        overallScore: 85,
        atsScore: 90,
        strengths: [{ title: 'Clean structure', description: 'Easy to scan', impact: 'High' }],
        weaknesses: [{ title: 'Add more metrics', description: 'Quantify impact', impact: 'Medium', recommendation: 'Add percentages' }],
        matchedSkills: ['TypeScript', 'Node.js'],
        missingSkills: [{ skill: 'Docker', importance: 'Medium', reason: 'Common tool' }],
        recommendations: [{ title: 'Quantify impact', description: 'Add metrics', impact: 'High', category: 'Experience', suggestedAction: 'Add numbers' }],
      });

      const res = await request(app)
        .get('/api/analyses/analysis-real/export/pdf')
        .set('Authorization', 'Bearer valid.jwt.token');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['content-disposition']).toContain('.pdf');
    });

    it('rejects POST /api/analyses/:id/export/pdf with 405 Method Not Allowed', async () => {
      const res = await request(app).post('/api/analyses/analysis-123/export/pdf');
      expect(res.status).toBe(405);
      expect(res.headers['allow']).toBe('GET');
      expect(res.body.error.code).toBe('METHOD_NOT_ALLOWED');
    });
  });

  describe('GET /api/analyses/:id/export/markdown', () => {
    it('returns 200 with text/markdown for authenticated owner', async () => {
      recentAnalysesCache.set('analysis-markdown-real', {
        id: 'analysis-markdown-real',
        userId: 'user-owner',
        targetRole: 'Full Stack Engineer',
        overallScore: 88,
        atsScore: 92,
        strengths: [{ title: 'Solid foundation', description: 'Clear highlights', impact: 'High' }],
        weaknesses: [{ title: 'Add AWS credentials', description: 'Cloud knowledge missing', impact: 'Medium', recommendation: 'Add certifications' }],
        matchedSkills: ['React', 'Python'],
        missingSkills: [{ skill: 'PostgreSQL', importance: 'High', reason: 'Database experience' }],
        recommendations: [],
      });

      const res = await request(app)
        .get('/api/analyses/analysis-markdown-real/export/markdown')
        .set('Authorization', 'Bearer valid.jwt.token');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/markdown');
      expect(res.headers['content-disposition']).toContain('.md');
      expect(res.text).toContain('# ResumeAI — ATS Resume Audit');
    });
  });

  describe('GET /api/analyses/:id/export/summary', () => {
    it('returns 200 with Action Plan checklist markdown when type=action-plan', async () => {
      recentAnalysesCache.set('analysis-summary-real', {
        id: 'analysis-summary-real',
        userId: 'user-owner',
        targetRole: 'Backend Engineer',
        overallScore: 80,
        weaknesses: [{ title: 'Add metrics', description: 'Passive voice', impact: 'High', recommendation: 'Include percentage growth' }],
        missingSkills: [{ skill: 'GraphQL', importance: 'Medium', reason: 'API schema' }],
      });

      const res = await request(app)
        .get('/api/analyses/analysis-summary-real/export/summary?type=action-plan')
        .set('Authorization', 'Bearer valid.jwt.token');

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/markdown');
      expect(res.headers['content-disposition']).toContain('Action_Plan');
      expect(res.text).toContain('Action Plan');
    });
  });

  describe('POST /api/cover-letter/export/pdf', () => {
    it('returns 401 when Authorization header is missing', async () => {
      const res = await request(app)
        .post('/api/cover-letter/export/pdf')
        .send({ letterBody: 'Dear Hiring Manager...' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('returns 400 when letterBody is missing or blank', async () => {
      const res = await request(app)
        .post('/api/cover-letter/export/pdf')
        .set('Authorization', 'Bearer valid.jwt.token')
        .send({ letterBody: '   ' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('MISSING_FIELD');
    });

    it('returns 200 with application/pdf when valid body is supplied', async () => {
      const res = await request(app)
        .post('/api/cover-letter/export/pdf')
        .set('Authorization', 'Bearer valid.jwt.token')
        .send({
          letterBody: 'Dear Hiring Manager,\n\nI am writing to express my enthusiastic interest in the Software Engineer position...',
          candidateName: 'Jane Developer',
          targetRole: 'Software Engineer',
          companyName: 'Acme Technologies',
          tone: 'Formal',
        });

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(res.headers['content-disposition']).toContain('attachment');
      expect(res.headers['content-disposition']).toContain('.pdf');
    });
  });

  it('rejects JWT tokens passed via URL query strings (?token=) on export routes', async () => {
    recentAnalysesCache.set('analysis-query-leak', {
      id: 'analysis-query-leak',
      userId: 'user-owner',
      targetRole: 'Software Engineer',
    });

    const res = await request(app).get(
      '/api/analyses/analysis-query-leak/export/pdf?token=valid.jwt.token'
    );

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });
});
