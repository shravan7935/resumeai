// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getUserResumes,
  clearResumesCache,
} from '../../src/services/resumeService';
import { getUserJobMatches } from '../../src/services/jobMatchService';
import * as firestoreModule from 'firebase/firestore';
import { auth } from '../../src/lib/firebase/auth';
import * as localStoreModule from '../../src/lib/storage/localStore';
import { Resume } from '../../src/types';

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'user-test-123',
      email: 'test@example.com',
    },
  },
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  serverTimestamp: vi.fn(() => 'MOCK_TIMESTAMP'),
}));

vi.mock('../../src/lib/firebase/firestore', () => ({
  db: {},
}));

vi.mock('../../src/lib/firebase/storage', () => ({
  storage: {},
}));

describe('Resume Loading Resilience & Service Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearResumesCache();
    localStorage.clear();
    // Default auth mock
    (auth as any).currentUser = {
      uid: 'user-test-123',
      email: 'test@example.com',
    };
  });

  afterEach(() => {
    clearResumesCache();
    localStorage.clear();
  });

  it('1. Successfully retrieves resume metadata and parses fields correctly', async () => {
    const mockDocs = [
      {
        id: 'res-cloud-1',
        exists: () => true,
        data: () => ({
          fileName: 'Cloud_Resume.pdf',
          targetRole: 'Senior React Developer',
          experienceLevel: 'Senior',
          createdAt: '2026-10-14T10:00:00.000Z',
          storagePath: 'users/user-test-123/resumes/res-cloud-1/Cloud_Resume.pdf',
        }),
      },
    ];

    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: (cb: any) => mockDocs.forEach(cb),
    } as any);

    const resumes = await getUserResumes(false, { userId: 'user-test-123' });

    expect(resumes).toHaveLength(1);
    expect(resumes[0].id).toBe('res-cloud-1');
    expect(resumes[0].fileName).toBe('Cloud_Resume.pdf');
    expect(resumes[0].targetRole).toBe('Senior React Developer');
  });

  it('2. Returns an empty array when user has zero saved resumes', async () => {
    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: (_cb: any) => {},
    } as any);

    const resumes = await getUserResumes(false, { userId: 'user-test-123' });
    expect(resumes).toEqual([]);
  });

  it('3. Returns empty array immediately if user is not signed in', async () => {
    (auth as any).currentUser = null;

    const resumes = await getUserResumes(false);
    expect(resumes).toEqual([]);
    expect(firestoreModule.getDocs).not.toHaveBeenCalled();
  });

  it('4. Handles Firestore permission-denied error by throwing if no local cache exists', async () => {
    const permissionError = new Error('Missing or insufficient permissions.');
    (permissionError as any).code = 'permission-denied';

    vi.mocked(firestoreModule.getDocs).mockRejectedValueOnce(permissionError);

    await expect(
      getUserResumes(false, { userId: 'user-test-123', throwOnError: true })
    ).rejects.toThrow('Missing or insufficient permissions.');
  });

  it('5. Handles Firestore network failure by falling back to localStore if available', async () => {
    const localResume: Resume = {
      id: 'res-local-cached-1',
      userId: 'user-test-123',
      fileName: 'Cached_Resume.pdf',
      targetRole: 'Full Stack Engineer',
      experienceLevel: 'Mid',
      fileType: 'application/pdf',
      fileSize: 2048,
      storagePath: 'users/user-test-123/resumes/res-local-cached-1/Cached_Resume.pdf',
      downloadUrl: '',
      createdAt: '2026-10-15T08:00:00.000Z',
    };
    localStoreModule.saveLocalResume('user-test-123', localResume);

    // Remote fails with network error
    vi.mocked(firestoreModule.getDocs).mockRejectedValueOnce(new Error('Network connection dropped'));

    const resumes = await getUserResumes(false, { userId: 'user-test-123' });
    expect(resumes).toHaveLength(1);
    expect(resumes[0].id).toBe('res-local-cached-1');
    expect(resumes[0].fileName).toBe('Cached_Resume.pdf');
  });

  it('6. Times out boundedly when Firestore query hangs and recovers via local fallback', async () => {
    const localResume: Resume = {
      id: 'res-timeout-local',
      userId: 'user-test-123',
      fileName: 'Offline_Resume.pdf',
      targetRole: 'DevOps Engineer',
      experienceLevel: 'Senior',
      fileType: 'application/pdf',
      fileSize: 4096,
      storagePath: 'users/user-test-123/resumes/res-timeout-local/Offline_Resume.pdf',
      downloadUrl: '',
      createdAt: '2026-10-15T09:00:00.000Z',
    };
    localStoreModule.saveLocalResume('user-test-123', localResume);

    // Simulate hanging promise
    vi.mocked(firestoreModule.getDocs).mockImplementationOnce(
      () => new Promise(() => {}) // never resolves
    );

    // Call with short timeout (50ms)
    const resumes = await getUserResumes(false, {
      userId: 'user-test-123',
      timeoutMs: 50,
    });

    expect(resumes).toHaveLength(1);
    expect(resumes[0].id).toBe('res-timeout-local');
  });

  it('7. Handles invalid or missing document fields safely with sensible defaults', async () => {
    const corruptDocs = [
      {
        id: 'res-corrupted-1',
        exists: () => true,
        data: () => ({
          // missing fileName, targetRole, createdAt
        }),
      },
      null, // invalid doc entry
      {
        id: 'res-nonexistent',
        exists: () => false,
        data: () => null,
      },
    ];

    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: (cb: any) => corruptDocs.forEach(cb),
    } as any);

    const resumes = await getUserResumes(false, { userId: 'user-test-123' });
    expect(resumes).toHaveLength(1);
    expect(resumes[0].id).toBe('res-corrupted-1');
    expect(resumes[0].fileName).toBe('Untitled Resume');
    expect(resumes[0].targetRole).toBe('');
    expect(typeof resumes[0].createdAt).toBe('string');
  });

  it('8. Merges cloud resumes with local session resumes seamlessly', async () => {
    // Local session resume
    localStoreModule.saveLocalResume('user-test-123', {
      id: 'local-session-resume-1',
      userId: 'user-test-123',
      fileName: 'Local_Draft_Resume.pdf',
      targetRole: 'Mobile Developer',
      experienceLevel: 'Junior',
      fileType: 'application/pdf',
      fileSize: 1024,
      storagePath: '',
      downloadUrl: '',
      createdAt: '2026-10-15T07:00:00.000Z',
    });

    // Cloud resume
    const mockDocs = [
      {
        id: 'cloud-resume-2',
        exists: () => true,
        data: () => ({
          fileName: 'Cloud_Master_Resume.pdf',
          targetRole: 'Tech Lead',
          createdAt: '2026-10-15T09:00:00.000Z',
        }),
      },
    ];

    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: (cb: any) => mockDocs.forEach(cb),
    } as any);

    const resumes = await getUserResumes(false, { userId: 'user-test-123' });
    expect(resumes).toHaveLength(2);
    expect(resumes.map((r) => r.id)).toContain('local-session-resume-1');
    expect(resumes.map((r) => r.id)).toContain('cloud-resume-2');
  });

  it('9. Fast-path in-memory cache returns instantly and avoids redundant Firestore queries', async () => {
    const mockDocs = [
      {
        id: 'res-cached-fast',
        exists: () => true,
        data: () => ({
          fileName: 'Fast_Resume.pdf',
          targetRole: 'Architect',
          createdAt: '2026-10-15T10:00:00.000Z',
        }),
      },
    ];

    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: (cb: any) => mockDocs.forEach(cb),
    } as any);

    // First fetch queries Firestore
    const firstCall = await getUserResumes(false, { userId: 'user-test-123' });
    expect(firstCall).toHaveLength(1);
    expect(firestoreModule.getDocs).toHaveBeenCalledTimes(1);

    // Second call hits in-memory cache
    const secondCall = await getUserResumes(false, { userId: 'user-test-123' });
    expect(secondCall).toHaveLength(1);
    expect(firestoreModule.getDocs).toHaveBeenCalledTimes(1); // Not called again!
  });

  it('10. getUserJobMatches times out boundedly and falls back to local matches', async () => {
    localStoreModule.saveLocalJobMatch('user-test-123', {
      id: 'local-match-1',
      userId: 'user-test-123',
      resumeId: 'res-1',
      resumeFileName: 'Resume.pdf',
      targetRole: 'Backend Engineer',
      jobDescription: 'Go, Kubernetes',
      matchScore: 85,
      summary: 'Solid alignment',
      matchingSkills: [],
      missingSkills: [],
      keywordMatch: { matchedKeywords: [], missingKeywords: [] },
      experienceMatch: { score: 80, assessment: 'Good' },
      responsibilityMatch: { matched: [], gaps: [] },
      educationMatch: { score: 90, assessment: 'Good', gaps: [] },
      recommendations: [],
      readinessLevel: 'Good Match',
      readinessSummary: 'Ready',
      createdAt: '2026-10-15T10:00:00.000Z',
    });

    // Hanging query
    vi.mocked(firestoreModule.getDocs).mockImplementation(
      () => new Promise(() => {}) // hangs
    );

    const matches = await getUserJobMatches(20, { timeoutMs: 50 });
    expect(matches).toHaveLength(1);
    expect(matches[0].id).toBe('local-match-1');
  });

  it('11. Account isolation: Switching accounts does not expose previous user resumes', async () => {
    // Save resumes for user-1
    localStoreModule.saveLocalResume('user-test-123', {
      id: 'user1-resume',
      userId: 'user-test-123',
      fileName: 'User1_Resume.pdf',
      targetRole: 'Role 1',
      experienceLevel: 'Mid',
      fileType: 'application/pdf',
      fileSize: 1000,
      storagePath: 'users/user-test-123/resumes/user1-resume/User1_Resume.pdf',
      downloadUrl: '',
      createdAt: '2026-10-15T08:00:00.000Z',
    });

    // Switch to user-2
    (auth as any).currentUser = {
      uid: 'user-other-456',
      email: 'other@example.com',
    };
    clearResumesCache();

    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: (_cb: any) => {},
    } as any);

    const user2Resumes = await getUserResumes(false, { userId: 'user-other-456' });
    expect(user2Resumes).toEqual([]);
    expect(user2Resumes.some((r) => r.id === 'user1-resume')).toBe(false);
  });
});
