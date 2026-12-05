// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as firestoreModule from 'firebase/firestore';
import { checkDataIntegrity } from '../../src/services/integrityService';
import {
  getAnalysesForResume,
  getAnalysesForResumePage,
} from '../../src/services/analysisService';
import { deleteUserData } from '../../src/services/userService';

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'uid-sprint-test',
      email: 'sprint@example.test',
    },
  },
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, name) => ({ collectionName: name })),
  doc: vi.fn((_db, col, id) => ({ path: `${col}/${id}` })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(() => ({
    delete: vi.fn(),
    commit: vi.fn().mockResolvedValue(undefined),
  })),
  query: vi.fn((colRef, ...constraints) => ({ colRef, constraints })),
  where: vi.fn((field, op, val) => ({ where: [field, op, val] })),
  orderBy: vi.fn(),
  limit: vi.fn((n) => ({ limit: n })),
  serverTimestamp: vi.fn(() => 'MOCK_TIMESTAMP'),
}));

vi.mock('../../src/lib/firebase/firestore', () => ({
  db: {},
}));

describe('Final Completion Sprint — Query Bounds, Truncation Signals & Complete Deletion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('bounds checkDataIntegrity queries and surfaces truncation warnings when limit is reached', async () => {
    const uid = 'uid-sprint-test';
    vi.mocked(firestoreModule.getDocs)
      // 1. resumes -> 2 docs (hits limit 2)
      .mockResolvedValueOnce({
        forEach: (cb: any) => {
          cb({
            id: 'r1',
            data: () => ({
              userId: uid,
              fileName: 'a.pdf',
              targetRole: 'SWE',
              experienceLevel: 'Mid',
            }),
          });
          cb({
            id: 'r2',
            data: () => ({
              userId: uid,
              fileName: 'b.pdf',
              targetRole: 'SWE',
              experienceLevel: 'Mid',
            }),
          });
        },
      } as any)
      // 2. analyses -> 1 doc (under limit 2)
      .mockResolvedValueOnce({
        forEach: (cb: any) => {
          cb({
            id: 'an1',
            data: () => ({
              userId: uid,
              resumeId: 'r1',
              status: 'completed',
              overallScore: 85,
              resumeFileName: 'a.pdf',
              targetRole: 'SWE',
              experienceLevel: 'Mid',
            }),
          });
        },
      } as any)
      // 3. jobMatches -> 0 docs
      .mockResolvedValueOnce({
        forEach: () => {},
      } as any);

    const report = await checkDataIntegrity({ limitPerCollection: 2 });

    expect(firestoreModule.limit).toHaveBeenCalledWith(2);
    expect(report.limitPerCollection).toBe(2);
    expect(report.isTruncated).toBe(true);
    expect(report.truncatedCollections).toEqual(['resumes']);
    expect(report.valid).toBe(true);
    expect(report.issues.some((i) => i.type === 'TRUNCATED_CHECK' && i.collection === 'resumes')).toBe(
      true
    );
  });

  it('bounds getAnalysesForResumePage with limit(n+1) and reports hasMore accurately', async () => {
    const uid = 'uid-sprint-test';
    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: (cb: any) => {
        cb({ id: 'a1', data: () => ({ userId: uid, resumeId: 'res-1' }) });
        cb({ id: 'a2', data: () => ({ userId: uid, resumeId: 'res-1' }) });
        cb({ id: 'a3', data: () => ({ userId: uid, resumeId: 'res-1' }) });
      },
    } as any);

    const page = await getAnalysesForResumePage('res-1', { limitCount: 2 });
    expect(firestoreModule.limit).toHaveBeenCalledWith(3);
    expect(page.items).toHaveLength(2);
    expect(page.hasMore).toBe(true);
    expect(page.limitApplied).toBe(2);

    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: (cb: any) => {
        cb({ id: 'a1', data: () => ({ userId: uid, resumeId: 'res-1' }) });
      },
    } as any);

    const list = await getAnalysesForResume('res-1', { limitCount: 10 });
    expect(firestoreModule.limit).toHaveBeenLastCalledWith(11);
    expect(list).toHaveLength(1);
  });

  it('preserves unbounded per-user deletion across all 7 collections in deleteUserData', async () => {
    const mockDocs = Array.from({ length: 450 }, (_, idx) => ({
      ref: { path: `analyses/a-${idx}`, id: `a-${idx}` },
    }));

    vi.mocked(firestoreModule.getDocs)
      .mockResolvedValueOnce({ docs: [] } as any) // resumes
      .mockResolvedValueOnce({ docs: mockDocs } as any) // analyses (450 -> 2 batches of 400 + 50)
      .mockResolvedValueOnce({ docs: [] } as any) // jobMatches
      .mockResolvedValueOnce({ docs: [] } as any) // coverLetters
      .mockResolvedValueOnce({ docs: [] } as any) // recommendationActions
      .mockResolvedValueOnce({ docs: [] } as any) // skillRoadmaps
      .mockResolvedValueOnce({ docs: [] } as any); // jobApplications

    const res = await deleteUserData('uid-sprint-test');

    expect(res.success).toBe(true);
    expect(res.deletedCounts.analyses).toBe(450);
    expect(firestoreModule.limit).not.toHaveBeenCalled();
    expect(firestoreModule.writeBatch).toHaveBeenCalledTimes(2);
  });
});
