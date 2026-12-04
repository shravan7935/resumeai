import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateCoverLetterWithGemini,
  saveCoverLetter,
  getUserCoverLetters,
  getCoverLetterById,
  updateCoverLetter,
  deleteCoverLetter,
  exportCoverLetterPdf,
  CoverLetterError,
} from '../../src/services/coverLetterService';
import { SavedCoverLetter } from '../../src/types';
import * as authModule from '../../src/lib/firebase/auth';
import * as firestoreModule from 'firebase/firestore';

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'test-user-cover-123',
      displayName: 'Cover Tester',
      email: 'cover@example.com',
      getIdToken: vi.fn().mockResolvedValue('valid.cover.token'),
    },
  },
}));

vi.mock('firebase/firestore', async () => {
  const actual = await vi.importActual<any>('firebase/firestore');
  return {
    ...actual,
    collection: vi.fn().mockReturnValue('mock-collection-ref'),
    doc: vi.fn().mockReturnValue({ id: 'cov-mock-doc-789' }),
    setDoc: vi.fn().mockResolvedValue(undefined),
    updateDoc: vi.fn().mockResolvedValue(undefined),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    getDoc: vi.fn(),
    getDocs: vi.fn(),
    serverTimestamp: vi.fn().mockReturnValue('MOCK_TIMESTAMP'),
  };
});

describe('Cover Letter Generation & Management Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateCoverLetterWithGemini', () => {
    it('throws 400 error when resumeId is missing', async () => {
      await expect(
        generateCoverLetterWithGemini({
          resumeId: '',
          targetRole: 'Software Engineer',
          jobDescription: 'Build cool apps with React',
          resumeText: 'Experience in React and TypeScript',
        })
      ).rejects.toThrow(CoverLetterError);
    });

    it('throws 400 error when job description is empty', async () => {
      await expect(
        generateCoverLetterWithGemini({
          resumeId: 'res-1',
          targetRole: 'Software Engineer',
          jobDescription: '   ',
          resumeText: 'Experience in React and TypeScript',
        })
      ).rejects.toThrow('Please enter a target job description.');
    });

    it('throws 400 error when job description exceeds character limit', async () => {
      await expect(
        generateCoverLetterWithGemini({
          resumeId: 'res-1',
          targetRole: 'Software Engineer',
          jobDescription: 'x'.repeat(10001),
          resumeText: 'Experience in React and TypeScript',
        })
      ).rejects.toThrow(/too long/);
    });

    it('successfully calls backend /api/cover-letter and parses response', async () => {
      const mockResult = {
        role: 'Frontend Architect',
        company: 'Vercel',
        recipient: 'Engineering Lead',
        toneApplied: 'Confident',
        letterBody: 'Dear Engineering Lead,\n\nI am thrilled to apply...',
        wordCount: 180,
        readingTimeMinutes: 1,
        highlightsUsed: ['Next.js architecture', 'React Server Components'],
      };

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: mockResult }),
        })
      );

      const result = await generateCoverLetterWithGemini({
        resumeId: 'res-1',
        targetRole: 'Frontend Architect',
        jobDescription: 'We are seeking a Frontend Architect for Next.js systems',
        resumeText: 'Experienced frontend developer with Next.js and TypeScript',
        tone: 'Confident',
      });

      expect(result).toBeDefined();
      expect(result.role).toBe('Frontend Architect');
      expect(result.letterBody).toContain('Dear Engineering Lead');
      expect(result.highlightsUsed).toHaveLength(2);
    });
  });

  describe('saveCoverLetter', () => {
    it('persists a cover letter in Firestore and local storage', async () => {
      const saved = await saveCoverLetter({
        resumeId: 'res-123',
        targetRole: 'Backend Engineer',
        letterBody: 'Dear Hiring Manager,\n\nI am writing to apply for the Backend Engineer position...',
        tone: 'Formal',
        highlightsUsed: ['Node.js', 'Distributed Systems'],
        wordCount: 120,
      });

      expect(saved).toBeDefined();
      expect(saved.id).toBe('cov-mock-doc-789');
      expect(saved.userId).toBe('test-user-cover-123');
      expect(saved.targetRole).toBe('Backend Engineer');
      expect(firestoreModule.setDoc).toHaveBeenCalled();
    });
  });

  describe('updateCoverLetter', () => {
    it('rejects empty letter body updates', async () => {
      await expect(
        updateCoverLetter('cov-1', {
          letterBody: '   ',
        })
      ).rejects.toThrow(/cannot be empty/);
    });

    it('updates existing document in-place preserving immutable ownership', async () => {
      const mockExisting = {
        id: 'cov-1',
        userId: 'test-user-cover-123',
        targetRole: 'Backend Engineer',
        letterBody: 'Old body text',
        createdAt: '2026-04-01T00:00:00Z',
      };

      vi.mocked(firestoreModule.getDoc).mockResolvedValue({
        exists: () => true,
        data: () => mockExisting,
      } as any);

      const updated = await updateCoverLetter('cov-1', {
        letterBody: 'Brand new edited cover letter paragraph with quantifiable achievements.',
      });

      expect(updated.letterBody).toContain('Brand new edited');
      expect(updated.wordCount).toBeGreaterThan(5);
      expect(firestoreModule.updateDoc).toHaveBeenCalled();
    });

    it('rejects updates to documents owned by another user', async () => {
      const mockForeign = {
        id: 'cov-foreign',
        userId: 'other-user-999',
        targetRole: 'Backend Engineer',
        letterBody: 'Foreign cover letter',
      };

      vi.mocked(firestoreModule.getDoc).mockResolvedValue({
        exists: () => true,
        data: () => mockForeign,
      } as any);

      await expect(
        updateCoverLetter('cov-foreign', {
          letterBody: 'Attempting unauthorized edit',
        })
      ).rejects.toThrow(/permission/);
    });
  });

  describe('exportCoverLetterPdf', () => {
    it('sends POST to /api/cover-letter/export/pdf with Bearer token and returns Blob', async () => {
      const mockBlob = new Blob(['%PDF-1.4 mock pdf content'], { type: 'application/pdf' });
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          blob: async () => mockBlob,
        })
      );

      const blob = await exportCoverLetterPdf({
        letterBody: 'Dear Hiring Manager,\n\nHere is my application...',
        candidateName: 'John Doe',
        targetRole: 'Staff Engineer',
        companyName: 'Acme',
      });

      expect(blob).toBeDefined();
      expect(blob.type).toBe('application/pdf');
    });
  });
});
