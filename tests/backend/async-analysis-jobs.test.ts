import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import PDFDocument from 'pdfkit';
import {
  app,
  userAiRequestTimestamps,
  activeOperationLocks,
} from '../../server';
import { analysisJobRepository } from '../../server/repositories/analysisJobRepository';

const mockGenerateContent = vi.fn();
const mockListModels = vi.fn();

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  class MockGoogleGenAI {
    apiKey: string;
    models: { generateContent: any; list: any };
    constructor(config: { apiKey: string }) {
      this.apiKey = config.apiKey;
      this.models = {
        generateContent: mockGenerateContent,
        list: mockListModels,
      };
    }
  }
  return {
    ...actual,
    GoogleGenAI: MockGoogleGenAI,
  };
});

function createPdfBuffer(text: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.text(text);
    doc.end();
  });
}

function makeGeminiAnalysisJson(role = 'Full Stack Developer', score = 82) {
  return JSON.stringify({
    overallScore: score,
    atsScore: score - 2,
    contentScore: score - 1,
    skillsScore: score + 3,
    experienceScore: 72,
    formattingScore: 86,
    keywordScore: 80,
    roleMatchScore: score,
    summary: `Strong ${role} candidate profile with verified project delivery.`,
    strengths: [
      {
        title: 'Relevant Full Stack Skills',
        description: 'Demonstrates practical proficiency with React, Node.js, and REST APIs.',
      },
    ],
    weaknesses: [
      {
        title: 'Quantified Metrics',
        description: 'Add latency, throughput, or conversion improvements to project bullets.',
        priority: 'High',
      },
    ],
    missingSkills: ['Docker', 'CI/CD'],
    missingKeywords: ['System Design', 'Unit Testing'],
    recommendations: [
      {
        priority: 'High',
        section: 'Experience',
        title: 'Quantify project impact',
        description: 'Include measurable outcomes across core web projects.',
        example: 'Reduced API response time by 42% using Redis caching.',
      },
    ],
    jobReadiness: {
      level: 'Good',
      summary: 'Well suited for fresher Full Stack Developer interviews.',
    },
    matchedSkills: [
      { name: 'React', status: 'matched' },
      { name: 'Node.js', status: 'matched' },
      { name: 'TypeScript', status: 'partial' },
    ],
  });
}

const VALID_JWT = 'headerPart.payloadPart.signaturePart';

function mockFirebaseAuth(uid = 'uid-async-1') {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string) => {
      if (url.includes('identitytoolkit.googleapis.com')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ users: [{ localId: uid }] }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({}),
      });
    })
  );
}

