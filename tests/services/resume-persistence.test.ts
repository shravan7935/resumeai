// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  validateResumeFile,
  isAuthorizedStoragePath,
  uploadResume,
  replaceResume,
  deleteResume,
  retrieveResumeFile,
  resolveResumeText,
  clearResumesCache,
  clearResumeTextCache,
  computeResumeUploadTimeoutMs,
  MAX_RESUME_FILE_SIZE,
} from '../../src/services/resumeService';
import * as firestoreModule from 'firebase/firestore';
import * as storageModule from 'firebase/storage';
import * as parserModule from '../../src/services/resumeParser';
import { auth } from '../../src/lib/firebase/auth';
import { getLocalResumes } from '../../src/lib/storage/localStore';
import { Resume } from '../../src/types';

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: { currentUser: null },
}));

vi.mock('../../src/lib/firebase/firestore', () => ({
  db: {},
}));

vi.mock('../../src/lib/firebase/storage', () => ({
  storage: {},
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(() => ({ id: 'mock-resume-id-123' })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TIMESTAMP'),
}));

vi.mock('firebase/storage', () => ({
  ref: vi.fn((_storage, path) => ({ fullPath: path })),
  getBlob: vi.fn(),
  deleteObject: vi.fn(),
}));

describe('Resume Persistence & Private Backend Storage Service', () => {
  const mockGetIdToken = vi.fn().mockResolvedValue('valid.firebase.idtoken');

  beforeEach(() => {
    vi.clearAllMocks();
    clearResumesCache();
    clearResumeTextCache();
    (auth as any).currentUser = {
      uid: 'test-user-123',
      email: 'test@example.com',
      getIdToken: mockGetIdToken,
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('validateResumeFile', () => {
    it('accepts valid PDF and DOCX files and rejects empty/oversized/unsupported files', () => {
      const file = new File(['dummy content'], 'resume.pdf', { type: 'application/pdf' });
      expect(validateResumeFile(file).valid).toBe(true);

      const docx = new File(['dummy content'], 'my_cv.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      expect(validateResumeFile(docx).valid).toBe(true);

      const empty = new File([], 'empty.pdf', { type: 'application/pdf' });
      expect(validateResumeFile(empty).valid).toBe(false);

      const txtFile = new File(['text'], 'notes.txt', { type: 'text/plain' });
      expect(validateResumeFile(txtFile).valid).toBe(false);

      const oversized = new File(['x'], 'huge_resume.pdf', { type: 'application/pdf' });
      Object.defineProperty(oversized, 'size', { value: MAX_RESUME_FILE_SIZE + 1 });
      expect(validateResumeFile(oversized).valid).toBe(false);
    });
  });

  describe('isAuthorizedStoragePath', () => {
    it('allows strict user paths and rejects cross-user or path traversal paths', () => {
      expect(
        isAuthorizedStoragePath('user-abc', 'users/user-abc/resumes/res-1/resume.pdf')
      ).toBe(true);
      expect(
        isAuthorizedStoragePath('user-abc', 'users/user-xyz/resumes/res-1/resume.pdf')
      ).toBe(false);
      expect(
        isAuthorizedStoragePath('user-abc', 'users/user-abc/resumes/../secret.pdf')
      ).toBe(false);
      expect(isAuthorizedStoragePath('', 'users//resumes/res-1.pdf')).toBe(false);
    });
  });

  describe('uploadResume via Authenticated Backend API', () => {
    it('rejects unauthenticated uploads', async () => {
      (auth as any).currentUser = null;
      const file = new File(['%PDF-1.4 content'], 'test.pdf', { type: 'application/pdf' });

      await expect(
        uploadResume(file, { targetRole: 'Dev', experienceLevel: 'Fresher' })
      ).rejects.toThrow('Authentication required');
    });

    it('computes adaptive upload timeouts scaled by file size up to 45s', () => {
      expect(computeResumeUploadTimeoutMs(100 * 1024)).toBe(28000);
      expect(computeResumeUploadTimeoutMs(2 * 1024 * 1024)).toBe(31000);
      expect(computeResumeUploadTimeoutMs(5 * 1024 * 1024)).toBe(40000);
      expect(computeResumeUploadTimeoutMs(10 * 1024 * 1024)).toBe(45000);
    });

    it('handles caller-triggered cancellation cleanly without misreporting timeout', async () => {
      const file = new File(['%PDF-1.4 content'], 'cancel_test.pdf', { type: 'application/pdf' });
      const callerController = new AbortController();
      callerController.abort();

      await expect(
        uploadResume(file, {
          targetRole: 'Dev',
          experienceLevel: 'Fresher',
          signal: callerController.signal,
        })
      ).rejects.toThrow('Resume upload was cancelled.');
    });

    it('surfaces backend storage failures without silent data loss', async () => {
      const file = new File(['%PDF-1.4 content'], 'test_resume.pdf', { type: 'application/pdf' });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 503,
          json: async () => ({ error: { message: 'Failed to save resume metadata to Firestore.' } }),
        })
      );

      await expect(
        uploadResume(file, { targetRole: 'Dev', experienceLevel: 'Fresher' })
      ).rejects.toThrow('Failed to save resume metadata to Firestore.');
    });

    it('uploads to /api/resumes with Bearer token and never stores a public downloadUrl', async () => {
      const file = new File(['%PDF-1.4 content'], 'valid_resume.pdf', { type: 'application/pdf' });
      const returnedResume: Resume = {
        id: 'res-backend-1',
        userId: 'test-user-123',
        fileName: 'valid_resume.pdf',
        fileType: 'application/pdf',
        fileSize: file.size,
        storageProvider: 'backend_fs',
        storageKey: 'users/test-user-123/resumes/res-backend-1.pdf',
        storagePath: 'users/test-user-123/resumes/res-backend-1/valid_resume.pdf',
        downloadUrl: '',
        contentHash: 'abc123',
        targetRole: 'Full Stack Engineer',
        experienceLevel: 'Mid',
        jobDescription: 'React and Node.js',
        createdAt: '2026-12-05T00:00:00.000Z',
        updatedAt: '2026-12-05T00:00:00.000Z',
      };

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => ({ success: true, resume: returnedResume }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const resume = await uploadResume(file, {
        targetRole: 'Full Stack Engineer',
        experienceLevel: 'Mid',
        jobDescription: 'React and Node.js',
      });

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/resumes',
        expect.objectContaining({
          method: 'POST',
          headers: { Authorization: 'Bearer valid.firebase.idtoken' },
        })
      );
      expect(resume.id).toBe('res-backend-1');
      expect(resume.storageProvider).toBe('backend_fs');
      expect(resume.downloadUrl).toBe('');
      expect(getLocalResumes('test-user-123').some((r) => r.id === 'res-backend-1')).toBe(true);
    });
  });

  describe('retrieveResumeFile & resolveResumeText (Backend + Legacy Backward Compatibility)', () => {
    it('retrieves backend-stored files via authenticated /api/resumes/:id/download', async () => {
      const backendResume: Resume = {
        id: 'res-backend-dl',
        userId: 'test-user-123',
        fileName: 'Private_CV.pdf',
        fileType: 'application/pdf',
        fileSize: 100,
        storageProvider: 'backend_fs',
        storageKey: 'users/test-user-123/resumes/res-backend-dl.pdf',
        storagePath: 'users/test-user-123/resumes/res-backend-dl/Private_CV.pdf',
        downloadUrl: '',
        targetRole: 'Engineer',
        experienceLevel: 'Mid',
      };

      const fetchMock = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        blob: async () => new Blob(['%PDF-1.5 data'], { type: 'application/pdf' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const file = await retrieveResumeFile(backendResume);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/resumes/res-backend-dl/download',
        expect.objectContaining({
          method: 'GET',
          headers: { Authorization: 'Bearer valid.firebase.idtoken' },
        })
      );
      expect(file.name).toBe('Private_CV.pdf');
      expect(storageModule.getBlob).not.toHaveBeenCalled();
    });

    it('falls back to /api/resumes/:id/text when client parsing fails on a backend resume', async () => {
      const backendResume: Resume = {
        id: 'res-backend-txt',
        userId: 'test-user-123',
        fileName: 'Backend_CV.pdf',
        fileType: 'application/pdf',
        fileSize: 100,
        storageProvider: 'backend_fs',
        storageKey: 'users/test-user-123/resumes/res-backend-txt.pdf',
        storagePath: 'users/test-user-123/resumes/res-backend-txt/Backend_CV.pdf',
        downloadUrl: '',
        targetRole: 'Engineer',
        experienceLevel: 'Mid',
      };

      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            text: 'Experienced TypeScript and React Software Engineer building scalable APIs.',
          }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const text = await resolveResumeText(backendResume);
      expect(text).toContain('Experienced TypeScript and React Software Engineer');
      expect(fetchMock).toHaveBeenNthCalledWith(
        2,
        '/api/resumes/res-backend-txt/text',
        expect.objectContaining({
          method: 'GET',
          headers: { Authorization: 'Bearer valid.firebase.idtoken' },
        })
      );
    });

    it('preserves legacy Firebase Storage retrieval when storageProvider is unset', async () => {
      const legacyResume: Resume = {
        id: 'res-legacy-1',
        userId: 'test-user-123',
        fileName: 'Legacy_CV.pdf',
        fileType: 'application/pdf',
        fileSize: 100,
        storagePath: 'users/test-user-123/resumes/res-legacy-1/Legacy_CV.pdf',
        downloadUrl: '',
        targetRole: 'Engineer',
        experienceLevel: 'Senior',
      };

      vi.mocked(storageModule.getBlob).mockResolvedValueOnce(
        new Blob(['%PDF-1.4 legacy'], { type: 'application/pdf' })
      );
      vi.spyOn(parserModule, 'extractResumeText').mockResolvedValueOnce({
        success: true,
        text: 'Legacy Firebase Storage resume text extracted cleanly.',
        characterCount: 54,
      });

      const text = await resolveResumeText(legacyResume);
      expect(storageModule.ref).toHaveBeenCalledWith(expect.anything(), legacyResume.storagePath);
      expect(text).toContain('Legacy Firebase Storage resume text');
    });
  });

  describe('replaceResume & deleteResume', () => {
    it('replaces an existing resume via PUT /api/resumes/:id without creating duplicate IDs', async () => {
      const existingResume = {
        id: 'res-existing-1',
        userId: 'test-user-123',
        fileName: 'old.pdf',
        storageProvider: 'backend_fs',
        storageKey: 'users/test-user-123/resumes/res-existing-1.pdf',
        storagePath: 'users/test-user-123/resumes/res-existing-1/old.pdf',
        downloadUrl: '',
        targetRole: 'Frontend Developer',
        experienceLevel: 'Entry',
      };

      vi.mocked(firestoreModule.getDoc).mockResolvedValue({
        exists: () => true,
        data: () => existingResume,
      } as any);

      const newFile = new File(['%PDF-1.5 new'], 'updated.pdf', { type: 'application/pdf' });
      const fetchMock = vi.fn().mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          resume: {
            ...existingResume,
            fileName: 'updated.pdf',
            targetRole: 'Senior Frontend Developer',
            downloadUrl: '',
          },
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const updated = await replaceResume('res-existing-1', newFile, {
        targetRole: 'Senior Frontend Developer',
      });

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/resumes/res-existing-1',
        expect.objectContaining({
          method: 'PUT',
          headers: { Authorization: 'Bearer valid.firebase.idtoken' },
        })
      );
      expect(updated.id).toBe('res-existing-1');
      expect(updated.fileName).toBe('updated.pdf');
      expect(updated.downloadUrl).toBe('');
    });

    it('deletes backend resumes via DELETE /api/resumes/:id and fails loudly on server errors', async () => {
      const existingResume = {
        id: 'res-del-1',
        userId: 'test-user-123',
        fileName: 'del.pdf',
        storageProvider: 'backend_fs',
        storageKey: 'users/test-user-123/resumes/res-del-1.pdf',
        storagePath: 'users/test-user-123/resumes/res-del-1/del.pdf',
        downloadUrl: '',
        targetRole: 'Engineer',
        experienceLevel: 'Mid',
      };

      vi.mocked(firestoreModule.getDoc).mockResolvedValue({
        exists: () => true,
        data: () => existingResume,
      } as any);

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValueOnce({
          ok: false,
          status: 500,
          json: async () => ({ error: { message: 'Unable to delete resume from disk.' } }),
        })
      );

      await expect(deleteResume('res-del-1')).rejects.toThrow(
        'Unable to delete resume from disk.'
      );
    });
  });
});
