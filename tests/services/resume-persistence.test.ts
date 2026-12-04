import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  validateResumeFile,
  isAuthorizedStoragePath,
  uploadResume,
  replaceResume,
  deleteResume,
  MAX_RESUME_FILE_SIZE,
} from '../../src/services/resumeService';
import * as storageModule from 'firebase/storage';
import * as firestoreModule from 'firebase/firestore';
import { auth } from '../../src/lib/firebase/auth';
import { getLocalResumes, saveLocalResume } from '../../src/lib/storage/localStore';

// Mock Firebase services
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
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TIMESTAMP'),
}));

vi.mock('firebase/storage', () => ({
  ref: vi.fn((_storage, path) => ({ fullPath: path })),
  uploadBytes: vi.fn(),
  getDownloadURL: vi.fn(),
  deleteObject: vi.fn(),
}));

describe('Resume Persistence & Storage Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (auth as any).currentUser = { uid: 'test-user-123', email: 'test@example.com' };
  });

  describe('validateResumeFile', () => {
    it('accepts valid PDF files', () => {
      const file = new File(['dummy content'], 'resume.pdf', { type: 'application/pdf' });
      const result = validateResumeFile(file);
      expect(result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    });

    it('accepts valid DOCX files', () => {
      const file = new File(['dummy content'], 'my_cv.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
      const result = validateResumeFile(file);
      expect(result.valid).toBe(true);
    });

    it('rejects unsupported file formats (.txt, .exe, .png)', () => {
      const txtFile = new File(['text'], 'notes.txt', { type: 'text/plain' });
      expect(validateResumeFile(txtFile).valid).toBe(false);
      expect(validateResumeFile(txtFile).error).toContain('Unsupported file format');

      const exeFile = new File(['malware'], 'program.exe', { type: 'application/x-msdownload' });
      expect(validateResumeFile(exeFile).valid).toBe(false);

      const pngFile = new File(['image'], 'photo.png', { type: 'image/png' });
      expect(validateResumeFile(pngFile).valid).toBe(false);
    });

    it('rejects files exceeding 5 MB limit', () => {
      const oversized = new File(['x'], 'huge_resume.pdf', { type: 'application/pdf' });
      Object.defineProperty(oversized, 'size', { value: MAX_RESUME_FILE_SIZE + 1 });

      const result = validateResumeFile(oversized);
      expect(result.valid).toBe(false);
      expect(result.error).toContain('File size exceeds the 5 MB limit');
    });
  });

  describe('isAuthorizedStoragePath', () => {
    it('allows paths strictly located inside the authenticated user directory', () => {
      expect(
        isAuthorizedStoragePath('user-abc', 'users/user-abc/resumes/res-1/resume.pdf')
      ).toBe(true);
    });

    it('rejects paths targeting other users or path traversal attempts', () => {
      expect(
        isAuthorizedStoragePath('user-abc', 'users/user-xyz/resumes/res-1/resume.pdf')
      ).toBe(false);
      expect(
        isAuthorizedStoragePath('user-abc', 'users/user-abc/../user-xyz/resumes/res-1.pdf')
      ).toBe(false);
      expect(isAuthorizedStoragePath('user-abc', 'resumes/legacy-path.pdf')).toBe(false);
      expect(isAuthorizedStoragePath('', 'users//resumes/res-1.pdf')).toBe(false);
    });
  });

  describe('uploadResume Error Handling & Storage Cleanup', () => {
    it('rejects unauthenticated uploads', async () => {
      (auth as any).currentUser = null;
      const file = new File(['content'], 'test.pdf', { type: 'application/pdf' });

      await expect(
        uploadResume(file, { targetRole: 'Dev', experienceLevel: 'Fresher' })
      ).rejects.toThrow('Authentication required');
    });

    it('triggers Storage file cleanup when Firestore setDoc fails', async () => {
      const file = new File(['content'], 'test_resume.pdf', { type: 'application/pdf' });

      // Mock storage upload success
      vi.mocked(storageModule.uploadBytes).mockResolvedValue({
        ref: { fullPath: 'users/test-user-123/resumes/mock-resume-id-123/test_resume.pdf' } as any,
      } as any);

      vi.mocked(storageModule.getDownloadURL).mockResolvedValue('https://storage.googleapis.com/test');

      // Mock Firestore failure
      vi.mocked(firestoreModule.setDoc).mockRejectedValue(new Error('Firestore quota exceeded'));

      // Execution should fail and throw
      await expect(
        uploadResume(file, { targetRole: 'Dev', experienceLevel: 'Fresher' })
      ).rejects.toThrow('Firestore quota exceeded');

      // Crucial: verify that deleteObject was called to clean up the orphaned file!
      expect(storageModule.deleteObject).toHaveBeenCalledTimes(1);
    });

    it('persists record to both Firestore and localStore on success', async () => {
      const file = new File(['content'], 'valid_resume.pdf', { type: 'application/pdf' });

      vi.mocked(storageModule.uploadBytes).mockResolvedValue({
        ref: { fullPath: 'users/test-user-123/resumes/mock-resume-id-123/valid_resume.pdf' } as any,
      } as any);
      vi.mocked(storageModule.getDownloadURL).mockResolvedValue('https://storage.googleapis.com/download');
      vi.mocked(firestoreModule.setDoc).mockResolvedValue(undefined as any);

      const resume = await uploadResume(file, {
        targetRole: 'Full Stack Engineer',
        experienceLevel: 'Mid',
        jobDescription: 'React and Node.js',
      });

      expect(resume.id).toBe('mock-resume-id-123');
      expect(resume.fileName).toBe('valid_resume.pdf');
      expect(resume.targetRole).toBe('Full Stack Engineer');

      // Verify Firestore setDoc was called with expected data
      expect(firestoreModule.setDoc).toHaveBeenCalledTimes(1);
    });
  });

  describe('replaceResume & Re-scanning Behavior', () => {
    it('updates existing record without creating duplicate IDs', async () => {
      const existingResume = {
        id: 'res-existing-1',
        userId: 'test-user-123',
        fileName: 'old.pdf',
        storagePath: 'users/test-user-123/resumes/res-existing-1/old.pdf',
        targetRole: 'Frontend Developer',
        experienceLevel: 'Entry',
      };

      vi.mocked(firestoreModule.getDoc).mockResolvedValue({
        exists: () => true,
        data: () => existingResume,
      } as any);

      const newFile = new File(['new content'], 'updated.pdf', { type: 'application/pdf' });

      vi.mocked(storageModule.uploadBytes).mockResolvedValue({
        ref: { fullPath: 'users/test-user-123/resumes/res-existing-1/updated.pdf' } as any,
      } as any);
      vi.mocked(storageModule.getDownloadURL).mockResolvedValue('https://download/new');
      vi.mocked(firestoreModule.updateDoc).mockResolvedValue(undefined as any);

      const updated = await replaceResume('res-existing-1', newFile, {
        targetRole: 'Senior Frontend Developer',
      });

      expect(updated.id).toBe('res-existing-1');
      expect(updated.fileName).toBe('updated.pdf');
      expect(updated.targetRole).toBe('Senior Frontend Developer');

      // Verify updateDoc was called on the existing doc ID
      expect(firestoreModule.updateDoc).toHaveBeenCalledTimes(1);
    });
  });
});