async function pollUntilSettled(jobId: string, maxAttempts = 120): Promise<any> {
  for (let i = 0; i < maxAttempts; i++) {
    const res = await request(app)
      .get(`/api/analyze-resume/jobs/${jobId}`)
      .set('Authorization', `Bearer ${VALID_JWT}`);

    expect(res.status).toBe(200);
    const data = res.body.data;
    if (data.status === 'completed' || data.status === 'failed') {
      return data;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Job ${jobId} did not settle within ${maxAttempts} polls`);
}

describe('Async Resume Analysis Jobs API (/api/analyze-resume/jobs)', () => {
  const originalPrimary = process.env.GEMINI_MODEL;
  const originalFallbacks = process.env.GEMINI_FALLBACK_MODELS;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockGenerateContent.mockReset();
    mockListModels.mockReset();
    userAiRequestTimestamps.clear();
    activeOperationLocks.clear();
    analysisJobRepository.clear();
    mockFirebaseAuth('uid-async-1');
    process.env.GEMINI_MODEL = 'gemini-3-flash-preview';
    process.env.GEMINI_FALLBACK_MODELS = 'gemini-3.5-flash';
  });

  afterEach(() => {
    if (originalPrimary !== undefined) {
      process.env.GEMINI_MODEL = originalPrimary;
    } else {
      delete process.env.GEMINI_MODEL;
    }
    if (originalFallbacks !== undefined) {
      process.env.GEMINI_FALLBACK_MODELS = originalFallbacks;
    } else {
      delete process.env.GEMINI_FALLBACK_MODELS;
    }
  });

  it('processes small uploaded PDF for Full Stack Developer (Fresher, no JD) asynchronously to completion', async () => {
    mockGenerateContent.mockResolvedValue({
      text: makeGeminiAnalysisJson('Full Stack Developer', 84),
    });

    const pdfBuffer = await createPdfBuffer(
      'Sudhir Kumar\nFull Stack Developer\nSkills: React, Node.js, TypeScript, Express, MongoDB.\nProjects: Built an e-commerce web app with authentication and REST APIs.'
    );

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', pdfBuffer, {
        filename: 'Sudhir_Resume.pdf',
        contentType: 'application/pdf',
      })
      .field('targetRole', 'Full Stack Developer')
      .field('experienceLevel', 'Fresher');

    expect(startRes.status).toBe(202);
    expect(startRes.body.success).toBe(true);
    expect(startRes.body.data.jobId).toBeTruthy();
    expect(startRes.body.data.fileName).toBe('Sudhir_Resume.pdf');
    expect(startRes.body.data.targetRole).toBe('Full Stack Developer');
    expect(startRes.body.data.experienceLevel).toBe('Fresher');
    expect(startRes.body.data.jobDescriptionProvided).toBe(false);

    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('completed');
    expect(settled.stage).toBe('completed');
    expect(settled.progress).toBe(100);
    expect(settled.result.overallScore).toBe(84);
  });

  it('processes large resume text with job description cleanly without token overflow', async () => {
    let capturedContents = '';
    mockGenerateContent.mockImplementation(async (params: any) => {
      capturedContents = String(params.contents || '');
      return {
        text: makeGeminiAnalysisJson('Backend Engineer', 88),
      };
    });

    const largeResumeText = [
      'Senior Software Engineer Summary and Skills: Node.js, TypeScript, PostgreSQL, Redis, Kubernetes.',
      ...Array.from(
        { length: 400 },
        (_, i) =>
          `Project experience bullet ${i}: Designed distributed backend microservice pipelines handling high throughput.`
      ),
    ].join('\n');

    expect(largeResumeText.length).toBeGreaterThan(28000);

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText: largeResumeText,
        targetRole: 'Backend Engineer',
        experienceLevel: 'Fresher',
        jobDescription: 'Looking for Node.js, TypeScript, and PostgreSQL experience.',
        resumeFileName: 'Large_MultiPage_Resume.pdf',
      });

    expect(startRes.status).toBe(202);
    expect(startRes.body.data.jobDescriptionProvided).toBe(true);

    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('completed');
    expect(settled.result.overallScore).toBe(88);
    expect(capturedContents).toContain('[... middle section truncated for length ...]');
  });

  it('rejects empty or corrupt PDF uploads clearly', async () => {
    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', Buffer.from('not-a-valid-pdf-stream'), {
        filename: 'corrupt.pdf',
        contentType: 'application/pdf',
      })
      .field('targetRole', 'Full Stack Developer')
      .field('experienceLevel', 'Fresher');

    expect(startRes.status).toBe(202);
    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('failed');
    expect(settled.error.message).toMatch(/extract|readable|corrupt|PDF/i);
  });

  it('falls back cleanly to secondary Gemini model when primary model returns 503 high demand', async () => {
    const modelsCalled: string[] = [];
    mockGenerateContent.mockImplementation(async (params: any) => {
      modelsCalled.push(params.model);
      if (params.model === 'gemini-3-flash-preview') {
        const err: any = new Error(
          JSON.stringify({ error: { code: 503, message: 'This model is currently experiencing high demand.', status: 'UNAVAILABLE' } })
        );
        err.status = 503;
        throw err;
      }
      return {
        text: makeGeminiAnalysisJson('Full Stack Developer', 79),
      };
    });

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText: 'Sudhir Full Stack Developer React Node.js TypeScript SQL Docker REST APIs.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        resumeFileName: 'Sudhir_Resume.pdf',
      });

    expect(startRes.status).toBe(202);
    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('completed');
    expect(settled.result.overallScore).toBe(79);
    expect(modelsCalled).toContain('gemini-3-flash-preview');
    expect(modelsCalled).toContain('gemini-3.5-flash');
  });

  it('deduplicates active identical job submissions unless forceRetry is true', async () => {
    const pendingResolvers: Array<(value: any) => void> = [];
    mockGenerateContent.mockImplementation(
      () =>
        new Promise((resolve) => {
          pendingResolvers.push(resolve);
        })
    );

    const payload = {
      resumeText: 'Sudhir Resume Full Stack Developer React Node TypeScript Express MongoDB.',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      resumeFileName: 'Sudhir_Resume.pdf',
    };

    const firstRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send(payload);
    expect(firstRes.status).toBe(202);

    const dupRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send(payload);
    expect(dupRes.status).toBe(200);
    expect(dupRes.body.data.existingJob).toBe(true);
    expect(dupRes.body.data.jobId).toBe(firstRes.body.data.jobId);

    const retryRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({ ...payload, forceRetry: true, attemptNumber: 2 });
    expect(retryRes.status).toBe(202);
    expect(retryRes.body.data.jobId).not.toBe(firstRes.body.data.jobId);
    expect(retryRes.body.data.attemptNumber).toBe(2);

    // Wait briefly so both background tasks reach mockGenerateContent
    await new Promise((r) => setTimeout(r, 30));
    while (pendingResolvers.length > 0) {
      const resolveFn = pendingResolvers.shift()!;
      resolveFn({ text: makeGeminiAnalysisJson('Full Stack Developer', 85) });
    }
    await pollUntilSettled(firstRes.body.data.jobId);
    await pollUntilSettled(retryRes.body.data.jobId);
  });

  it('enforces strict user ownership on GET /api/analyze-resume/jobs/:jobId', async () => {
    mockGenerateContent.mockResolvedValue({
      text: makeGeminiAnalysisJson('Full Stack Developer', 81),
    });

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText: 'Owner A resume text with sufficient skills and project experience details.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
      });

    const jobId = startRes.body.data.jobId;
    await pollUntilSettled(jobId);

    // Switch authenticated identity to another user
    mockFirebaseAuth('uid-other-user-999');

    const forbiddenRes = await request(app)
      .get(`/api/analyze-resume/jobs/${jobId}`)
      .set('Authorization', `Bearer ${VALID_JWT}`);
    expect(forbiddenRes.status).toBe(403);

    const notFoundRes = await request(app)
      .get('/api/analyze-resume/jobs/non-existent-job-id')
      .set('Authorization', `Bearer ${VALID_JWT}`);
    expect(notFoundRes.status).toBe(404);
  });

  it('fails over immediately on GEMINI_TIMEOUT without retrying the stalled primary model twice', async () => {
    const modelsInvoked: string[] = [];
    mockGenerateContent.mockImplementation(async (params: any) => {
      modelsInvoked.push(params.model);
      if (params.model === 'gemini-3-flash-preview') {
        throw new Error('GEMINI_TIMEOUT');
      }
      return {
        text: makeGeminiAnalysisJson('Full Stack Developer', 83),
        usageMetadata: {
          promptTokenCount: 240,
          candidatesTokenCount: 380,
          thoughtsTokenCount: 0,
          totalTokenCount: 620,
        },
      };
    });

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .send({
        resumeText:
          'Sudhir Chaudhary\nsudhir@example.com | github.com/sudhir\nSKILLS\nReact, Node.js, TypeScript, Express, MongoDB.\nPROJECTS\nBuilt TaskFlow with 40% faster API response.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        resumeFileName: 'Sudhir_Resume.pdf',
      });

    expect(startRes.status).toBe(202);
    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('completed');
    expect(settled.result.overallScore).toBe(83);
    expect(settled.result.atsBreakdown).toBeDefined();
    expect(settled.result.atsBreakdown.hybridAtsScore).toBeGreaterThan(0);
    // Primary model called ONLY ONCE (fail-fast timeout), then switched straight to backup!
    expect(modelsInvoked).toEqual(['gemini-3-flash-preview', 'gemini-3.5-flash']);
  });

  it('rejects empty/scanned PDF with <50 chars cleanly and records failure status', async () => {
    const blankPdf = await createPdfBuffer('Hi');

    const startRes = await request(app)
      .post('/api/analyze-resume/jobs')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', blankPdf, {
        filename: 'empty_scanned.pdf',
        contentType: 'application/pdf',
      })
      .field('targetRole', 'Full Stack Developer')
      .field('experienceLevel', 'Fresher');

    expect(startRes.status).toBe(202);
    const settled = await pollUntilSettled(startRes.body.data.jobId);
    expect(settled.status).toBe('failed');
    expect(settled.error.message).toMatch(/image-based|selectable text|insufficient/i);
  });
});
