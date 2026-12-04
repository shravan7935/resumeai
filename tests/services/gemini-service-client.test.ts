import { describe, it, expect, vi, beforeEach } from 'vitest';
import { analyzeResume, AnalysisError } from '../../src/services/geminiService';
import { AnalysisInput } from '../../src/types';

// Mock Firebase Auth
vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'user-client-test',
      getIdToken: vi.fn().mockResolvedValue('mock-client-id-token-xyz'),
    },
  },
}));

describe('Frontend analyzeResume Service Client', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('sends Content-Type: application/json and stringified body when extractedText is present, even with resumeFile attached', async () => {
    let capturedUrl = '';
    let capturedOptions: RequestInit | undefined;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string, options: RequestInit) => {
        capturedUrl = url;
        capturedOptions = options;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              overallScore: 88,
              atsScore: 85,
              summary: 'Great resume',
              strengths: [],
              weaknesses: [],
              recommendations: [],
            },
          }),
        });
      })
    );

    const dummyFile = new File(['%PDF-1.4 dummy'], 'Sudhir_Resume.pdf', {
      type: 'application/pdf',
    });

    const input: AnalysisInput = {
      resumeId: 'res-123',
      resumeFile: dummyFile,
      resumeFileName: 'Sudhir_Resume.pdf',
      resumeFileType: 'application/pdf',
      resumeFileSize: '150 KB',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      jobDescription: 'Looking for a Full Stack engineer',
      extractedText:
        'Sudhir Chaudhary is a Full Stack Developer with expertise in React, Node, and TypeScript.',
    };

    const result = await analyzeResume(input);

    expect(result.overallScore).toBe(88);
    expect(capturedUrl).toBe('/api/analyze-resume');
    expect(capturedOptions?.method).toBe('POST');

    // Headers must explicitly have application/json
    const headers = capturedOptions?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['Authorization']).toBe('Bearer mock-client-id-token-xyz');

    // Body must be valid serialized JSON, NOT FormData
    expect(typeof capturedOptions?.body).toBe('string');
    const parsedBody = JSON.parse(capturedOptions?.body as string);
    expect(parsedBody.resumeText).toContain('Sudhir Chaudhary');
    expect(parsedBody.targetRole).toBe('Full Stack Developer');
    expect(parsedBody.resumeFileName).toBe('Sudhir_Resume.pdf');
  });

  it('sends FormData without Content-Type header when only raw resumeFile is present without extractedText', async () => {
    let capturedOptions: RequestInit | undefined;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, options: RequestInit) => {
        capturedOptions = options;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              overallScore: 78,
              atsScore: 75,
              summary: 'Parsed from raw file',
              strengths: [],
              weaknesses: [],
              recommendations: [],
            },
          }),
        });
      })
    );

    const dummyFile = new File(['%PDF-1.4 raw binary'], 'Raw_Resume.pdf', {
      type: 'application/pdf',
    });

    const input: AnalysisInput = {
      resumeFile: dummyFile,
      resumeFileName: 'Raw_Resume.pdf',
      resumeFileType: 'application/pdf',
      resumeFileSize: '200 KB',
      targetRole: 'Software Engineer',
      experienceLevel: 'Fresher',
      extractedText: '', // No client-side extracted text
    };

    const result = await analyzeResume(input);

    expect(result.overallScore).toBe(78);
    // Body must be an instance of FormData
    expect(capturedOptions?.body).toBeInstanceOf(FormData);

    // Headers must NOT manually specify Content-Type (browser supplies multipart boundary)
    const headers = capturedOptions?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBeUndefined();
    expect(headers['Authorization']).toBe('Bearer mock-client-id-token-xyz');
  });

  it('throws AnalysisError 400 when neither extractedText nor resumeFile is provided', async () => {
    const input: AnalysisInput = {
      resumeFileName: 'Empty.pdf',
      resumeFileType: 'application/pdf',
      resumeFileSize: '0 KB',
      targetRole: 'Backend Developer',
      experienceLevel: 'Fresher',
      extractedText: '',
    };

    await expect(analyzeResume(input)).rejects.toThrow(AnalysisError);
    await expect(analyzeResume(input)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('throws AnalysisError with server error message when backend returns 415 or 500', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 415,
        json: async () => ({
          success: false,
          error: {
            code: 'UNSUPPORTED_MEDIA_TYPE',
            message: 'Content-Type must be application/json.',
          },
        }),
      })
    );

    const input: AnalysisInput = {
      resumeFileName: 'Test.pdf',
      resumeFileType: 'application/pdf',
      resumeFileSize: '100 KB',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      extractedText: 'Valid resume text that satisfies minimum length requirements.',
    };

    await expect(analyzeResume(input)).rejects.toThrow('Content-Type must be application/json.');
  });

  it('sends analysis request cleanly when jobDescription is omitted', async () => {
    let capturedBody = '';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, options: RequestInit) => {
        capturedBody = options.body as string;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              overallScore: 86,
              atsScore: 84,
              summary: 'Mode B analysis without job description',
              strengths: [],
              weaknesses: [],
              recommendations: [],
            },
          }),
        });
      })
    );

    const input: AnalysisInput = {
      resumeFileName: 'Resume.pdf',
      resumeFileType: 'application/pdf',
      resumeFileSize: '1024 KB',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      extractedText: 'Extracted text of sufficient length to trigger JSON analysis directly.',
      // jobDescription omitted
    };

    const res = await analyzeResume(input);
    expect(res.overallScore).toBe(86);
    const parsed = JSON.parse(capturedBody);
    expect(parsed.jobDescription).toBe('');
    expect(parsed.targetRole).toBe('Full Stack Developer');
  });

  it('strips local-prefixed resumeId so it does not trigger a 404 cloud lookup on the backend', async () => {
    let capturedBody = '';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, options: RequestInit) => {
        capturedBody = options.body as string;
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              overallScore: 90,
              atsScore: 88,
              summary: 'Analysis without spurious cloud ID lookup',
              strengths: [],
              weaknesses: [],
              recommendations: [],
            },
          }),
        });
      })
    );

    const input: AnalysisInput = {
      resumeFileName: 'Sudhir_Resume.pdf',
      resumeFileType: 'application/pdf',
      resumeFileSize: '2048 KB',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Fresher',
      resumeId: `local-${Date.now()}`,
      extractedText: 'Extracted text of sufficient length to trigger JSON analysis directly.',
    };

    await analyzeResume(input);
    const parsed = JSON.parse(capturedBody);
    expect(parsed.resumeId).toBeUndefined();
  });
});
