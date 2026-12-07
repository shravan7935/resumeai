import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app, userAiRequestTimestamps, activeOperationLocks } from '../../server';
import { getServerConfig } from '../../server/config/env';
import vercelApiHandler from '../../api/index';
import { buildGeminiAnalysisConfig, callGeminiWithFallback } from '../../server/geminiService';
import { analysisJobRepository } from '../../server/repositories/analysisJobRepository';
import { resumeMetadataRepository } from '../../server/repositories/resumeMetadataRepository';
import {
  defaultResumeStorageProvider,
  LocalDiskResumeFileStorageProvider,
} from '../../server/services/resumeStorageService';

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
  return {
    ...actual,
    GoogleGenAI: MockGoogleGenAI,
  };
});

const VALID_JWT = 'headerPart.payloadPart.signaturePart';

function makeValidGeminiPayload(score = 84) {
  return JSON.stringify({
    overallScore: score,
    atsScore: 82,
    contentScore: 80,
    skillsScore: 85,
    experienceScore: 76,
    formattingScore: 88,
    keywordScore: 81,
    roleMatchScore: 84,
    summary: 'Solid Full Stack Developer resume.',
    strengths: [{ title: 'React & Node', description: 'Built end-to-end apps.', impact: 'High' }],
    weaknesses: [
      {
        title: 'Metrics',
        description: 'Add quantified throughput numbers.',
        impact: 'Medium',
        recommendation: 'Add latency % gains.',
      },
    ],
    missingSkills: [{ skill: 'Docker', importance: 'Medium', reason: 'Containerization' }],
    missingKeywords: [{ keyword: 'CI/CD', importance: 'Medium', reason: 'Automated testing' }],
    recommendations: [
      {
        title: 'Add Metrics',
        description: 'Quantify project results.',
        impact: 'High',
        category: 'Experience',
        suggestedAction: 'Include response time improvements.',
      },
    ],
    jobReadiness: { level: 'Good', summary: 'Ready for fresher roles.' },
    matchedSkills: ['React', 'Node.js', 'TypeScript'],
  });
}

async function pollUntilSettled(jobId: string, maxAttempts = 120): Promise<any> {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await request(app)
      .get(`/api/analyze-resume/jobs/${jobId}`)
      .set('Authorization', `Bearer ${VALID_JWT}`);
    if (res.status !== 200) {
      throw new Error(`Unexpected poll status ${res.status}: ${JSON.stringify(res.body)}`);
    }
    const data = res.body.data;
    if (data.status === 'completed' || data.status === 'failed') {
      return data;
    }
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`Job ${jobId} did not settle`);
}

