import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import {
  app,
  userAiRequestTimestamps,
  activeOperationLocks,
} from '../../server';
import PDFDocument from 'pdfkit';

// Mock GoogleGenAI client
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

// Helper to create an in-memory PDF buffer with selectable text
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

// Minimal mock token that satisfies JWT structure
const VALID_JWT = 'headerPart.payloadPart.signaturePart';

function mockFirebaseAuth(uid: string = 'test-uid-123') {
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

describe('POST /api/analyze-resume File Upload & Analysis Integration', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockGenerateContent.mockReset();
    mockListModels.mockReset();
    userAiRequestTimestamps.clear();
    activeOperationLocks.clear();
    mockFirebaseAuth('test-user-999');
  });

  it('rejects unsupported media types with 415 when Content-Type is invalid', async () => {
    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Content-Type', 'text/xml')
      .send('<xml>invalid</xml>');

    expect(res.status).toBe(415);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('rejects unauthenticated requests with 401', async () => {
    const pdfBuf = await createPdfBuffer('Short text');
    const res = await request(app)
      .post('/api/analyze-resume')
      .attach('resume', pdfBuf, 'resume.pdf')
      .field('targetRole', 'Frontend Developer');

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('AUTH_REQUIRED');
  });

  it('rejects unsupported file formats (.txt) with 400', async () => {
    const textBuf = Buffer.from('Just plain text resume');
    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', textBuf, 'resume.txt')
      .field('targetRole', 'Software Engineer');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNSUPPORTED_FILE_FORMAT');
  });

  it('rejects oversized files exceeding 5MB limit with 413', async () => {
    // 5MB + 10KB dummy buffer with PDF extension
    const largeBuf = Buffer.alloc(5 * 1024 * 1024 + 10240, 0x25); // '%PDF' starts with 0x25
    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', largeBuf, 'huge_resume.pdf')
      .field('targetRole', 'Software Engineer');

    expect(res.status).toBe(413);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('detects image-only/scanned PDFs with insufficient text (<50 chars) and returns 400', async () => {
    const sparsePdf = await createPdfBuffer('Too short');
    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', sparsePdf, 'scanned_image.pdf')
      .field('targetRole', 'Software Engineer');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('SCANNED_OR_EMPTY_PDF');
  });

  it('rejects request when targetRole is missing', async () => {
    const validPdf = await createPdfBuffer(
      'Jane Doe is a Senior Full Stack Software Engineer with deep expertise in TypeScript, React, Node.js, and cloud platforms.'
    );
    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', validPdf, 'resume.pdf')
      .field('targetRole', '  ');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('MISSING_FIELD');
  });

  it('successfully uploads valid PDF, extracts text, calls Gemini, and returns structured analysis', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overallScore: 88,
        atsScore: 85,
        contentScore: 80,
        skillsScore: 90,
        experienceScore: 75,
        formattingScore: 95,
        keywordScore: 82,
        roleMatchScore: 88,
        summary: 'Excellent candidate profile with strong React and TypeScript experience.',
        strengths: [
          { title: 'Frontend Expertise', description: 'Strong React skills', impact: 'High' },
        ],
        weaknesses: [
          { title: 'Cloud Depth', description: 'Could highlight AWS or GCP', impact: 'Medium' },
        ],
        missingSkills: ['Docker'],
        missingKeywords: [
          { keyword: 'CI/CD', importance: 'High', reason: 'Commonly expected for SWE roles' },
        ],
        recommendations: [
          {
            title: 'Add Cloud Projects',
            description: 'Showcase containerized applications',
            impact: 'High',
            category: 'Skills',
            suggestedAction: 'Deploy a demo app using Docker',
          },
        ],
        jobReadiness: {
          level: 'Strong',
          summary: 'Candidate is well-prepared for entry-level Software Engineer roles.',
        },
        matchedSkills: ['React', 'TypeScript', 'Node.js'],
      }),
    });

    const validPdf = await createPdfBuffer(
      'Shravan Chaudhary\n' +
      'Software Engineer | React, TypeScript, Node.js\n' +
      'Experience: Built scalable frontend and backend features for web applications.\n' +
      'Education: BS in Computer Science.'
    );

    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', validPdf, 'Shravan_Chaudhary_Resume.pdf')
      .field('targetRole', 'Software Engineer')
      .field('experienceLevel', 'Fresher');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeDefined();
    expect(res.body.data.overallScore).toBeGreaterThanOrEqual(0);
    expect(res.body.data.overallScore).toBeLessThanOrEqual(100);
    expect(res.body.data.atsScore).toBeGreaterThanOrEqual(0);
    expect(res.body.data.targetRole).toBe('Software Engineer');
    expect(res.body.data.fileName).toBe('Shravan_Chaudhary_Resume.pdf');
    expect(Array.isArray(res.body.data.strengths)).toBe(true);
    expect(Array.isArray(res.body.data.recommendations)).toBe(true);
  });

  it('successfully analyzes resume text via application/json request with Content-Type: application/json', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overallScore: 92,
        atsScore: 90,
        contentScore: 88,
        skillsScore: 95,
        experienceScore: 85,
        formattingScore: 90,
        keywordScore: 92,
        roleMatchScore: 94,
        summary: 'Outstanding Full Stack Developer candidate with proven React and Node expertise.',
        strengths: [
          { title: 'Full Stack Architecture', description: 'Proficient across client and server', impact: 'High' },
        ],
        weaknesses: [
          { title: 'GraphQL', description: 'Consider adding GraphQL API examples', impact: 'Low' },
        ],
        missingSkills: ['GraphQL'],
        missingKeywords: [
          { keyword: 'Microservices', importance: 'Medium', reason: 'High demand in modern stacks' },
        ],
        recommendations: [
          {
            title: 'Highlight Cloud Deployments',
            description: 'Detail CI/CD pipeline and container orchestration',
            impact: 'High',
            category: 'Experience',
            suggestedAction: 'Add bullet point about deployment automation',
          },
        ],
        jobReadiness: {
          level: 'Strong',
          summary: 'Candidate is fully qualified for Full Stack Developer positions.',
        },
        matchedSkills: ['React', 'TypeScript', 'Node.js', 'PostgreSQL'],
      }),
    });

    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .set('Content-Type', 'application/json')
      .send({
        resumeText: 'Sudhir Chaudhary is a Full Stack Developer with 4 years building React, Node.js, and TypeScript services.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        resumeFileName: 'Sudhir_Resume.pdf',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.overallScore).toBe(92);
    expect(res.body.data.targetRole).toBe('Full Stack Developer');
    expect(res.body.data.fileName).toBe('Sudhir_Resume.pdf');
  });

  it('JSON-only endpoint (/api/job-match) strictly rejects multipart/form-data with 415 Content-Type must be application/json', async () => {
    const pdfBuf = await createPdfBuffer('Dummy resume content for job match test');
    const res = await request(app)
      .post('/api/job-match')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .attach('resume', pdfBuf, 'resume.pdf')
      .field('targetRole', 'Full Stack Developer')
      .field('jobDescription', 'Senior React engineer');

    expect(res.status).toBe(415);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(res.body.error.message).toBe('Content-Type must be application/json.');
  });

  it('Mode B: successfully analyzes resume with NO job description and returns jobDescriptionProvided=false', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overallScore: 85,
        atsScore: 82,
        contentScore: 80,
        skillsScore: 88,
        experienceScore: 78,
        formattingScore: 85,
        keywordScore: 84,
        roleMatchScore: 86,
        summary: 'Solid candidate benchmarked against standard industry expectations.',
        strengths: [{ title: 'Core Skills', description: 'Strong programming fundamentals', impact: 'High' }],
        weaknesses: [{ title: 'Cloud', description: 'Could add cloud platform experience', impact: 'Medium' }],
        missingSkills: ['AWS'],
        missingKeywords: [{ keyword: 'Unit Testing', importance: 'High', reason: 'Essential industry skill' }],
        recommendations: [{ title: 'Learn Docker', description: 'Add container skills', impact: 'High', category: 'Skills', suggestedAction: 'Containerize an app' }],
        jobReadiness: { level: 'Good', summary: 'Ready for entry-level roles.' },
        matchedSkills: ['JavaScript', 'Node.js'],
      }),
    });

    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .set('Content-Type', 'application/json')
      .send({
        resumeText: 'Jane Doe is a software engineer proficient in JavaScript, Node.js, and SQL databases.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        // jobDescription omitted
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.overallScore).toBe(85);
    expect(res.body.data.jobDescriptionProvided).toBe(false);
    expect(res.body.data.jobDescription).toBeUndefined();
  });

  it('Mode A: successfully analyzes resume with job description provided and returns jobDescriptionProvided=true', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overallScore: 91,
        atsScore: 90,
        contentScore: 88,
        skillsScore: 92,
        experienceScore: 85,
        formattingScore: 90,
        keywordScore: 91,
        roleMatchScore: 93,
        summary: 'Excellent match for the specified job posting requirements.',
        strengths: [{ title: 'Full Stack Match', description: 'Matches required tech stack', impact: 'High' }],
        weaknesses: [],
        missingSkills: [],
        missingKeywords: [],
        recommendations: [],
        jobReadiness: { level: 'Strong', summary: 'Direct match for this role.' },
        matchedSkills: ['React', 'TypeScript', 'Node.js'],
      }),
    });

    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .set('Content-Type', 'application/json')
      .send({
        resumeText: 'Jane Doe is a software engineer proficient in React, TypeScript, and Node.js.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        jobDescription: 'Seeking a Full Stack Developer skilled in React and TypeScript to build web apps.',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.jobDescriptionProvided).toBe(true);
    expect(res.body.data.jobDescription).toContain('Seeking a Full Stack Developer');
  });

  it('treats whitespace-only job description as omitted (Mode B)', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overallScore: 84,
        atsScore: 80,
        summary: 'Evaluated against industry benchmarks.',
        strengths: [],
        weaknesses: [],
        recommendations: [],
        jobReadiness: { level: 'Good', summary: 'Good foundation.' },
      }),
    });

    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .set('Content-Type', 'application/json')
      .send({
        resumeText: 'Jane Doe is a software engineer proficient in React, TypeScript, and Node.js.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        jobDescription: '    \n\t   ',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.jobDescriptionProvided).toBe(false);
  });

  it('handles client-side local resumeId (local-*) without failing with 404', async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        overallScore: 89,
        atsScore: 87,
        summary: 'Successful analysis with local storage fallback.',
        strengths: [],
        weaknesses: [],
        recommendations: [],
        jobReadiness: { level: 'Strong', summary: 'Well aligned.' },
      }),
    });

    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .set('Content-Type', 'application/json')
      .send({
        resumeText: 'Jane Doe is a software engineer proficient in React, TypeScript, and Node.js.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        resumeId: `local-${Date.now()}`,
        resumeFileName: 'Sudhir_Resume.pdf',
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.overallScore).toBe(89);
  });

  it('strictly rejects cloud resumeId belonging to another user with 403 FORBIDDEN_RESOURCE', async () => {
    // Mock Firestore returning a document owned by someone else
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('identitytoolkit.googleapis.com')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({ users: [{ localId: 'requester-user-123' }] }),
          });
        }
        if (url.includes('firestore.googleapis.com')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              fields: {
                userId: { stringValue: 'other-user-999' }, // Different user
                fileName: { stringValue: 'Victim_Resume.pdf' },
              },
            }),
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      })
    );

    const res = await request(app)
      .post('/api/analyze-resume')
      .set('Authorization', `Bearer ${VALID_JWT}`)
      .set('Content-Type', 'application/json')
      .send({
        resumeText: 'Jane Doe is a software engineer proficient in React, TypeScript, and Node.js.',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
        resumeId: 'cloud-resume-belonging-to-other-user',
      });

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN_RESOURCE');
    expect(res.body.error.message).toBe('Unable to access or analyze this resume.');
  });
});
