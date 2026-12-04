import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as firestoreMock from 'firebase/firestore';
import {
  getUserAnalyses,
  getCachedAnalyses,
  clearAnalysesCache,
  extractAnalysisTimestamp,
  createAnalysis,
  deleteAnalysis,
} from '../../src/services/analysisService';
import { auth } from '../../src/lib/firebase/auth';
import * as localStoreModule from '../../src/lib/storage/localStore';
import { Analysis } from '../../src/types';

// Mock Firebase Auth & Firestore modules
vi.mock('../../src/lib/firebase/auth', () => ({
  auth: { currentUser: null },
}));

vi.mock('../../src/lib/firebase/firestore', () => ({
  db: {},
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn((_db, _col, id) => ({ id: id || 'mock-analysis-new-id' })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  limit: vi.fn(),
  orderBy: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TIMESTAMP'),
}));

describe('Analysis History Performance & Caching Engine', () => {
  const mockUserA = { uid: 'user-alpha-123', email: 'alpha@example.com' };
  const mockUserB = { uid: 'user-beta-456', email: 'beta@example.com' };

  const sampleAnalysis1: Analysis = {
    id: 'analysis-1',
    userId: mockUserA.uid,
    resumeFileName: 'Resume_2026.pdf',
    targetRole: 'Full Stack Developer',
    experienceLevel: 'Fresher',
    overallScore: 88,
    atsScore: 92,
    contentScore: 85,
    skillsScore: 87,
    experienceScore: 84,
    formattingScore: 90,
    keywordScore: 86,
    roleMatchScore: 88,
    summary: 'Strong candidate profile',
    strengths: [{ title: 'React Expertise', description: 'Deep React knowledge', impact: 'High' }],
    weaknesses: [],
    missingSkills: [],
    missingKeywords: [],
    recommendations: [],
    jobReadiness: { level: 'Strong', summary: 'Ready for market' },
    matchedSkills: ['React', 'Node.js', 'TypeScript'],
    status: 'completed',
    createdAt: '2026-03-10T10:00:00.000Z',
    updatedAt: '2026-03-10T10:00:00.000Z',
  };

  const sampleAnalysis2: Analysis = {
    id: 'analysis-2',
    userId: mockUserA.uid,
    resumeFileName: 'Resume_Older.pdf',
    targetRole: 'Frontend Developer',
    experienceLevel: 'Fresher',
    overallScore: 72,
    atsScore: 75,
    contentScore: 70,
    skillsScore: 74,
    experienceScore: 70,
    formattingScore: 75,
    keywordScore: 70,
    roleMatchScore: 72,
    summary: 'Entry level profile',
    strengths: [],
    weaknesses: [],
    missingSkills: [],
    missingKeywords: [],
    recommendations: [],
    jobReadiness: { level: 'Good', summary: 'Good foundation' },
    matchedSkills: ['JavaScript', 'HTML', 'CSS'],
    status: 'completed',
    createdAt: '2026-01-15T10:00:00.000Z',
    updatedAt: '2026-01-15T10:00:00.000Z',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    clearAnalysesCache();
    (auth as any).currentUser = mockUserA;
  });

  it('extractAnalysisTimestamp correctly parses string, number, Date, and Firestore timestamp', () => {
    const iso = '2026-03-15T12:00:00.000Z';
    const expectedTime = new Date(iso).getTime();

    expect(extractAnalysisTimestamp(iso)).toBe(expectedTime);
    expect(extractAnalysisTimestamp(expectedTime)).toBe(expectedTime);
    expect(extractAnalysisTimestamp(new Date(iso))).toBe(expectedTime);
    expect(extractAnalysisTimestamp({ toDate: () => new Date(iso) })).toBe(expectedTime);
    expect(extractAnalysisTimestamp(null)).toBe(0);
    expect(extractAnalysisTimestamp(undefined)).toBe(0);
    expect(extractAnalysisTimestamp('invalid-date')).toBe(0);
  });

  it('serves subsequent getUserAnalyses calls instantly from in-memory cache without repeating Firestore queries', async () => {
    let getDocsCalls = 0;
    vi.mocked(firestoreMock.getDocs).mockImplementation(async () => {
      getDocsCalls++;
      return {
        forEach: (cb: (doc: any) => void) => {
          cb({ id: sampleAnalysis1.id, data: () => sampleAnalysis1 });
          cb({ id: sampleAnalysis2.id, data: () => sampleAnalysis2 });
        },
      } as any;
    });

    // 1. First fetch: Queries Firestore and populates in-memory cache
    const firstResult = await getUserAnalyses(20);
    expect(firstResult.length).toBe(2);
    expect(getDocsCalls).toBe(1);

    // 2. Second fetch: Should hit in-memory cache with 0 additional getDocs calls
    const secondResult = await getUserAnalyses(20);
    expect(secondResult.length).toBe(2);
    expect(getDocsCalls).toBe(1); // Still 1! Cache hit confirmed.

    // 3. Synchronous getCachedAnalyses returns the cached list immediately
    const cached = getCachedAnalyses(mockUserA.uid);
    expect(cached).not.toBeNull();
    expect(cached?.length).toBe(2);
    expect(cached?.[0].id).toBe(sampleAnalysis1.id);
  });

  it('supports forceRefresh option to bypass in-memory cache and re-query Firestore', async () => {
    let getDocsCalls = 0;
    vi.mocked(firestoreMock.getDocs).mockImplementation(async () => {
      getDocsCalls++;
      return {
        forEach: (cb: (doc: any) => void) => {
          cb({ id: sampleAnalysis1.id, data: () => sampleAnalysis1 });
        },
      } as any;
    });

    await getUserAnalyses(20);
    expect(getDocsCalls).toBe(1);

    // Force refresh
    await getUserAnalyses(20, { forceRefresh: true });
    expect(getDocsCalls).toBe(2);
  });

  it('strictly isolates cache across users and clears data upon account switch', async () => {
    vi.mocked(firestoreMock.getDocs).mockImplementation(async () => {
      return {
        forEach: (cb: (doc: any) => void) => {
          cb({ id: sampleAnalysis1.id, data: () => sampleAnalysis1 });
        },
      } as any;
    });

    // User A fetches their history
    await getUserAnalyses(20);
    expect(getCachedAnalyses(mockUserA.uid)?.length).toBe(1);

    // Verify User B cannot access User A's cache
    expect(getCachedAnalyses(mockUserB.uid)).toBeNull();

    // Switch active user to User B
    (auth as any).currentUser = mockUserB;

    // clearAnalysesCache clears in-memory state on sign out / account switch
    clearAnalysesCache();
    expect(getCachedAnalyses(mockUserA.uid)).toBeNull();
    expect(getCachedAnalyses(mockUserB.uid)).toBeNull();
  });

  it('automatically prepends newly created analysis to the in-memory cache', async () => {
    vi.mocked(firestoreMock.setDoc).mockResolvedValue(undefined as any);
    vi.spyOn(localStoreModule, 'saveLocalAnalysis').mockReturnValue();

    // Seed cache with sampleAnalysis2
    vi.mocked(firestoreMock.getDocs).mockImplementation(async () => {
      return {
        forEach: (cb: (doc: any) => void) => {
          cb({ id: sampleAnalysis2.id, data: () => sampleAnalysis2 });
        },
      } as any;
    });
    await getUserAnalyses(20);
    expect(getCachedAnalyses(mockUserA.uid)?.length).toBe(1);

    // Create new analysis
    const newDoc = await createAnalysis({
      resumeFileName: 'New_Version.pdf',
      targetRole: 'Lead Architect',
      experienceLevel: 'Senior',
      overallScore: 95,
      atsScore: 96,
      contentScore: 94,
      skillsScore: 95,
      experienceScore: 95,
      formattingScore: 95,
      keywordScore: 95,
      roleMatchScore: 95,
      summary: 'Executive profile',
      strengths: [],
      weaknesses: [],
      missingSkills: [],
      missingKeywords: [],
      recommendations: [],
      jobReadiness: { level: 'Strong', summary: 'Ready' },
      matchedSkills: ['Architecture'],
      status: 'completed',
    });

    // Cache should now have 2 analyses, with the new one at index 0
    const updatedCache = getCachedAnalyses(mockUserA.uid);
    expect(updatedCache?.length).toBe(2);
    expect(updatedCache?.[0].id).toBe(newDoc.id);
  });

  it('removes deleted analysis from in-memory cache immediately', async () => {
    vi.mocked(firestoreMock.getDocs).mockImplementation(async () => {
      return {
        forEach: (cb: (doc: any) => void) => {
          cb({ id: sampleAnalysis1.id, data: () => sampleAnalysis1 });
          cb({ id: sampleAnalysis2.id, data: () => sampleAnalysis2 });
        },
      } as any;
    });
    vi.mocked(firestoreMock.deleteDoc).mockResolvedValue(undefined as any);
    vi.spyOn(localStoreModule, 'deleteLocalAnalysis').mockReturnValue();
    vi.mocked(firestoreMock.getDoc).mockImplementation(async () => {
      return {
        exists: () => true,
        id: sampleAnalysis1.id,
        data: () => sampleAnalysis1,
      } as any;
    });

    await getUserAnalyses(20);
    expect(getCachedAnalyses(mockUserA.uid)?.length).toBe(2);

    // Delete analysis 1
    await deleteAnalysis(sampleAnalysis1.id);

    const remaining = getCachedAnalyses(mockUserA.uid);
    expect(remaining?.length).toBe(1);
    expect(remaining?.[0].id).toBe(sampleAnalysis2.id);
  });

  it('falls back promptly to localStore when Firestore times out or is offline', async () => {
    // Simulate Firestore hung/stalled connection
    vi.mocked(firestoreMock.getDocs).mockImplementation(() => {
      return new Promise((resolve) => setTimeout(resolve, 5000));
    });

    vi.spyOn(localStoreModule, 'getLocalAnalyses').mockReturnValue([sampleAnalysis1]);

    const startTime = Date.now();
    // Use a short 100ms timeout option for the test
    const results = await getUserAnalyses(20, { timeoutMs: 100, forceRefresh: true });
    const duration = Date.now() - startTime;

    expect(duration).toBeLessThan(1500); // Fell back immediately after timeout, did not wait 5000ms
    expect(results.length).toBe(1);
    expect(results[0].id).toBe(sampleAnalysis1.id);
  });

  it('orders analyses newest-first in memory even if Firestore returns them unsorted', async () => {
    // Return older analysis first from Firestore
    vi.mocked(firestoreMock.getDocs).mockImplementation(async () => {
      return {
        forEach: (cb: (doc: any) => void) => {
          cb({ id: sampleAnalysis2.id, data: () => sampleAnalysis2 }); // Jan 2026
          cb({ id: sampleAnalysis1.id, data: () => sampleAnalysis1 }); // Mar 2026
        },
      } as any;
    });

    const results = await getUserAnalyses(20, { forceRefresh: true });
    expect(results.length).toBe(2);
    // In-memory sort should place March 2026 first, January 2026 second
    expect(results[0].id).toBe(sampleAnalysis1.id);
    expect(results[1].id).toBe(sampleAnalysis2.id);
  });

  it('rejects deletion with clear error when ID is empty or invalid', async () => {
    await expect(deleteAnalysis('')).rejects.toThrow('Analysis ID is required.');
    await expect(deleteAnalysis('   ')).rejects.toThrow('Analysis ID is required.');
  });

  it('rejects deletion when user is not authenticated', async () => {
    (auth as any).currentUser = null;
    await expect(deleteAnalysis('any-id')).rejects.toThrow('Authentication required to delete analysis.');
  });

  it('rejects deletion if the analysis belongs to a different user', async () => {
    const foreignAnalysis = { ...sampleAnalysis1, userId: 'other-user-789' };
    vi.spyOn(localStoreModule, 'getLocalAnalysisById').mockReturnValue(foreignAnalysis as any);

    await expect(deleteAnalysis(sampleAnalysis1.id)).rejects.toThrow('You do not have permission to delete this analysis report.');
  });

  it('resolves cleanly without hanging when Firestore deleteDoc stalls (timeout protection)', async () => {
    vi.spyOn(localStoreModule, 'getLocalAnalysisById').mockReturnValue(sampleAnalysis1);
    vi.spyOn(localStoreModule, 'deleteLocalAnalysis').mockReturnValue();
    // Simulate stalled deleteDoc
    vi.mocked(firestoreMock.deleteDoc).mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 8000)));

    const start = Date.now();
    // Test with 150ms timeout option
    await deleteAnalysis(sampleAnalysis1.id, { timeoutMs: 150 });
    const duration = Date.now() - start;

    expect(duration).toBeLessThan(1500); // Does not hang for 8000ms
  });
});