describe('Production Resume Analysis Failure Diagnostics & Serverless Checks', () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalStateMode = process.env.PERSISTENT_STATE_MODE;
  const originalFallbackModels = process.env.GEMINI_FALLBACK_MODELS;
  const originalVercel = process.env.VERCEL;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockGenerateContent.mockReset();
    userAiRequestTimestamps.clear();
    activeOperationLocks.clear();
    analysisJobRepository.clear();
    process.env.GEMINI_API_KEY = 'TEST_VALID_GEMINI_KEY_1234567890';
    process.env.PERSISTENT_STATE_MODE = 'auto';
    process.env.GEMINI_FALLBACK_MODELS = '';
    delete process.env.VERCEL;
  });

  afterEach(() => {
    process.env.GEMINI_API_KEY = originalGeminiKey;
    process.env.PERSISTENT_STATE_MODE = originalStateMode;
    process.env.GEMINI_FALLBACK_MODELS = originalFallbackModels;
    if (originalVercel !== undefined) {
      process.env.VERCEL = originalVercel;
    } else {
      delete process.env.VERCEL;
    }
  });

  function stubAuthAndFirestore(options?: {
    authenticatedUid?: string | null;
    resumeOwnerUid?: string;
    resumeExists?: boolean;
    failJobCommit?: boolean;
  }) {
    const uid = options?.authenticatedUid === undefined ? 'uid-user-1' : options.authenticatedUid;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes('identitytoolkit.googleapis.com')) {
          if (!uid) {
            return {
              ok: false,
              status: 400,
              json: async () => ({ error: { message: 'INVALID_ID_TOKEN' } }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ users: [{ localId: uid }] }),
          };
        }

        if (url.includes('/documents/resumes/')) {
          if (options?.resumeExists === false) {
            return { ok: false, status: 404, json: async () => ({}) };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              fields: {
                userId: { stringValue: options?.resumeOwnerUid || uid || 'uid-other' },
                fileName: { stringValue: 'Sudhir_Resume.pdf' },
                fileType: { stringValue: 'application/pdf' },
                storageProvider: { stringValue: 'backend_fs' },
                storageKey: {
                  stringValue: `users/${options?.resumeOwnerUid || uid || 'uid-other'}/resumes/obj-123.pdf`,
                },
              },
            }),
          };
        }

        if (url.includes(':commit')) {
          if (options?.failJobCommit) {
            return {
              ok: false,
              status: 403,
              text: async () => JSON.stringify({ error: { message: 'PERMISSION_DENIED' } }),
            };
          }
          return { ok: true, status: 200, json: async () => ({ writeResults: [] }) };
        }

        return { ok: true, status: 200, json: async () => ({}) };
      })
    );
  }

  it('1. creates an analysis job and completes status transitions cleanly', async () => {
    stubAuthAndFirestore({ authenticatedUid: 'uid-user-1' });
    mockGenerateContent.mockResolvedValueOnce({ text: makeValidGeminiPayload(87) });

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText:
          'Sudhir Kumar. Full Stack Developer with React, Node.js, TypeScript, Express, MongoDB, and REST APIs built across 4 production apps.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        resumeFileName: 'Sudhir_Resume.pdf',
      });

    expect(startRes.status).toBe(202);
    expect(startRes.body.requestId).toBeTruthy();
    expect(startRes.body.data.jobId).toMatch(/^job-/);

    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('completed');
    expect(settled.progress).toBe(100);
    expect(settled.result.overallScore).toBe(87);
  });

  it('2. rejects missing Authorization header with 401 AUTH_REQUIRED and requestId', async () => {
    const res = await request(app).post('/api/analyze-resume/jobs').send({
      resumeText: 'Experienced React & TypeScript developer resume content with projects.',
      targetRole: 'Full Stack Developer',
    });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
    expect(res.body.requestId).toBeTruthy();
  });

  it('3. rejects expired or invalid Firebase token with 401 INVALID_SESSION', async () => {
    stubAuthAndFirestore({ authenticatedUid: null });

    const res = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText: 'Experienced React & TypeScript developer resume content with projects.',
        targetRole: 'Full Stack Developer',
      });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_SESSION');
  });

  it('4. blocks analyzing a resume owned by another user with 403 FORBIDDEN_RESOURCE', async () => {
    stubAuthAndFirestore({
      authenticatedUid: 'uid-attacker',
      resumeOwnerUid: 'uid-victim',
      resumeExists: true,
    });

    const res = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeId: 'res-victim-123',
        resumeText: 'Sudhir resume text copied or empty fallback test payload.',
        targetRole: 'Full Stack Developer',
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_RESOURCE');
  });

  it('5. returns 404 RESUME_FILE_MISSING when stored resume binary is absent from disk storage', async () => {
    stubAuthAndFirestore({
      authenticatedUid: 'uid-user-1',
      resumeOwnerUid: 'uid-user-1',
      resumeExists: true,
    });
    vi.spyOn(resumeMetadataRepository, 'getById').mockResolvedValueOnce({
      exists: true,
      forbidden: false,
      record: {
        id: 'res-missing-blob-1',
        userId: 'uid-user-1',
        fileName: 'Sudhir_Resume.pdf',
        fileType: 'application/pdf',
        fileSize: 1200,
        storageProvider: 'backend_fs',
        storageKey: 'users/uid-user-1/resumes/obj-missing.pdf',
        storagePath: '',
        downloadUrl: '',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });
    vi.spyOn(defaultResumeStorageProvider, 'getObject').mockRejectedValueOnce(
      Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' })
    );

    const res = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeId: 'res-missing-blob-1',
        targetRole: 'Full Stack Developer',
      });

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RESUME_FILE_MISSING');
  });

  it('6. returns 503 JOB_PERSISTENCE_FAILED when Firestore mode job creation fails', async () => {
    process.env.PERSISTENT_STATE_MODE = 'firestore';
    stubAuthAndFirestore({ authenticatedUid: 'uid-user-1', failJobCommit: true });

    const res = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText:
          'Sudhir Kumar. Full Stack Developer with React, Node.js, TypeScript, and SQL projects.',
        targetRole: 'Full Stack Developer',
      });

    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('JOB_PERSISTENCE_FAILED');
    expect(activeOperationLocks.size).toBe(0);
  });

  it('7. fails fast with 500 API_KEY_ERROR when GEMINI_API_KEY is missing without leaking secrets', async () => {
    delete process.env.GEMINI_API_KEY;
    stubAuthAndFirestore({ authenticatedUid: 'uid-user-1' });

    const res = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText:
          'Sudhir Kumar. Full Stack Developer with React, Node.js, TypeScript, and SQL projects.',
        targetRole: 'Full Stack Developer',
      });

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('API_KEY_ERROR');
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it('8. marks job failed with QUOTA_EXCEEDED when Gemini returns 429 quota error', async () => {
    stubAuthAndFirestore({ authenticatedUid: 'uid-user-1' });
    mockGenerateContent.mockRejectedValue(new Error('429 RESOURCE_EXHAUSTED: Quota exceeded'));

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText:
          'Sudhir Kumar. Full Stack Developer with React, Node.js, TypeScript, and SQL projects.',
        targetRole: 'Full Stack Developer',
      });

    expect(startRes.status).toBe(202);
    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('failed');
    expect(settled.error.code).toBe('QUOTA_EXCEEDED');
  });

  it('9. marks job failed with AI_TIMEOUT when Gemini times out', async () => {
    stubAuthAndFirestore({ authenticatedUid: 'uid-user-1' });
    mockGenerateContent.mockRejectedValue(new Error('GEMINI_TIMEOUT'));

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText:
          'Sudhir Kumar. Full Stack Developer with React, Node.js, TypeScript, and SQL projects.',
        targetRole: 'Full Stack Developer',
      });

    expect(startRes.status).toBe(202);
    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('failed');
    expect(settled.error.code).toBe('AI_TIMEOUT');
  });

  it('10. supports resumeMetadataRepository.update() cleanly for deduplicated uploads', async () => {
    const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'resumeai-meta-test-'));
    try {
      const repo = new (resumeMetadataRepository.constructor as any)(tmpDir);
      await repo.save({
        id: 'res-upd-1',
        userId: 'uid-1',
        fileName: 'Sudhir_Resume.pdf',
        fileType: 'application/pdf',
        fileSize: 1200,
        storageProvider: 'backend_fs',
        storagePath: '',
        downloadUrl: '',
        targetRole: 'Frontend Developer',
        experienceLevel: 'Fresher',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      });

      const updated = await repo.update('res-upd-1', 'uid-1', {
        targetRole: 'Full Stack Developer',
      });
      expect(updated.targetRole).toBe('Full Stack Developer');
    } finally {
      await fs.promises.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('11. detects ephemeral Vercel serverless filesystem incompatibility in LocalDiskResumeFileStorageProvider', async () => {
    process.env.VERCEL = '1';
    const provider = new LocalDiskResumeFileStorageProvider();
    const probe = await provider.checkWritable();
    expect(probe.writable).toBe(false);
    expect(probe.errorCode).toBe('SERVERLESS_STORAGE_UNSUPPORTED');
  });

  it('12. completes analysis job synchronously with 200 OK in Vercel serverless mode and sets trustProxy=1', async () => {
    process.env.VERCEL = '1';
    delete process.env.TRUST_PROXY;
    expect(getServerConfig().trustProxy).toBe(1);

    stubAuthAndFirestore({ authenticatedUid: 'uid-vercel-1' });
    mockGenerateContent.mockResolvedValueOnce({ text: makeValidGeminiPayload(91) });

    const res = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText:
          'Sudhir Kumar. Full Stack Developer with React, Node.js, TypeScript, Express, MongoDB, and REST APIs.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        resumeFileName: 'Sudhir_Resume.pdf',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('completed');
    expect(res.body.data.progress).toBe(100);
    expect(res.body.data.result.overallScore).toBe(91);
  });

  it('13. api/index.ts restores rewritten /api/* pathname cleanly for Vercel Serverless', async () => {
    const mockReq: any = {
      method: 'GET',
      url: '/api/index?__vercel_api_path=health&check=1',
      headers: { host: 'resumeai-ten.vercel.app' },
      socket: { remoteAddress: '127.0.0.1', encrypted: true },
    };

    const res = await new Promise<{ statusCode: number; body: any }>((resolve) => {
      const chunks: Buffer[] = [];
      const mockRes: any = {
        statusCode: 200,
        headers: {} as Record<string, string>,
        setHeader(k: string, v: string) {
          this.headers[k.toLowerCase()] = v;
        },
        getHeader(k: string) {
          return this.headers[k.toLowerCase()];
        },
        removeHeader(k: string) {
          delete this.headers[k.toLowerCase()];
        },
        write(chunk: any) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          return true;
        },
        end(chunk?: any) {
          if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
          }
          resolve({
            statusCode: this.statusCode,
            body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'),
          });
        },
      };
      vercelApiHandler(mockReq, mockRes);
    });

    expect(mockReq.url).toBe('/api/health?check=1');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('14. buildGeminiAnalysisConfig omits thinkingConfig on flash-lite models that reject it', () => {
    const cfg35Lite = buildGeminiAnalysisConfig({
      modelName: 'gemini-3.5-flash-lite',
      systemInstruction: 'Return JSON',
    });
    const cfgLatestLite = buildGeminiAnalysisConfig({
      modelName: 'gemini-flash-lite-latest',
      systemInstruction: 'Return JSON',
    });
    const cfg31Lite = buildGeminiAnalysisConfig({
      modelName: 'gemini-3.1-flash-lite',
      systemInstruction: 'Return JSON',
    });

    expect(cfg35Lite.thinkingConfig).toBeUndefined();
    expect(cfgLatestLite.thinkingConfig).toBeUndefined();
    expect(cfg31Lite.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });

  it('15. callGeminiWithFallback fails over past model-specific 400 INVALID_ARGUMENT to working backup model', async () => {
    const prevModel = process.env.GEMINI_MODEL;
    const prevFallback = process.env.GEMINI_FALLBACK_MODELS;
    process.env.GEMINI_MODEL = 'gemini-3.6-flash';
    process.env.GEMINI_FALLBACK_MODELS = 'gemini-3.5-flash-lite,gemini-3-flash-preview';

    const attempted: string[] = [];
    try {
      const result = await callGeminiWithFallback(async (modelName) => {
        attempted.push(modelName);
        if (modelName === 'gemini-3.6-flash') {
          throw new Error('504 DEADLINE_EXCEEDED');
        }
        if (modelName === 'gemini-3.5-flash-lite') {
          throw new Error('400 INVALID_ARGUMENT: Request contains an invalid argument.');
        }
        return { ok: true, modelName };
      }, 'req-fallback-invalid-arg');

      expect(result).toEqual({ ok: true, modelName: 'gemini-3-flash-preview' });
      expect(attempted).toEqual([
        'gemini-3.6-flash',
        'gemini-3.5-flash-lite',
        'gemini-3-flash-preview',
      ]);
    } finally {
      process.env.GEMINI_MODEL = prevModel;
      process.env.GEMINI_FALLBACK_MODELS = prevFallback;
    }
  });
});
