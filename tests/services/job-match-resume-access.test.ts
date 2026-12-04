// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  retrieveResumeFile,
  resolveResumeText,
  clearResumeTextCache,
  ResumeAccessError,
} from '../../src/services/resumeService';
import { matchJobWithGemini, JobMatchError } from '../../src/services/jobMatchService';
import * as storageModule from 'firebase/storage';
import * as parserModule from '../../src/services/resumeParser';
import * as localStoreModule from '../../src/lib/storage/localStore';
import { Resume } from '../../src/types';

// Mock auth module
vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'user-match-test-123',
      getIdToken: vi.fn().mockResolvedValue('valid.test.idtoken'),
    },
  },
}));

// Mock firebase/storage
vi.mock('firebase/storage', async () => {
  const actual = await vi.importActual<any>('firebase/storage');
  return {
    ...actual,
    ref: vi.fn().mockImplementation((_storage, path) => ({ fullPath: path })),
    getBlob: vi.fn(),
    getDownloadURL: vi.fn(),
    uploadBytes: vi.fn(),
    deleteObject: vi.fn(),
  };
});

describe('Job Match Engine - Resume Retrieval & Access Verification', () => {
  const mockUserId = 'user-match-test-123';

  const cloudPdfResume: Resume = {
    id: 'res-cloud-pdf-1',
    userId: mockUserId,
    fileName: 'Sudhir_Resume.pdf',
    fileType: 'application/pdf',
    fileSize: 102400,
    storagePath: `users/${mockUserId}/resumes/res-cloud-pdf-1/Sudhir_Resume.pdf`,
    downloadUrl: 'https://firebasestorage.googleapis.com/v0/b/bucket/o/pdf-url?token=123',
    targetRole: 'Full Stack Developer',
    experienceLevel: 'Mid-Senior',
    createdAt: '2026-10-15T10:00:00.000Z',
    updatedAt: '2026-10-15T10:00:00.000Z',
  };

  const cloudDocxResume: Resume = {
    id: 'res-cloud-docx-2',
    userId: mockUserId,
    fileName: 'Sudhir_Resume.docx',
    fileType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    fileSize: 85000,
    storagePath: `users/${mockUserId}/resumes/res-cloud-docx-2/Sudhir_Resume.docx`,
    downloadUrl: '',
    targetRole: 'Full Stack Developer',
    experienceLevel: 'Mid-Senior',
    createdAt: '2026-10-15T10:30:00.000Z',
    updatedAt: '2026-10-15T10:30:00.000Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    clearResumeTextCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearResumeTextCache();
  });

  // ---------------------------------------------------------------------------
  // 1. Successfully retrieving an uploaded resume & Storage path resolution
  // ---------------------------------------------------------------------------
  it('1. successfully retrieves an uploaded cloud resume using Firebase Storage SDK getBlob', async () => {
    const fakePdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 53]); // %PDF-1.5
    const fakeBlob = new Blob([fakePdfBytes], { type: 'application/pdf' });
    vi.mocked(storageModule.getBlob).mockResolvedValueOnce(fakeBlob);

    const file = await retrieveResumeFile(cloudPdfResume);

    expect(storageModule.ref).toHaveBeenCalledWith(
      expect.anything(),
      `users/${mockUserId}/resumes/res-cloud-pdf-1/Sudhir_Resume.pdf`
    );
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('Sudhir_Resume.pdf');
    expect(file.type).toBe('application/pdf');
  });

  // ---------------------------------------------------------------------------
  // 2. Correctly resolving selected resume ID and Storage path
  // ---------------------------------------------------------------------------
  it('2. correctly resolves the selected resume ID and scoped Storage path', async () => {
    const fakeBlob = new Blob(['test content'], { type: 'application/pdf' });
    vi.mocked(storageModule.getBlob).mockResolvedValueOnce(fakeBlob);

    await retrieveResumeFile(cloudPdfResume);

    expect(storageModule.ref).toHaveBeenCalledWith(
      expect.anything(),
      cloudPdfResume.storagePath
    );
  });

  // ---------------------------------------------------------------------------
  // 3. Retrieving a PDF resume and extracting real text
  // ---------------------------------------------------------------------------
  it('3. retrieves a PDF resume and extracts valid readable text', async () => {
    const fakeBlob = new Blob(['PDF binary data'], { type: 'application/pdf' });
    vi.mocked(storageModule.getBlob).mockResolvedValueOnce(fakeBlob);

    vi.spyOn(parserModule, 'extractResumeText').mockResolvedValueOnce({
      success: true,
      text: 'Sudhir Chaudhary. Full Stack Developer with 4 years experience in React, Node, and TypeScript.',
      characterCount: 95,
    });

    const text = await resolveResumeText(cloudPdfResume);

    expect(text).toContain('Sudhir Chaudhary. Full Stack Developer');
    expect(parserModule.extractResumeText).toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // 4. Retrieving a DOCX resume
  // ---------------------------------------------------------------------------
  it('4. retrieves a DOCX resume and extracts valid readable text', async () => {
    const fakeDocxBlob = new Blob(['DOCX binary data'], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    vi.mocked(storageModule.getBlob).mockResolvedValueOnce(fakeDocxBlob);

    vi.spyOn(parserModule, 'extractResumeText').mockResolvedValueOnce({
      success: true,
      text: 'Sudhir Chaudhary. Senior Engineer experienced in microservices, distributed systems, and Docker.',
      characterCount: 99,
    });

    const text = await resolveResumeText(cloudDocxResume);

    expect(text).toContain('Senior Engineer experienced in microservices');
    expect(storageModule.ref).toHaveBeenCalledWith(expect.anything(), cloudDocxResume.storagePath);
  });

  // ---------------------------------------------------------------------------
  // 5. Handling a missing Storage object
  // ---------------------------------------------------------------------------
  it('5. handles missing Storage object (storage/object-not-found) with actionable error', async () => {
    const missingResume: Resume = {
      ...cloudPdfResume,
      downloadUrl: '', // no fallback url
    };

    const notFoundErr = new Error('Object does not exist');
    (notFoundErr as any).code = 'storage/object-not-found';
    vi.mocked(storageModule.getBlob).mockRejectedValueOnce(notFoundErr);

    await expect(retrieveResumeFile(missingResume)).rejects.toThrow(
      'This resume file could not be found in cloud storage. Please upload it again.'
    );
  });

  // ---------------------------------------------------------------------------
  // 6. Handling permission-denied errors
  // ---------------------------------------------------------------------------
  it('6. handles storage permission-denied errors (storage/unauthorized)', async () => {
    const unauthErr = new Error('User does not have permission');
    (unauthErr as any).code = 'storage/unauthorized';
    vi.mocked(storageModule.getBlob).mockRejectedValueOnce(unauthErr);

    await expect(retrieveResumeFile(cloudPdfResume)).rejects.toThrow(
      'You do not have permission to access this resume.'
    );
  });

  // ---------------------------------------------------------------------------
  // 7. Handling expired or invalid download URLs
  // ---------------------------------------------------------------------------
  it('7. handles expired or invalid download URLs gracefully', async () => {
    const resumeWithOnlyUrl: Resume = {
      id: 'res-url-only',
      userId: mockUserId,
      fileName: 'Expired_Resume.pdf',
      fileType: 'application/pdf',
      fileSize: 50000,
      storagePath: '',
      downloadUrl: 'https://firebasestorage.googleapis.com/expired-link',
      targetRole: 'Developer',
      experienceLevel: 'Fresher',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 404,
      })
    );

    await expect(retrieveResumeFile(resumeWithOnlyUrl)).rejects.toThrow(
      'This resume file could not be found. Please upload it again.'
    );
  });

  // ---------------------------------------------------------------------------
  // 8. Handling local-only resumes with and without cached analysis text
  // ---------------------------------------------------------------------------
  describe('8. Local-only resumes', () => {
    it('resolves genuine extracted text from prior analysis for local-only resume', async () => {
      const localResume: Resume = {
        id: 'local-1792033562206',
        userId: mockUserId,
        fileName: 'Sudhir_Resume.pdf',
        fileType: 'application/pdf',
        fileSize: 45000,
        storagePath: '',
        downloadUrl: '',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
      };

      vi.spyOn(localStoreModule, 'getLocalAnalyses').mockReturnValueOnce([
        {
          id: 'analysis-local-1',
          userId: mockUserId,
          resumeId: 'local-1792033562206',
          resumeFileName: 'Sudhir_Resume.pdf',
          extractedText: 'Full resume text for Sudhir Chaudhary with React, Node.js, and TypeScript skills.',
          overallScore: 88,
          atsScore: 90,
          summary: 'Solid profile',
          strengths: [],
          weaknesses: [],
          missingSkills: [],
          missingKeywords: [],
          recommendations: [],
          jobReadiness: { level: 'Strong', summary: 'Ready' },
          status: 'completed',
          targetRole: 'Full Stack Developer',
          experienceLevel: 'Fresher',
        },
      ]);

      const text = await resolveResumeText(localResume);
      expect(text).toBe(
        'Full resume text for Sudhir Chaudhary with React, Node.js, and TypeScript skills.'
      );
    });

    it('rejects local-only resume without file content or prior analysis text with actionable guidance', async () => {
      const emptyLocalResume: Resume = {
        id: 'local-empty-1',
        userId: mockUserId,
        fileName: 'Orphan_Resume.pdf',
        fileType: 'application/pdf',
        fileSize: 30000,
        storagePath: '',
        downloadUrl: '',
        targetRole: 'Full Stack Developer',
        experienceLevel: 'Fresher',
      };

      vi.spyOn(localStoreModule, 'getLocalAnalyses').mockReturnValueOnce([]);

      await expect(resolveResumeText(emptyLocalResume)).rejects.toThrow(
        /This resume was saved locally without cloud file content|Unable to access this resume/
      );
    });
  });

  // ---------------------------------------------------------------------------
  // 9. Handling empty or failed text extraction
  // ---------------------------------------------------------------------------
  it('9. handles empty or failed text extraction and reports EXTRACTION_FAILED', async () => {
    const fakeBlob = new Blob(['empty content'], { type: 'application/pdf' });
    vi.mocked(storageModule.getBlob).mockResolvedValueOnce(fakeBlob);

    vi.spyOn(parserModule, 'extractResumeText').mockResolvedValueOnce({
      success: false,
      text: '',
      characterCount: 0,
      error: 'This resume appears to be image-based. Please upload a text-based PDF or DOCX file.',
    });

    await expect(resolveResumeText(cloudPdfResume)).rejects.toThrow(
      'This resume appears to be image-based. Please upload a text-based PDF or DOCX file.'
    );
  });

  // ---------------------------------------------------------------------------
  // 10. Preventing Gemini invocation when retrieval fails
  // ---------------------------------------------------------------------------
  it('10. prevents Gemini invocation when retrieval fails', async () => {
    const brokenResume: Resume = {
      ...cloudPdfResume,
      storagePath: `users/${mockUserId}/resumes/broken/file.pdf`,
      downloadUrl: '',
    };

    const storageErr = new Error('Missing file');
    (storageErr as any).code = 'storage/object-not-found';
    vi.mocked(storageModule.getBlob).mockRejectedValueOnce(storageErr);
    vi.spyOn(localStoreModule, 'getLocalAnalyses').mockReturnValueOnce([]);

    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    let retrievedText = '';
    try {
      retrievedText = await resolveResumeText(brokenResume);
      await matchJobWithGemini({
        resumeId: brokenResume.id,
        resumeFileName: brokenResume.fileName,
        jobDescription: 'Looking for full stack developer',
        resumeText: retrievedText,
      });
    } catch (err) {
      expect(err).toBeInstanceOf(ResumeAccessError);
    }

    // Backend Gemini endpoint must never have been called
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // 11. Successfully completing compatibility analysis after retrieval
  // ---------------------------------------------------------------------------
  it('11. successfully completes compatibility analysis after retrieving resume text', async () => {
    const fakeBlob = new Blob(['valid pdf'], { type: 'application/pdf' });
    vi.mocked(storageModule.getBlob).mockResolvedValueOnce(fakeBlob);

    vi.spyOn(parserModule, 'extractResumeText').mockResolvedValueOnce({
      success: true,
      text: 'Candidate Sudhir Chaudhary with React, Node.js, TypeScript, and MongoDB experience.',
      characterCount: 85,
    });

    const mockMatchResult = {
      resumeId: cloudPdfResume.id,
      resumeFileName: cloudPdfResume.fileName,
      targetRole: 'Full Stack Developer',
      jobDescription: 'Seeking Full Stack Engineer with React and Node.js expertise.',
      matchScore: 89,
      summary: 'Excellent alignment with full stack role requirements.',
      matchingSkills: ['React', 'Node.js', 'TypeScript'],
      missingSkills: ['AWS'],
      keywordMatch: { matchedKeywords: ['React', 'Node.js'], missingKeywords: ['AWS'] },
      experienceMatch: { score: 90, summary: 'Experience aligns well.' },
      responsibilityMatch: { score: 88, summary: 'Direct overlap with job duties.' },
      educationMatch: { score: 95, summary: 'Degree fits technical specifications.' },
      recommendations: ['Highlight AWS cloud certifications.'],
      readinessLevel: 'Strong Fit',
      readinessSummary: 'Ready for senior full stack interview.',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: mockMatchResult }),
      })
    );

    const resolvedText = await resolveResumeText(cloudPdfResume);
    const result = await matchJobWithGemini({
      resumeId: cloudPdfResume.id,
      resumeFileName: cloudPdfResume.fileName,
      targetRole: cloudPdfResume.targetRole,
      jobDescription: 'Seeking Full Stack Engineer with React and Node.js expertise.',
      resumeText: resolvedText,
    });

    expect(result.matchScore).toBe(89);
    expect(result.matchingSkills).toContain('React');
    expect(result.missingSkills).toContain('AWS');
  });

  // ---------------------------------------------------------------------------
  // 12. Correctly handling two resumes with the same filename
  // ---------------------------------------------------------------------------
  it('12. correctly handles two distinct resumes with the exact same filename', async () => {
    const resumeA: Resume = {
      id: 'resume-id-alpha',
      userId: mockUserId,
      fileName: 'Sudhir_Resume.pdf',
      fileType: 'application/pdf',
      fileSize: 45000,
      storagePath: `users/${mockUserId}/resumes/resume-id-alpha/Sudhir_Resume.pdf`,
      downloadUrl: '',
      targetRole: 'Frontend Developer',
      experienceLevel: 'Fresher',
    };

    const resumeB: Resume = {
      id: 'resume-id-beta',
      userId: mockUserId,
      fileName: 'Sudhir_Resume.pdf',
      fileType: 'application/pdf',
      fileSize: 72000,
      storagePath: `users/${mockUserId}/resumes/resume-id-beta/Sudhir_Resume.pdf`,
      downloadUrl: '',
      targetRole: 'Full Stack Developer',
      experienceLevel: 'Senior',
    };

    const blobA = new Blob(['Resume A content'], { type: 'application/pdf' });
    const blobB = new Blob(['Resume B content'], { type: 'application/pdf' });

    vi.mocked(storageModule.getBlob)
      .mockResolvedValueOnce(blobA)
      .mockResolvedValueOnce(blobB);

    const fileA = await retrieveResumeFile(resumeA);
    const fileB = await retrieveResumeFile(resumeB);

    expect(storageModule.ref).toHaveBeenNthCalledWith(1, expect.anything(), resumeA.storagePath);
    expect(storageModule.ref).toHaveBeenNthCalledWith(2, expect.anything(), resumeB.storagePath);

    expect(fileA.name).toBe('Sudhir_Resume.pdf');
    expect(fileB.name).toBe('Sudhir_Resume.pdf');
    expect(fileA).not.toBe(fileB);
  });

  // ---------------------------------------------------------------------------
  // 13. In-memory caching and invalidation
  // ---------------------------------------------------------------------------
  it('13. caches extracted text in memory to avoid repeated downloads in the same session', async () => {
    const fakeBlob = new Blob(['cached test content'], { type: 'application/pdf' });
    vi.mocked(storageModule.getBlob).mockResolvedValue(fakeBlob);

    const parserSpy = vi.spyOn(parserModule, 'extractResumeText').mockResolvedValue({
      success: true,
      text: 'Resume text for caching test. Experienced in React and TypeScript.',
      characterCount: 65,
    });

    const firstResult = await resolveResumeText(cloudPdfResume);
    const secondResult = await resolveResumeText(cloudPdfResume);

    expect(firstResult).toBe(secondResult);
    // parser called only once due to in-memory caching
    expect(parserSpy).toHaveBeenCalledTimes(1);

    // After clearing cache, it re-fetches
    clearResumeTextCache(cloudPdfResume.id);
    await resolveResumeText(cloudPdfResume);
    expect(parserSpy).toHaveBeenCalledTimes(2);
  });
});
