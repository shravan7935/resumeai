import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import {
  app,
  getGeminiClient,
  resetGeminiClient,
  validateGeminiConfig,
  getGeminiModel,
  DEFAULT_GEMINI_MODEL,
  classifyGeminiError,
  safeParseJson,
  normalizeInputText,
  checkUserRateLimit,
  acquireOperationLock,
  releaseOperationLock,
  metrics,
  userAiRequestTimestamps,
  activeOperationLocks,
  recentAnalysesCache,
} from '../../server';
import { callGeminiWithRetry } from '../../server/geminiService';

// Mock GoogleGenAI client with constructor support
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

describe('Gemini API Integration & End-to-End Feature Verification', () => {
  const originalEnv = process.env;
  const VALID_TOKEN = 'Bearer headerPart.payloadPart.signaturePart';

  beforeEach(() => {
    vi.restoreAllMocks();
    mockGenerateContent.mockReset();
    mockListModels.mockReset();
    process.env = { ...originalEnv };
    resetGeminiClient();
    userAiRequestTimestamps.clear();
    activeOperationLocks.clear();
    recentAnalysesCache.clear();
  });

  afterEach(() => {
    process.env = originalEnv;
    resetGeminiClient();
  });

  // Helper to mock Google Identity Toolkit token lookup and Firestore
  function mockFirebaseAuth(uid: string = 'test-uid-123', resumeOwnerUid: string = uid) {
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
        if (url.includes('firestore.googleapis.com')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: async () => ({
              fields: {
                userId: { stringValue: resumeOwnerUid },
                fileName: { stringValue: 'Test_Resume.pdf' },
              },
            }),
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      })
    );
  }

  // -------------------------------------------------------------------------
  // Test 1: Missing GEMINI_API_KEY
  // -------------------------------------------------------------------------
  describe('1. Missing GEMINI_API_KEY Handling', () => {
    it('rejects client instantiation when GEMINI_API_KEY is missing or unconfigured', () => {
      delete process.env.GEMINI_API_KEY;
      resetGeminiClient();

      expect(() => getGeminiClient()).toThrow(
        'GEMINI_API_KEY environment variable is missing or unconfigured.'
      );

      const status = validateGeminiConfig();
      expect(status.isValid).toBe(false);
      expect(status.message).toContain('GEMINI_API_KEY environment variable is missing');
    });

    it('rejects placeholder key value safely', () => {
      process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';
      resetGeminiClient();

      expect(() => getGeminiClient()).toThrow('missing or unconfigured');
      const status = validateGeminiConfig();
      expect(status.isValid).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Test 2: Valid configuration without exposing key
  // -------------------------------------------------------------------------
  describe('2. Valid Configuration & Secret Leak Prevention', () => {
    it('validates configuration without printing or returning the real API key', () => {
      const secretKey = 'TEST_SECRET_KEY_1234567890_ABCD';
      process.env.GEMINI_API_KEY = secretKey;
      resetGeminiClient();

      const validation = validateGeminiConfig();
      expect(validation.isValid).toBe(true);
      expect(validation.model).toBe('gemini-3.8-flash');

      // Verify the returned message does NOT leak the key
      const serialized = JSON.stringify(validation);
      expect(serialized).not.toContain(secretKey);
      expect(validation.message).toBe('Gemini API configuration validated.');
    });

    it('dynamically resolves model from process.env.GEMINI_MODEL and defaults to gemini-3.8-flash', () => {
      delete process.env.GEMINI_MODEL;
      expect(getGeminiModel()).toBe('gemini-3.8-flash');

      process.env.GEMINI_MODEL = 'gemini-3.8-flash';
      expect(getGeminiModel()).toBe('gemini-3.8-flash');

      process.env.GEMINI_MODEL = 'custom-gemini-test-model';
      expect(getGeminiModel()).toBe('custom-gemini-test-model');
    });
  });

  // -------------------------------------------------------------------------
  // Test 3: Successful mocked Gemini response with configured model
  // -------------------------------------------------------------------------
  describe('3. Successful Mocked Gemini Response with Configured Model', () => {
    it('instantiates client and invokes generateContent with expected parameters and model', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_KEY_FOR_MOCK_12345';
      process.env.GEMINI_MODEL = 'gemini-3.8-flash';
      resetGeminiClient();

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({ overallScore: 88, atsScore: 85 }),
      });

      const client = getGeminiClient();
      const result = await client.models.generateContent({
        model: getGeminiModel(),
        contents: 'Test prompt',
      });

      expect(mockGenerateContent).toHaveBeenCalledTimes(1);
      expect(mockGenerateContent).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'gemini-3.8-flash',
        })
      );
      const parsed = safeParseJson<{ overallScore: number }>(result.text);
      expect(parsed?.overallScore).toBe(88);
    });

    it('ensures backend endpoints invoke generateContent using the configured model', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_KEY_FOR_MOCK_12345';
      process.env.GEMINI_MODEL = 'gemini-3.8-flash';
      resetGeminiClient();
      mockFirebaseAuth('user-model-check');

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          overallScore: 90,
          atsScore: 90,
          jobReadiness: { level: 'Strong', summary: 'Ready' },
          strengths: [],
          weaknesses: [],
          recommendations: [],
          matchedSkills: ['TypeScript'],
        }),
      });

      await request(app)
        .post('/api/analyze-resume')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeText: 'Experienced developer with TypeScript and React skills. Built fast applications.',
          targetRole: 'Software Engineer',
          experienceLevel: 'Fresher',
        });

      expect(mockGenerateContent).toHaveBeenCalledWith(
        expect.objectContaining({
          model: 'gemini-3.8-flash',
        })
      );
    });
  });

  // -------------------------------------------------------------------------
  // Test 4: Invalid or empty input
  // -------------------------------------------------------------------------
  describe('4. Input Validation & Error Handling on Empty/Malformed Requests', () => {
    it('returns 400 when resumeText is too short on /api/analyze-resume', async () => {
      mockFirebaseAuth('user-abc');

      const res = await request(app)
        .post('/api/analyze-resume')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeText: 'Too short',
          targetRole: 'Software Engineer',
          experienceLevel: 'Fresher',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('INSUFFICIENT_INPUT');
    });

    it('returns 400 when targetRole is missing', async () => {
      mockFirebaseAuth('user-abc');

      const res = await request(app)
        .post('/api/analyze-resume')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeText: 'A'.repeat(100),
          targetRole: '   ',
          experienceLevel: 'Fresher',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('MISSING_FIELD');
    });

    it('returns 400 when bullet point is too long on /api/rewrite-bullet', async () => {
      mockFirebaseAuth('user-abc');

      const res = await request(app)
        .post('/api/rewrite-bullet')
        .set('Authorization', VALID_TOKEN)
        .send({
          bullet: 'B'.repeat(1001),
          targetRole: 'Software Engineer',
          experienceLevel: 'Fresher',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('BULLET_TOO_LONG');
    });
  });

  // -------------------------------------------------------------------------
  // Test 5: Malformed or empty AI output
  // -------------------------------------------------------------------------
  describe('5. Malformed or Empty AI Output Handling', () => {
    it('safeParseJson returns null for malformed or empty output without throwing', () => {
      expect(safeParseJson('')).toBeNull();
      expect(safeParseJson(null)).toBeNull();
      expect(safeParseJson(undefined)).toBeNull();
      expect(safeParseJson('Invalid { json string')).toBeNull();
      expect(safeParseJson('{"unfinished":')).toBeNull();
    });

    it('safeParseJson extracts JSON enclosed within markdown codeblocks', () => {
      const markdownJson = '```json\n{"score": 92, "category": "ATS"}\n```';
      const parsed = safeParseJson<{ score: number }>(markdownJson);
      expect(parsed).toEqual({ score: 92, category: 'ATS' });
    });

    it('safely handles malformed AI output on /api/analyze-resume without crashing or leaking secrets', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_KEY_FOR_MOCK_12345';
      resetGeminiClient();
      mockFirebaseAuth('user-malformed');

      mockGenerateContent.mockResolvedValueOnce({
        text: 'This is invalid non-json response text from the model.',
      });

      const res = await request(app)
        .post('/api/analyze-resume')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeText: 'Experienced developer with TypeScript and React skills. Built fast applications.',
          targetRole: 'Software Engineer',
          experienceLevel: 'Fresher',
        });

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBeDefined();
    });
  });

  // -------------------------------------------------------------------------
  // Test 6: Rate-limit, high-demand 503, invalid model, and upstream API errors
  // -------------------------------------------------------------------------
  describe('6. Rate Limit, High Demand & Upstream API Errors', () => {
    it('classifies upstream RESOURCE_EXHAUSTED into 429 QUOTA_EXCEEDED', () => {
      const err = new Error('429 RESOURCE_EXHAUSTED: Quota exceeded for model');
      const classified = classifyGeminiError(err, 'FAIL', 'default message');

      expect(classified.statusCode).toBe(429);
      expect(classified.code).toBe('QUOTA_EXCEEDED');
      expect(classified.message).toContain('rate limit reached');
    });

    it('classifies upstream 503 high demand into 503 SERVICE_UNAVAILABLE', () => {
      const err = new Error(
        '503 This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.'
      );
      const classified = classifyGeminiError(err, 'FAIL', 'default message');

      expect(classified.statusCode).toBe(503);
      expect(classified.code).toBe('SERVICE_UNAVAILABLE');
      expect(classified.message).toContain('high demand');
    });

    it('classifies upstream invalid or unsupported model errors into 400 INVALID_MODEL', () => {
      const err1 = new Error('404 models/unsupported-model is not found for API version v1beta');
      const classified1 = classifyGeminiError(err1, 'FAIL', 'default message');

      expect(classified1.statusCode).toBe(400);
      expect(classified1.code).toBe('INVALID_MODEL');
      expect(classified1.message).toContain('unsupported or not found');

      const err2 = new Error('Invalid model name provided');
      const classified2 = classifyGeminiError(err2, 'FAIL', 'default message');
      expect(classified2.statusCode).toBe(400);
      expect(classified2.code).toBe('INVALID_MODEL');
    });

    it('enforces in-memory sliding window rate limit per user UID', () => {
      const testUid = 'test-rate-limit-user';
      for (let i = 0; i < 20; i++) {
        expect(checkUserRateLimit(testUid)).toBe(true);
      }
      expect(checkUserRateLimit(testUid)).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Test 7: Timeout and network failures
  // -------------------------------------------------------------------------
  describe('7. Timeout & Network Failure Recovery', () => {
    it('classifies GEMINI_TIMEOUT into 504 AI_TIMEOUT', () => {
      const err = new Error('GEMINI_TIMEOUT');
      const classified = classifyGeminiError(err, 'FAIL', 'default message');

      expect(classified.statusCode).toBe(504);
      expect(classified.code).toBe('AI_TIMEOUT');
      expect(classified.message).toContain('timed out');
    });

    it('callGeminiWithRetry retries transient network errors and succeeds', async () => {
      let attempts = 0;
      const transientFn = vi.fn().mockImplementation(async () => {
        attempts++;
        if (attempts === 1) {
          throw new Error('503 Service Unavailable');
        }
        return 'success';
      });

      const onRetry = vi.fn();
      const result = await callGeminiWithRetry(transientFn, 'req-retry-test', 2, onRetry);

      expect(result).toBe('success');
      expect(attempts).toBe(2);
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('callGeminiWithRetry does NOT retry permanent authentication errors', async () => {
      const authErrFn = vi.fn().mockImplementation(async () => {
        throw new Error('API key not valid. Please pass a valid API key.');
      });

      await expect(callGeminiWithRetry(authErrFn, 'req-auth-fail', 2)).rejects.toThrow(
        'API key not valid'
      );
      expect(authErrFn).toHaveBeenCalledTimes(1);
    });
  });

  // -------------------------------------------------------------------------
  // Test 8: Resume Analysis Pipeline
  // -------------------------------------------------------------------------
  describe('8. Resume Analysis End-to-End Pipeline', () => {
    it('returns full structured analysis when Gemini generates valid response', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_API_KEY_1234567890';
      resetGeminiClient();
      mockFirebaseAuth('user-pipeline');

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          overallScore: 86,
          atsScore: 84,
          contentScore: 82,
          skillsScore: 88,
          experienceScore: 80,
          formattingScore: 85,
          keywordScore: 78,
          roleMatchScore: 87,
          jobReadiness: {
            level: 'Strong',
            summary: 'Exceptional fit for Frontend engineering.',
          },
          strengths: [
            {
              title: 'Modern React Foundations',
              description: 'Demonstrates deep knowledge of React 18, Vite, and state managers.',
              impact: 'High',
            },
          ],
          weaknesses: [
            {
              title: 'Lack of Cloud CI/CD Details',
              description: 'Consider highlighting GitHub Actions or Docker deployment pipelines.',
              severity: 'Medium',
            },
          ],
          recommendations: [
            {
              title: 'Add metrics to project bullets',
              description: 'Quantify performance enhancements and user growth.',
              category: 'ATS',
              impact: 'High',
            },
          ],
          matchedSkills: ['TypeScript', 'JavaScript', 'React'],
          missingSkills: ['Kubernetes'],
          missingKeywords: ['CI/CD'],
        }),
      });

      const res = await request(app)
        .post('/api/analyze-resume')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeText:
            'SHRAVAN CHAUDHARY\nSoftware Engineer with experience in React, TypeScript, Node.js.\nBuilt high performance web applications.',
          targetRole: 'Frontend Developer',
          experienceLevel: 'Fresher',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.overallScore).toBe(86);
      expect(res.body.data.atsScore).toBe(84);
      expect(res.body.data.jobReadiness.level).toBe('Strong');
      expect(res.body.data.strengths.length).toBeGreaterThan(0);
      expect(res.body.data.matchedSkills).toContain('TypeScript');
    });
  });

  // -------------------------------------------------------------------------
  // Test 9: Job Matching Pipeline
  // -------------------------------------------------------------------------
  describe('9. Job Matching Pipeline', () => {
    it('returns match evaluation with matched & missing skills for target JD', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_API_KEY_1234567890';
      resetGeminiClient();
      mockFirebaseAuth('user-match');

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          matchScore: 82,
          keywordMatchScore: 78,
          skillsMatchScore: 85,
          experienceMatchScore: 80,
          strengths: ['Strong React ecosystem proficiency'],
          matchingSkills: [
            { skill: 'React', category: 'Frontend', evidence: 'Built web applications with React' },
            { skill: 'TypeScript', category: 'Languages', evidence: 'Used TypeScript for type safety' },
          ],
          missingSkills: [
            { skill: 'GraphQL', category: 'API', importance: 'Medium', whyItMatters: 'Required by role' },
          ],
          missingKeywords: ['CI/CD', 'Docker'],
          recommendations: [
            {
              priority: 'High',
              category: 'Skills',
              title: 'Learn GraphQL',
              description: 'Add a small GraphQL integration project to your portfolio.',
            },
          ],
          overallSummary: 'Strong match for this React Developer opening.',
        }),
      });

      const res = await request(app)
        .post('/api/job-match')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeId: 'res-valid-1',
          resumeText: 'Experienced in React, TypeScript, and REST APIs. Built 5 web applications.',
          targetRole: 'React Developer',
          jobDescription: 'Seeking React Developer with TypeScript and GraphQL experience.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.matchScore).toBe(82);
      expect(res.body.data.matchingSkills).toHaveLength(2);
      expect(res.body.data.missingSkills).toHaveLength(1);
    });
  });

  // -------------------------------------------------------------------------
  // Test 10: Cover Letter Generation Pipeline
  // -------------------------------------------------------------------------
  describe('10. Cover Letter Generation Pipeline', () => {
    it('generates tailored cover letter incorporating resume highlights and tone', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_API_KEY_1234567890';
      resetGeminiClient();
      mockFirebaseAuth('user-letter');

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          recipient: 'Dear Hiring Team',
          company: 'Acme Technologies',
          role: 'Software Engineer',
          letterBody:
            'Dear Hiring Team,\n\nI am writing to express my enthusiastic interest in the Software Engineer role...',
          highlightsUsed: ['Strong React and Node.js foundation', 'Internship experience building web dashboards'],
          toneApplied: 'Formal',
          wordCount: 150,
        }),
      });

      const res = await request(app)
        .post('/api/cover-letter')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeId: 'res-letter-1',
          resumeText: 'Shravan Chaudhary. Software Engineer with React, Node.js, and TypeScript experience.',
          targetRole: 'Software Engineer',
          jobDescription: 'Looking for a full stack engineer passionate about modern web apps.',
          tone: 'Formal',
          candidateName: 'Shravan Chaudhary',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.letterBody).toContain('Dear Hiring Team');
      expect(res.body.data.recipient).toContain('Dear Hiring Team');
      expect(res.body.data.highlightsUsed).toHaveLength(2);
    });
  });

  // -------------------------------------------------------------------------
  // Test 11: Recommendations, Bullet Rewriting (XYZ Formula) & Skill Gap
  // -------------------------------------------------------------------------
  describe('11. Bullet Rewriting & Skill-Gap Roadmap Generation', () => {
    it('rewrites bullet point into Google XYZ formula with metrics and impact', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_API_KEY_1234567890';
      resetGeminiClient();
      mockFirebaseAuth('user-bullet');

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          rewrittenBullet:
            'Architected dynamic dashboard components using React and TypeScript, boosting page rendering performance by 35% across 10,000 daily active users.',
          formula: {
            accomplishment: 'Architected dynamic dashboard components',
            measurement: 'boosting page rendering performance by 35%',
            method: 'using React and TypeScript',
          },
          improvements: [
            'Applied Google XYZ formula: Accomplished [X] measured by [Y] by doing [Z]',
            'Quantified rendering improvement by 35%',
          ],
          metricSuggestion: 'Consider tracking latency reduction under high load',
        }),
      });

      const res = await request(app)
        .post('/api/rewrite-bullet')
        .set('Authorization', VALID_TOKEN)
        .send({
          bullet: 'Worked on dashboard using React and made it faster.',
          targetRole: 'Frontend Engineer',
          experienceLevel: 'Fresher',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.rewrittenBullet).toContain('boosting page rendering performance by 35%');
      expect(res.body.data.formula.measurement).toContain('35%');
      expect(res.body.data.improvements).toHaveLength(2);
    });

    it('generates 4-stage learning roadmap with readiness score on /api/skill-gap via Gemini', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_API_KEY_1234567890';
      resetGeminiClient();
      mockFirebaseAuth('user-skillgap');

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          readiness: {
            totalIdentifiedSkills: 8,
            matchedSkillsCount: 5,
            partialSkillsCount: 2,
            missingSkillsCount: 1,
            readinessScore: 75,
            readinessLevel: 'Intermediate',
            calculationFormula: 'Math.round(((5*1 + 2*0.5)/8)*100)',
            summaryText: 'Strong Python background with some ML gaps.',
            highPriorityGaps: ['PyTorch'],
          },
          matchedSkills: [
            {
              skill: 'Python',
              status: 'Matched',
              importance: 'High',
              category: 'Languages',
              whyItMatters: 'Core language for Data Science',
              resumeEvidence: 'Experienced in Python, Pandas, SQL',
              suggestedAction: 'Keep sharp with advanced algorithmic problem solving',
            },
          ],
          partiallyMatchedSkills: [
            {
              skill: 'Machine Learning',
              status: 'Partially Matched',
              importance: 'High',
              category: 'Core',
              whyItMatters: 'Fundamental for the role',
              suggestedAction: 'Practice end-to-end model training',
            },
          ],
          missingSkills: [
            {
              skill: 'PyTorch',
              status: 'Missing',
              importance: 'High',
              category: 'Frameworks',
              whyItMatters: 'Standard deep learning framework',
              suggestedAction: 'Complete official 60-minute PyTorch blitz',
            },
          ],
          roadmapStages: [
            {
              stageNumber: 1,
              title: 'Foundations & Core Gaps',
              description: 'Bridge critical foundational knowledge.',
              estimatedDuration: '2 weeks',
              items: [
                {
                  id: 'stage-1-item-1',
                  skill: 'PyTorch',
                  priority: 'High',
                  estimatedDuration: '10 hours',
                  keyObjectives: ['Understand tensors', 'Build basic neural network'],
                  practicalExercises: ['Classify MNIST dataset'],
                  projectTask: 'Train a basic image classifier',
                  completionCriteria: 'Achieve >95% accuracy on test split',
                  resources: [
                    {
                      title: 'PyTorch Official Blitz',
                      type: 'Documentation',
                      url: 'https://pytorch.org/tutorials/',
                      description: 'Official introduction to PyTorch',
                    },
                  ],
                },
              ],
            },
            { stageNumber: 2, title: 'Applied Skills', description: 'Deepen skills', estimatedDuration: '3 weeks', items: [] },
            { stageNumber: 3, title: 'Practical Projects', description: 'Build portfolio', estimatedDuration: '3 weeks', items: [] },
            { stageNumber: 4, title: 'Interview Preparation', description: 'Practice technical interviews', estimatedDuration: '2 weeks', items: [] },
          ],
        }),
      });

      const res = await request(app)
        .post('/api/skill-gap')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeId: 'res-skill-1',
          resumeText: 'Experienced in Python, Pandas, SQL, and data visualization with Matplotlib.',
          targetRole: 'Data Scientist',
          jobDescription: 'Requirements: Python, SQL, Machine Learning, Scikit-Learn, PyTorch.',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.readiness).toBeDefined();
      expect(res.body.data.readiness.readinessScore).toBe(75);
      expect(res.body.data.roadmapStages).toHaveLength(4);
    });

    it('falls back seamlessly to deterministic engine when Gemini call fails or produces empty output', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_API_KEY_1234567890';
      resetGeminiClient();
      mockFirebaseAuth('user-skillgap-fallback');

      mockGenerateContent.mockRejectedValueOnce(new Error('503 Service Unavailable'));

      const res = await request(app)
        .post('/api/skill-gap')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeId: 'res-skill-2',
          resumeText: 'Experienced in Python, Pandas, SQL, and data visualization with Matplotlib.',
          targetRole: 'Data Scientist',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.readiness).toBeDefined();
      expect(res.body.data.readiness.readinessScore).toBeGreaterThanOrEqual(0);
      expect(res.body.data.roadmapStages).toHaveLength(4);
    });
  });

  // -------------------------------------------------------------------------
  // Test 12: Authentication and ownership checks
  // -------------------------------------------------------------------------
  describe('12. Authentication and Fail-Closed Ownership Verification', () => {
    it('returns 401 AUTH_REQUIRED when Authorization header is absent', async () => {
      const res = await request(app).post('/api/analyze-resume').send({
        resumeText: 'Some text here for test',
        targetRole: 'Software Engineer',
      });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('returns 401 INVALID_SESSION when Bearer token is malformed', async () => {
      const res = await request(app)
        .post('/api/analyze-resume')
        .set('Authorization', 'Bearer malformed-token-string')
        .send({
          resumeText: 'Some text here for test',
          targetRole: 'Software Engineer',
        });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_SESSION');
    });

    it('returns 404/403 when user attempts to access resume owned by another user', async () => {
      // Mock authenticated as 'attacker-uid', but resume owned by 'victim-uid'
      mockFirebaseAuth('attacker-uid', 'victim-uid');

      const res = await request(app)
        .post('/api/job-match')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeId: 'victim-resume-id',
          jobDescription: 'Target job description',
        });

      expect([403, 404]).toContain(res.status);
      expect(res.body.success).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Test 13: Correct persistence & Export Caching
  // -------------------------------------------------------------------------
  describe('13. Export Caching & Standardized Response Structure', () => {
    it('caches completed analysis result to support subsequent export endpoints', async () => {
      process.env.GEMINI_API_KEY = 'TEST_VALID_API_KEY_1234567890';
      resetGeminiClient();
      mockFirebaseAuth('user-export');

      mockGenerateContent.mockResolvedValueOnce({
        text: JSON.stringify({
          overallScore: 89,
          atsScore: 87,
          jobReadiness: { level: 'Strong', summary: 'Ready' },
          strengths: [{ title: 'Strength 1', description: 'Desc 1', impact: 'High' }],
          weaknesses: [{ title: 'Weakness 1', description: 'Desc 1', severity: 'Low' }],
          recommendations: [{ title: 'Rec 1', description: 'Desc 1', category: 'ATS', impact: 'High' }],
          matchedSkills: ['Python'],
        }),
      });

      const res = await request(app)
        .post('/api/analyze-resume')
        .set('Authorization', VALID_TOKEN)
        .send({
          resumeText: 'Sample resume text with Python and data analysis.',
          targetRole: 'Data Analyst',
          experienceLevel: 'Fresher',
        });

      expect(res.status).toBe(200);
      const reqId = res.body.meta?.requestId;
      expect(reqId).toBeTruthy();

      // Verify the analysis was cached under the requestId
      expect(recentAnalysesCache.has(reqId)).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Test 14: Regression Checks & Anti-Injection Sanitization
  // -------------------------------------------------------------------------
  describe('14. Security Headers, Concurrency & Anti-Injection Regression Checks', () => {
    it('returns strict security headers on all responses', async () => {
      const res = await request(app).get('/api/health');

      expect(res.status).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    });

    it('normalizeInputText strips non-printable control characters preventing binary injection', () => {
      const dirty = 'Resume\x00Header\x1B\x07Text\nNormal content';
      const cleaned = normalizeInputText(dirty);
      expect(cleaned).toBe('ResumeHeaderText\nNormal content');
      expect(cleaned).not.toContain('\x00');
      expect(cleaned).not.toContain('\x1B');
    });

    it('concurrency lock blocks rapid duplicate submissions with same key', () => {
      const lockKey = 'user-1:double-click-prevent';
      expect(acquireOperationLock(lockKey, 'analysis')).toBe(true);
      expect(acquireOperationLock(lockKey, 'analysis')).toBe(false);

      releaseOperationLock(lockKey);
      expect(acquireOperationLock(lockKey, 'analysis')).toBe(true);
    });
  });
});
