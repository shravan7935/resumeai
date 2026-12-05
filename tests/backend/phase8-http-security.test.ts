import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import PDFDocument from 'pdfkit';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { app, resetGeminiClient, userAiRequestTimestamps, activeOperationLocks } from '../../server';
import {
  parseCorsAllowedOrigins,
  resolveCspMode,
  resolveTrustProxyConfig,
} from '../../server/config/env';
import {
  buildContentSecurityPolicy,
  corsMiddleware,
  securityHeadersMiddleware,
} from '../../server/middleware/securityHeaders';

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

describe('Phase 8 — HTTP Security Hardening (Headers, CSP, HSTS & CORS)', () => {
  const originalEnv = process.env;
  let tempRoot: string;

  beforeEach(async () => {
    vi.restoreAllMocks();
    mockGenerateContent.mockReset();
    process.env = { ...originalEnv };
    resetGeminiClient();
    userAiRequestTimestamps.clear();
    activeOperationLocks.clear();
    tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'resumeai-phase8-'));
    process.env.RESUME_STORAGE_DIR = path.join(tempRoot, 'resumes');
    process.env.STATE_STORAGE_DIR = path.join(tempRoot, 'state');
  });

  afterEach(async () => {
    process.env = originalEnv;
    resetGeminiClient();
    await fs.promises.rm(tempRoot, { recursive: true, force: true });
  });

  describe('1. Security Headers & Obsolete Header Removal', () => {
    it('sets modern security headers and removes obsolete X-XSS-Protection', async () => {
      const res = await request(app).get('/api/health');

      expect(res.status).toBe(200);
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['permissions-policy']).toContain('camera=()');
      expect(res.headers['permissions-policy']).toContain('microphone=()');
      expect(res.headers['x-xss-protection']).toBeUndefined();
    });
  });

  describe('2. HSTS & Safe Proxy Trust Configuration', () => {
    it('rejects TRUST_PROXY=true and accepts safe hop counts or loopback', () => {
      expect(resolveTrustProxyConfig(undefined)).toBe(false);
      expect(resolveTrustProxyConfig('false')).toBe(false);
      expect(resolveTrustProxyConfig('1')).toBe(1);
      expect(resolveTrustProxyConfig('loopback')).toBe('loopback');
      expect(() => resolveTrustProxyConfig('true')).toThrow(/Unsafe TRUST_PROXY=true/i);
      expect(() => resolveTrustProxyConfig('99')).toThrow(/Invalid TRUST_PROXY/i);
    });

    it('omits HSTS on development or plain HTTP localhost and ignores spoofed X-Forwarded-Proto without trust proxy', async () => {
      process.env.NODE_ENV = 'development';
      const devRes = await request(app)
        .get('/api/health')
        .set('Host', 'localhost:3000')
        .set('X-Forwarded-Proto', 'https');
      expect(devRes.headers['strict-transport-security']).toBeUndefined();

      // Even in production without trust proxy, spoofed X-Forwarded-Proto must NOT trigger HSTS
      process.env.NODE_ENV = 'production';
      const unTrustedRes = await request(app)
        .get('/api/health')
        .set('Host', 'app.example.test')
        .set('X-Forwarded-Proto', 'https');
      expect(unTrustedRes.headers['strict-transport-security']).toBeUndefined();
    });

    it('sends HSTS strictly on eligible production HTTPS requests behind an explicitly trusted proxy (never localhost)', async () => {
      process.env.NODE_ENV = 'production';
      process.env.TRUST_PROXY = '1';

      const prodHttpsApp = express();
      prodHttpsApp.set('trust proxy', resolveTrustProxyConfig('1'));
      prodHttpsApp.use(securityHeadersMiddleware);
      prodHttpsApp.get('/ok', (_req, res) => res.json({ ok: true }));

      const prodRes = await request(prodHttpsApp)
        .get('/ok')
        .set('Host', 'resumeai.example.test')
        .set('X-Forwarded-Proto', 'https');
      expect(prodRes.headers['strict-transport-security']).toBe('max-age=15552000');
      expect(prodRes.headers['strict-transport-security']).not.toContain('includeSubDomains');
      expect(prodRes.headers['strict-transport-security']).not.toContain('preload');

      // Localhost must still never receive HSTS
      const localRes = await request(prodHttpsApp)
        .get('/ok')
        .set('Host', 'localhost:3000')
        .set('X-Forwarded-Proto', 'https');
      expect(localRes.headers['strict-transport-security']).toBeUndefined();
    });
  });

  describe('3. Content Security Policy (CSP)', () => {
    it('builds restrictive directives with no unsafe-eval, no wildcards, and no unsafe-inline scripts in production', () => {
      const prodCsp = buildContentSecurityPolicy({
        isProduction: true,
        isHttps: true,
        firebaseAuthDomain: 'ai-resume-analyzer-e1d58.firebaseapp.com',
      });

      expect(prodCsp).toContain("default-src 'self'");
      expect(prodCsp).toContain("object-src 'none'");
      expect(prodCsp).toContain("frame-ancestors 'none'");
      expect(prodCsp).toContain("base-uri 'self'");
      expect(prodCsp).toContain("form-action 'self'");
      expect(prodCsp).toContain('upgrade-insecure-requests');
      expect(prodCsp).toContain('https://identitytoolkit.googleapis.com');
      expect(prodCsp).toContain('https://firestore.googleapis.com');
      expect(prodCsp).toContain('https://ai-resume-analyzer-e1d58.firebaseapp.com');
      expect(prodCsp).toContain('https://cdnjs.cloudflare.com');
      expect(prodCsp).not.toContain("'unsafe-eval'");
      expect(prodCsp).not.toContain(' *');

      const scriptDirective = prodCsp
        .split(';')
        .map((s) => s.trim())
        .find((d) => d.startsWith('script-src'));
      expect(scriptDirective).toBeDefined();
      expect(scriptDirective).not.toContain("'unsafe-inline'");
    });

    it('supports report-only by default and enforce when CSP_MODE=enforce', async () => {
      delete process.env.CSP_MODE;
      const reportOnlyRes = await request(app).get('/api/health');
      expect(reportOnlyRes.headers['content-security-policy-report-only']).toContain("default-src 'self'");
      expect(reportOnlyRes.headers['content-security-policy']).toBeUndefined();

      process.env.CSP_MODE = 'enforce';
      const enforceRes = await request(app).get('/api/health');
      expect(enforceRes.headers['content-security-policy']).toContain("default-src 'self'");
      expect(enforceRes.headers['content-security-policy-report-only']).toBeUndefined();

      expect(() => resolveCspMode('invalid-mode')).toThrow(/Invalid CSP_MODE/i);
    });
  });

  describe('4. Explicit CORS Allowlist & Preflight', () => {
    it('rejects wildcard, malformed, and production localhost entries at config parsing', () => {
      expect(() => parseCorsAllowedOrigins('*', { port: 3000, isProduction: false })).toThrow(/wildcard/i);
      expect(() =>
        parseCorsAllowedOrigins('https://a.com,https://*', { port: 3000, isProduction: true })
      ).toThrow(/wildcard/i);
      expect(() =>
        parseCorsAllowedOrigins('not-a-url', { port: 3000, isProduction: true })
      ).toThrow(/Malformed/i);
      expect(() =>
        parseCorsAllowedOrigins('https://app.example.com/path', { port: 3000, isProduction: true })
      ).toThrow(/omit paths/i);
      expect(() =>
        parseCorsAllowedOrigins('http://localhost:3000', { port: 3000, isProduction: true })
      ).toThrow(/disallowed in production/i);

      // Production with unset CORS_ALLOWED_ORIGINS allows no cross-origin requests (same-origin only)
      expect(parseCorsAllowedOrigins(undefined, { port: 3000, isProduction: true })).toEqual([]);
    });

    it('allows approved origins, handles OPTIONS preflight, blocks unapproved origins without reflection, and handles no-Origin requests', async () => {
      process.env.NODE_ENV = 'production';
      process.env.CORS_ALLOWED_ORIGINS = 'https://resumeai.example.test';

      // No Origin (same-origin / server-to-server) succeeds with no ACAO wildcard
      const sameOriginRes = await request(app).get('/api/health');
      expect(sameOriginRes.status).toBe(200);
      expect(sameOriginRes.headers['access-control-allow-origin']).toBeUndefined();

      // Approved Origin succeeds with exact origin, Vary: Origin, and no credentials
      const allowedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://resumeai.example.test');
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('https://resumeai.example.test');
      expect(allowedRes.headers['access-control-allow-origin']).not.toBe('*');
      expect(allowedRes.headers['access-control-allow-credentials']).toBeUndefined();
      expect(allowedRes.headers.vary).toContain('Origin');

      // OPTIONS preflight works for approved origin
      const preflightOk = await request(app)
        .options('/api/analyze-resume')
        .set('Origin', 'https://resumeai.example.test')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'Authorization, Content-Type');
      expect(preflightOk.status).toBe(204);
      expect(preflightOk.headers['access-control-allow-origin']).toBe('https://resumeai.example.test');
      expect(preflightOk.headers['access-control-allow-headers']).toContain('Authorization');
      expect(preflightOk.headers['access-control-allow-headers']).toContain('Content-Type');

      // Unapproved Origin is rejected with 403 and NEVER reflected
      const blockedRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil-attacker.example.test');
      expect(blockedRes.status).toBe(403);
      expect(blockedRes.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();

      const blockedPreflight = await request(app)
        .options('/api/resumes')
        .set('Origin', 'https://evil-attacker.example.test');
      expect(blockedPreflight.status).toBe(403);
      expect(blockedPreflight.headers['access-control-allow-origin']).toBeUndefined();

      // Smoke test corsMiddleware directly too
      const isolatedCors = express();
      isolatedCors.use(corsMiddleware);
      isolatedCors.get('/ping', (_req, res) => res.json({ ok: true }));
      const directAllowed = await request(isolatedCors)
        .get('/ping')
        .set('Origin', 'https://resumeai.example.test');
      expect(directAllowed.status).toBe(200);
    });

    it('allows same-origin GET, POST, PUT, DELETE requests with Origin header when production CORS_ALLOWED_ORIGINS is empty', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.CORS_ALLOWED_ORIGINS;
      delete process.env.TRUST_PROXY;

      const sameOriginApp = express();
      sameOriginApp.use(corsMiddleware);
      sameOriginApp.get('/data', (_req, res) => res.json({ method: 'GET' }));
      sameOriginApp.post('/data', (_req, res) => res.json({ method: 'POST' }));
      sameOriginApp.put('/data', (_req, res) => res.json({ method: 'PUT' }));
      sameOriginApp.delete('/data', (_req, res) => res.json({ method: 'DELETE' }));

      // Direct HTTP same-origin GET & POST with Origin header (e.g. localhost:3000)
      const getRes = await request(sameOriginApp)
        .get('/data')
        .set('Host', 'localhost:3000')
        .set('Origin', 'http://localhost:3000');
      expect(getRes.status).toBe(200);
      expect(getRes.headers.vary).toContain('Origin');
      expect(getRes.headers['access-control-allow-origin']).toBeUndefined();

      const postRes = await request(sameOriginApp)
        .post('/data')
        .set('Host', 'localhost:3000')
        .set('Origin', 'http://localhost:3000');
      expect(postRes.status).toBe(200);
      expect(postRes.headers['access-control-allow-origin']).toBeUndefined();

      const putRes = await request(sameOriginApp)
        .put('/data')
        .set('Host', 'localhost:3000')
        .set('Origin', 'http://localhost:3000');
      expect(putRes.status).toBe(200);

      const delRes = await request(sameOriginApp)
        .delete('/data')
        .set('Host', 'localhost:3000')
        .set('Origin', 'http://localhost:3000');
      expect(delRes.status).toBe(200);

      // Behind a trusted HTTPS reverse proxy with empty CORS_ALLOWED_ORIGINS
      process.env.TRUST_PROXY = '1';
      const proxiedApp = express();
      proxiedApp.set('trust proxy', resolveTrustProxyConfig('1'));
      proxiedApp.use(corsMiddleware);
      proxiedApp.post('/data', (_req, res) => res.json({ ok: true }));

      const proxiedSameOrigin = await request(proxiedApp)
        .post('/data')
        .set('Host', 'resumeai.example.test')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://resumeai.example.test');
      expect(proxiedSameOrigin.status).toBe(200);
      expect(proxiedSameOrigin.headers.vary).toContain('Origin');
      expect(proxiedSameOrigin.headers['access-control-allow-origin']).toBeUndefined();

      // Default HTTPS port :443 in Host matches canonical https:// Origin
      const defaultPortSameOrigin = await request(proxiedApp)
        .post('/data')
        .set('Host', 'resumeai.example.test:443')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://resumeai.example.test');
      expect(defaultPortSameOrigin.status).toBe(200);
    });

    it('rejects spoofed X-Forwarded-Host / X-Forwarded-Proto, malformed Host/Origin, and port mismatches', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.CORS_ALLOWED_ORIGINS;
      process.env.TRUST_PROXY = 'false';

      const untrustedApp = express();
      untrustedApp.set('trust proxy', false);
      untrustedApp.use(corsMiddleware);
      untrustedApp.post('/data', (_req, res) => res.json({ ok: true }));

      // 1. Spoofed X-Forwarded-Host + X-Forwarded-Proto when TRUST_PROXY=false
      const spoofedForwardedHost = await request(untrustedApp)
        .post('/data')
        .set('Host', 'resumeai.example.test')
        .set('X-Forwarded-Host', 'evil-attacker.example.test')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://evil-attacker.example.test');
      expect(spoofedForwardedHost.status).toBe(403);
      expect(spoofedForwardedHost.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');
      expect(spoofedForwardedHost.headers['access-control-allow-origin']).toBeUndefined();

      // 2. Spoofed X-Forwarded-Proto: https when TRUST_PROXY=false (scheme mismatch with http Host)
      const spoofedProto = await request(untrustedApp)
        .post('/data')
        .set('Host', 'resumeai.example.test')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://resumeai.example.test');
      expect(spoofedProto.status).toBe(403);
      expect(spoofedProto.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');

      // 3. Port mismatch between Host and Origin
      const portMismatch = await request(untrustedApp)
        .post('/data')
        .set('Host', 'resumeai.example.test:8080')
        .set('Origin', 'http://resumeai.example.test');
      expect(portMismatch.status).toBe(403);

      // 4. Null / malformed Origin header
      const nullOrigin = await request(untrustedApp)
        .post('/data')
        .set('Host', 'resumeai.example.test')
        .set('Origin', 'null');
      expect(nullOrigin.status).toBe(403);

      // 5. Malformed or comma-injected X-Forwarded-Host even when TRUST_PROXY=1
      process.env.TRUST_PROXY = '1';
      const trustedApp = express();
      trustedApp.set('trust proxy', resolveTrustProxyConfig('1'));
      trustedApp.use(corsMiddleware);
      trustedApp.post('/data', (_req, res) => res.json({ ok: true }));

      const commaInjectedForwarded = await request(trustedApp)
        .post('/data')
        .set('Host', 'resumeai.example.test')
        .set('X-Forwarded-Host', 'evil.example.test, resumeai.example.test')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://evil.example.test');
      expect(commaInjectedForwarded.status).toBe(403);

      const userinfoHost = await request(trustedApp)
        .post('/data')
        .set('Host', 'resumeai.example.test')
        .set('X-Forwarded-Host', 'user@evil.example.test')
        .set('X-Forwarded-Proto', 'https')
        .set('Origin', 'https://evil.example.test');
      expect(userinfoHost.status).toBe(403);
    });
  });

  describe('5. Authenticated API, Upload/Download & AI Endpoint Regression Checks', () => {
    it('preserves Bearer auth, resume upload/download, and AI analysis under hardened headers and CORS', async () => {
      process.env.NODE_ENV = 'production';
      process.env.CORS_ALLOWED_ORIGINS = 'https://resumeai.example.test';
      process.env.GEMINI_API_KEY = 'TEST_VALID_GEMINI_KEY_1234567890';
      process.env.GEMINI_MODEL = 'gemini-3.1-flash-lite-preview';
      resetGeminiClient();

      const uid = 'uid-phase8-regression';
      const token = 'Bearer headerP8.payloadP8.sigP8';

      const mockFirestoreDocs = new Map<string, { fields: Record<string, any>; updateTime: string }>();

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((url: string, init?: RequestInit) => {
          if (url.includes('identitytoolkit.googleapis.com')) {
            return Promise.resolve({
              ok: true,
              status: 200,
              json: async () => ({ users: [{ localId: uid }] }),
            });
          }
          if (url.includes('firestore.googleapis.com')) {
            if (url.includes(':runQuery')) {
              return Promise.resolve({ ok: true, status: 200, json: async () => [] });
            }
            if (url.includes(':commit')) {
              const body = init?.body ? JSON.parse(String(init.body)) : {};
              for (const write of body.writes || []) {
                const docName: string | undefined = write?.update?.name;
                if (docName && write?.update?.fields) {
                  const id = docName.split('/').pop()!;
                  mockFirestoreDocs.set(id, {
                    fields: write.update.fields,
                    updateTime: new Date().toISOString(),
                  });
                }
              }
              return Promise.resolve({ ok: true, status: 200, json: async () => ({ writeResults: [] }) });
            }
            const docId = url.split('?')[0].split('/').pop() || '';
            const stored = mockFirestoreDocs.get(docId);
            if (stored) {
              return Promise.resolve({ ok: true, status: 200, json: async () => stored });
            }
            return Promise.resolve({
              ok: false,
              status: 404,
              json: async () => ({ error: { message: 'Not found' } }),
            });
          }
          return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
        })
      );

      // 1. Resume upload + download with approved origin
      const pdfBuf = await createPdfBuffer('Senior React & TypeScript Engineer with Node.js APIs.');
      const upRes = await request(app)
        .post('/api/resumes')
        .set('Origin', 'https://resumeai.example.test')
        .set('Authorization', token)
        .field('targetRole', 'Full Stack Developer')
        .field('experienceLevel', 'Mid')
        .attach('resume', pdfBuf, 'Phase8_Resume.pdf');

      expect(upRes.status).toBe(201);
      expect(upRes.headers['access-control-allow-origin']).toBe('https://resumeai.example.test');
      expect(upRes.headers['x-content-type-options']).toBe('nosniff');

      const resumeId = upRes.body.resume.id;
      const dlRes = await request(app)
        .get(`/api/resumes/${resumeId}/download`)
        .set('Origin', 'https://resumeai.example.test')
        .set('Authorization', token);
      expect(dlRes.status).toBe(200);
      expect(Buffer.compare(dlRes.body, pdfBuf)).toBe(0);

      // 2. AI analysis endpoint with approved origin
      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          overallScore: 87,
          atsScore: 86,
          contentScore: 85,
          skillsScore: 88,
          experienceScore: 84,
          formattingScore: 90,
          keywordScore: 85,
          roleMatchScore: 87,
          summary: 'Solid Full Stack Engineer.',
          strengths: [],
          weaknesses: [],
          missingSkills: [],
          missingKeywords: [],
          recommendations: [],
          jobReadiness: { level: 'Strong', summary: 'Ready' },
          matchedSkills: ['React', 'TypeScript'],
        }),
      });

      const aiRes = await request(app)
        .post('/api/analyze-resume')
        .set('Origin', 'https://resumeai.example.test')
        .set('Authorization', token)
        .send({
          resumeText: 'Senior React & TypeScript Engineer with Node.js APIs and PostgreSQL.',
          targetRole: 'Full Stack Developer',
          experienceLevel: 'Mid',
        });
      expect(aiRes.status).toBe(200);
      expect(aiRes.body.success).toBe(true);
      expect(aiRes.headers['access-control-allow-origin']).toBe('https://resumeai.example.test');
      expect(aiRes.headers['x-frame-options']).toBe('DENY');
    });

    it('supports same-origin resume upload and authenticated AI analysis even when CORS_ALLOWED_ORIGINS is empty in production', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.CORS_ALLOWED_ORIGINS;
      delete process.env.TRUST_PROXY;
      process.env.GEMINI_API_KEY = 'TEST_VALID_GEMINI_KEY_1234567890';
      process.env.GEMINI_MODEL = 'gemini-3.1-flash-lite-preview';
      resetGeminiClient();

      const uid = 'uid-phase8-sameorigin';
      const token = 'Bearer headerSO.payloadSO.sigSO';
      const mockFirestoreDocs = new Map<string, { fields: Record<string, any>; updateTime: string }>();

      vi.stubGlobal(
        'fetch',
        vi.fn().mockImplementation((url: string, init?: RequestInit) => {
          if (url.includes('identitytoolkit.googleapis.com')) {
            return Promise.resolve({
              ok: true,
              status: 200,
              json: async () => ({ users: [{ localId: uid }] }),
            });
          }
          if (url.includes('firestore.googleapis.com')) {
            if (url.includes(':runQuery')) {
              return Promise.resolve({ ok: true, status: 200, json: async () => [] });
            }
            if (url.includes(':commit')) {
              const body = init?.body ? JSON.parse(String(init.body)) : {};
              for (const write of body.writes || []) {
                const docName: string | undefined = write?.update?.name;
                if (docName && write?.update?.fields) {
                  const id = docName.split('/').pop()!;
                  mockFirestoreDocs.set(id, {
                    fields: write.update.fields,
                    updateTime: new Date().toISOString(),
                  });
                }
              }
              return Promise.resolve({ ok: true, status: 200, json: async () => ({ writeResults: [] }) });
            }
            const docId = url.split('?')[0].split('/').pop() || '';
            const stored = mockFirestoreDocs.get(docId);
            if (stored) {
              return Promise.resolve({ ok: true, status: 200, json: async () => stored });
            }
            return Promise.resolve({
              ok: false,
              status: 404,
              json: async () => ({ error: { message: 'Not found' } }),
            });
          }
          return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
        })
      );

      // Same-origin resume upload (POST with Origin matching validated Host)
      const pdfBuf = await createPdfBuffer('Same-Origin Staff Software Engineer with Node.js.');
      const uploadRes = await request(app)
        .post('/api/resumes')
        .set('Host', 'localhost:3000')
        .set('Origin', 'http://localhost:3000')
        .set('Authorization', token)
        .field('targetRole', 'Backend Engineer')
        .field('experienceLevel', 'Senior')
        .attach('resume', pdfBuf, 'SameOrigin_Resume.pdf');

      expect(uploadRes.status).toBe(201);
      expect(uploadRes.headers.vary).toContain('Origin');
      expect(uploadRes.headers['access-control-allow-origin']).toBeUndefined();

      // Same-origin authenticated AI analysis (POST with Origin matching validated Host)
      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          overallScore: 91,
          atsScore: 90,
          contentScore: 89,
          skillsScore: 92,
          experienceScore: 91,
          formattingScore: 93,
          keywordScore: 90,
          roleMatchScore: 91,
          summary: 'Strong Backend Engineer.',
          strengths: [],
          weaknesses: [],
          missingSkills: [],
          missingKeywords: [],
          recommendations: [],
          jobReadiness: { level: 'Strong', summary: 'Ready' },
          matchedSkills: ['Node.js', 'TypeScript'],
        }),
      });

      const analyzeRes = await request(app)
        .post('/api/analyze-resume')
        .set('Host', 'localhost:3000')
        .set('Origin', 'http://localhost:3000')
        .set('Authorization', token)
        .send({
          resumeText: 'Same-Origin Staff Software Engineer with Node.js and TypeScript microservices.',
          targetRole: 'Backend Engineer',
          experienceLevel: 'Senior',
        });

      expect(analyzeRes.status).toBe(200);
      expect(analyzeRes.body.success).toBe(true);
      expect(analyzeRes.headers['access-control-allow-origin']).toBeUndefined();

      // Cross-origin request while allowlist is still empty must remain blocked (403)
      const crossOriginBlocked = await request(app)
        .post('/api/analyze-resume')
        .set('Host', 'localhost:3000')
        .set('Origin', 'https://evil-attacker.example.test')
        .set('Authorization', token)
        .send({
          resumeText: 'Same-Origin Staff Software Engineer with Node.js and TypeScript microservices.',
          targetRole: 'Backend Engineer',
          experienceLevel: 'Senior',
        });
      expect(crossOriginBlocked.status).toBe(403);
      expect(crossOriginBlocked.body.error.code).toBe('CORS_ORIGIN_FORBIDDEN');
    });
  });
});
