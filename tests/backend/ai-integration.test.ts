import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import {
  app,
  classifyGeminiError,
  safeParseJson,
  normalizeInputText,
  checkUserRateLimit,
  acquireOperationLock,
  releaseOperationLock,
  synthesizeSkillGapAnalysis,
  userAiRequestTimestamps,
  activeOperationLocks,
} from '../../server';

describe('AI & Backend Integration Utilities', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    userAiRequestTimestamps.clear();
    activeOperationLocks.clear();
  });

  describe('classifyGeminiError', () => {
    it('maps timeout errors to HTTP 504 AI_TIMEOUT', () => {
      const err1 = new Error('GEMINI_TIMEOUT');
      const classified1 = classifyGeminiError(err1, 'DEFAULT', 'fallback');
      expect(classified1.statusCode).toBe(504);
      expect(classified1.code).toBe('AI_TIMEOUT');
      expect(classified1.message).toContain('timed out');

      const err2 = new Error('Request timed out while waiting for Gemini upstream');
      const classified2 = classifyGeminiError(err2, 'DEFAULT', 'fallback');
      expect(classified2.statusCode).toBe(504);
      expect(classified2.code).toBe('AI_TIMEOUT');
    });

    it('maps API key errors to HTTP 500 API_KEY_ERROR without leaking secrets', () => {
      const sensitiveKey = 'AIzaSySecretApiKey1234567890';
      const err = new Error(`Invalid API_KEY provided: ${sensitiveKey} permission_denied`);
      const classified = classifyGeminiError(err, 'DEFAULT', 'fallback');

      expect(classified.statusCode).toBe(500);
      expect(classified.code).toBe('API_KEY_ERROR');
      expect(classified.message).not.toContain(sensitiveKey);
      expect(classified.message).toContain('Gemini API key is not configured or is invalid');
    });

    it('maps quota and rate limit errors to HTTP 429 QUOTA_EXCEEDED', () => {
      const err = new Error('Resource exhausted: quota exceeded (code 429)');
      const classified = classifyGeminiError(err, 'DEFAULT', 'fallback');

      expect(classified.statusCode).toBe(429);
      expect(classified.code).toBe('QUOTA_EXCEEDED');
      expect(classified.message).toContain('rate limit reached');
    });

    it('falls back to default code and message for unknown errors', () => {
      const err = new Error('Unexpected network glitch');
      const classified = classifyGeminiError(err, 'CUSTOM_ERROR', 'A custom failure message.');

      expect(classified.statusCode).toBe(500);
      expect(classified.code).toBe('CUSTOM_ERROR');
      expect(classified.message).toBe('A custom failure message.');
    });
  });

  describe('safeParseJson', () => {
    it('correctly parses raw valid JSON', () => {
      const json = '{"name": "ResumeAI", "score": 95}';
      const parsed = safeParseJson<{ name: string; score: number }>(json);
      expect(parsed).toEqual({ name: 'ResumeAI', score: 95 });
    });

    it('strips markdown code blocks (```json ... ```) and parses enclosed JSON', () => {
      const wrapped = '```json\n{\n  "overallScore": 88,\n  "role": "Frontend"\n}\n```';
      const parsed = safeParseJson<{ overallScore: number; role: string }>(wrapped);
      expect(parsed).toEqual({ overallScore: 88, role: 'Frontend' });
    });

    it('extracts embedded JSON when surrounded by explanatory prose', () => {
      const noisy = 'Here is the analysis result:\n{"status": "success", "count": 3}\nHope this helps!';
      const parsed = safeParseJson<{ status: string; count: number }>(noisy);
      expect(parsed).toEqual({ status: 'success', count: 3 });
    });

    it('returns null without throwing when input is malformed or unparseable', () => {
      expect(safeParseJson('Not JSON at all')).toBeNull();
      expect(safeParseJson('')).toBeNull();
      expect(safeParseJson(null)).toBeNull();
      expect(safeParseJson(undefined)).toBeNull();
      expect(safeParseJson('{ unfinished json')).toBeNull();
    });
  });

  describe('normalizeInputText', () => {
    it('strips non-printable ASCII control characters while preserving newlines and tabs', () => {
      const dirty = 'Hello\x00\x08World\tThis is\x1F fine\nNewline';
      const cleaned = normalizeInputText(dirty);
      expect(cleaned).toBe('HelloWorld\tThis is fine\nNewline');
    });

    it('normalizes CRLF to LF and collapses excessive whitespace', () => {
      const spaced = 'Line 1\r\n\r\n\r\n\r\n\r\nLine 2     with     spaces';
      const cleaned = normalizeInputText(spaced);
      expect(cleaned).toContain('Line 1\n\n\nLine 2  with  spaces');
    });

    it('handles empty or non-string inputs safely', () => {
      expect(normalizeInputText(null as any)).toBe('');
      expect(normalizeInputText(undefined as any)).toBe('');
      expect(normalizeInputText('')).toBe('');
    });
  });

  describe('checkUserRateLimit & Concurrency Locks', () => {
    it('permits requests up to threshold and rejects when threshold is exceeded', () => {
      const testUid = 'user-rate-limit-test';
      for (let i = 0; i < 20; i++) {
        expect(checkUserRateLimit(testUid)).toBe(true);
      }
      // 21st request should be rejected
      expect(checkUserRateLimit(testUid)).toBe(false);
    });

    it('acquires lock, blocks concurrent access with same key, and releases cleanly', () => {
      const lockKey = 'user-1:lock-key-test';
      expect(acquireOperationLock(lockKey, 'test-op')).toBe(true);
      // Immediate duplicate request must be blocked
      expect(acquireOperationLock(lockKey, 'test-op')).toBe(false);

      // Release lock
      releaseOperationLock(lockKey);
      // Re-acquiring should now succeed
      expect(acquireOperationLock(lockKey, 'test-op')).toBe(true);
    });
  });

  describe('synthesizeSkillGapAnalysis (Resilient Offline Engine)', () => {
    it('generates a complete 4-stage roadmap with valid readiness scores for Frontend roles', () => {
      const resumeText = 'Experienced in JavaScript, HTML5, CSS3, Git, and REST APIs. Built web apps.';
      const result = synthesizeSkillGapAnalysis(resumeText, 'Frontend Developer', 'Looking for React and TypeScript');

      expect(result).toBeDefined();
      expect(result.readiness).toBeDefined();
      expect(typeof result.readiness.readinessScore).toBe('number');
      expect(result.readiness.readinessScore).toBeGreaterThanOrEqual(0);
      expect(result.readiness.readinessScore).toBeLessThanOrEqual(100);

      expect(Array.isArray(result.matchedSkills)).toBe(true);
      expect(Array.isArray(result.partiallyMatchedSkills)).toBe(true);
      expect(Array.isArray(result.missingSkills)).toBe(true);

      expect(result.roadmapStages).toHaveLength(4);
      result.roadmapStages.forEach((stage: any, index: number) => {
        expect(stage.stageNumber).toBe(index + 1);
        expect(stage.title).toBeTruthy();
        expect(Array.isArray(stage.items)).toBe(true);
        stage.items.forEach((item: any) => {
          expect(item.skill).toBeTruthy();
          expect(item.resources).toBeDefined();
          expect(item.resources.length).toBeGreaterThan(0);
          expect(item.resources[0].title).toBeTruthy();
          expect(item.resources[0].type).toBeTruthy();
        });
      });
    });

    it('accurately distinguishes matched vs missing skills according to evidence in resume', () => {
      const resumeText = 'Proficient in Python, SQL, Pandas, NumPy, Machine Learning models.';
      const result = synthesizeSkillGapAnalysis(resumeText, 'Data Analyst');

      expect(result.readiness.totalIdentifiedSkills).toBeGreaterThan(0);
      const total =
        result.matchedSkills.length +
        result.partiallyMatchedSkills.length +
        result.missingSkills.length;
      expect(total).toBe(result.readiness.totalIdentifiedSkills);
    });
  });

  describe('Validation on AI Endpoints via HTTP', () => {
    it('POST /api/skill-gap returns 400 when resumeId is missing', async () => {
      // Stub token verification to pass auth
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ users: [{ localId: 'test-user-123' }] }),
      }));

      const res = await request(app)
        .post('/api/skill-gap')
        .set('Authorization', 'Bearer valid.jwt.token')
        .send({ targetRole: 'Backend Engineer' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('MISSING_FIELD');
      expect(res.body.error.message).toContain('select a resume');
    });

    it('POST /api/skill-gap returns 400 when job description exceeds size limits', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ users: [{ localId: 'test-user-123' }] }),
      }));

      const hugeJobDescription = 'A'.repeat(10001);

      const res = await request(app)
        .post('/api/skill-gap')
        .set('Authorization', 'Bearer valid.jwt.token')
        .send({
          resumeId: 'res-1',
          targetRole: 'Backend Engineer',
          jobDescription: hugeJobDescription,
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INPUT_TOO_LARGE');
    });
  });
});
