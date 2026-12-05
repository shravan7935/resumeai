// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as firestoreModule from 'firebase/firestore';
import { auth } from '../../src/lib/firebase/auth';
import { classifyFirestoreError } from '../../src/lib/firebase/errors';
import { saveLocalCoverLetter } from '../../src/lib/storage/localStore';
import { getUserCoverLetters } from '../../src/services/coverLetterService';
import { getUserJobMatches } from '../../src/services/jobMatchService';
import { getUserJobApplications } from '../../src/services/jobApplicationService';
import {
  getUserSkillRoadmaps,
  updateRoadmapProgress,
} from '../../src/services/skillGapService';
import { getRecommendationActions } from '../../src/services/recommendationService';
import { getUserResumes } from '../../src/services/resumeService';
import {
  getUserAnalyses,
  getAnalysesForResume,
  clearAnalysesCache,
} from '../../src/services/analysisService';
import * as localStoreModule from '../../src/lib/storage/localStore';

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
  doc: vi.fn(() => ({ id: 'doc-1' })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
  limit: vi.fn(),
  serverTimestamp: vi.fn(),
}));

describe('Frontend Firestore Error Classification & Missing Index Handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    clearAnalysesCache();
    (auth as any).currentUser = {
      uid: 'user-err-1',
      getIdToken: vi.fn().mockResolvedValue('tok-err'),
    };
  });

  it('classifies Firestore error codes accurately without hiding unknown/unavailable fallback', () => {
    const idxErr = Object.assign(new Error('The query requires an index'), {
      code: 'failed-precondition',
    });
    expect(classifyFirestoreError(idxErr)).toMatchObject({
      kind: 'missing_index',
      shouldFallbackToLocal: false,
      retryable: false,
    });

    const permErr = Object.assign(new Error('Permission denied'), { code: 'permission-denied' });
    expect(classifyFirestoreError(permErr)).toMatchObject({
      kind: 'permission_denied',
      shouldFallbackToLocal: false,
      httpStatus: 403,
    });

    const offlineErr = Object.assign(new Error('Client is offline'), { code: 'unavailable' });
    expect(classifyFirestoreError(offlineErr)).toMatchObject({
      kind: 'unavailable',
      shouldFallbackToLocal: true,
      retryable: true,
    });
  });

  it('preserves failed-precondition errors with cause across query services instead of unbounded downloads', async () => {
    const indexError = Object.assign(new Error('The query requires a composite index.'), {
      code: 'failed-precondition',
    });

    vi.mocked(firestoreModule.getDocs).mockRejectedValue(indexError);

    await expect(getUserCoverLetters(10)).rejects.toMatchObject({
      message: expect.stringMatching(/index/i),
      cause: indexError,
    });

    await expect(getUserJobMatches(10)).rejects.toMatchObject({
      message: expect.stringMatching(/index/i),
      cause: indexError,
    });

    await expect(getUserJobApplications(10)).rejects.toMatchObject({
      message: expect.stringMatching(/index/i),
      cause: indexError,
    });

    await expect(getUserSkillRoadmaps(10)).rejects.toMatchObject({
      message: expect.stringMatching(/index/i),
      cause: indexError,
    });

    await expect(
      getRecommendationActions({ id: 'an-1', userId: 'user-err-1' } as any)
    ).rejects.toMatchObject({
      message: expect.stringMatching(/index/i),
      cause: indexError,
    });

    await expect(getAnalysesForResume('res-1')).rejects.toMatchObject({
      message: expect.stringMatching(/index/i),
      cause: indexError,
    });

    // Must not issue secondary unbounded fallback queries when index is missing
    expect(vi.mocked(firestoreModule.getDocs)).toHaveBeenCalledTimes(6);
  });

  it('never masks permission-denied behind local cache and does not mutate localStore on denied writes', async () => {
    saveLocalCoverLetter('user-err-1', {
      id: 'cov-cached',
      userId: 'user-err-1',
      resumeId: 'res-1',
      targetRole: 'Engineer',
      tone: 'Formal',
      letterBody: 'Cached body',
      wordCount: 2,
      highlightsUsed: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    localStoreModule.saveLocalResume('user-err-1', {
      id: 'res-cached',
      userId: 'user-err-1',
      fileName: 'Cached.pdf',
      fileType: 'application/pdf',
      fileSize: 100,
      storagePath: 'users/user-err-1/resumes/res-cached/Cached.pdf',
      downloadUrl: '',
      targetRole: 'Engineer',
      experienceLevel: 'Mid',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });

    const permErr = Object.assign(new Error('Missing or insufficient permissions.'), {
      code: 'permission-denied',
    });

    vi.mocked(firestoreModule.getDocs).mockRejectedValueOnce(permErr);
    await expect(getUserCoverLetters(10)).rejects.toMatchObject({
      statusCode: 403,
      cause: permErr,
    });

    vi.mocked(firestoreModule.getDocs).mockRejectedValueOnce(permErr);
    await expect(getUserResumes(false, { userId: 'user-err-1', forceRefresh: true })).rejects.toThrow(
      'Missing or insufficient permissions.'
    );

    vi.mocked(firestoreModule.getDocs).mockRejectedValueOnce(permErr);
    await expect(getUserAnalyses(10, { forceRefresh: true })).rejects.toMatchObject({
      cause: permErr,
    });

    // Skill roadmap write denied in Firestore must NOT mutate local storage!
    vi.mocked(firestoreModule.getDoc).mockResolvedValueOnce({
      exists: () => true,
      id: 'rm-1',
      data: () => ({
        id: 'rm-1',
        userId: 'user-err-1',
        completedItemIds: [],
        progressPercentage: 0,
        roadmapStages: [
          {
            stageNumber: 1,
            title: 'Stage 1',
            description: 'd',
            estimatedDuration: '1w',
            items: [
              {
                id: 'item-1',
                skill: 'TS',
                priority: 'High',
                estimatedDuration: '1w',
                keyObjectives: [],
                practicalExercises: [],
                projectTask: '',
                completionCriteria: '',
                resources: [],
                status: 'not_started',
              },
            ],
          },
        ],
      }),
    } as any);
    vi.mocked(firestoreModule.updateDoc).mockRejectedValueOnce(permErr);
    const localUpdateSpy = vi.spyOn(localStoreModule, 'updateLocalSkillRoadmap');

    await expect(updateRoadmapProgress('rm-1', ['item-1'])).rejects.toMatchObject({
      statusCode: 403,
      cause: permErr,
    });
    expect(localUpdateSpy).not.toHaveBeenCalled();
  });

  it('falls back cleanly to localStore on transient unavailable errors and handles empty cloud results', async () => {
    saveLocalCoverLetter('user-err-1', {
      id: 'cov-offline',
      userId: 'user-err-1',
      resumeId: 'res-1',
      targetRole: 'Offline Engineer',
      tone: 'Formal',
      letterBody: 'Secret local cover letter body',
      wordCount: 5,
      highlightsUsed: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unavailableErr = Object.assign(new Error('Service temporarily unavailable'), {
      code: 'unavailable',
    });

    vi.mocked(firestoreModule.getDocs).mockRejectedValueOnce(unavailableErr);
    const fallbackLetters = await getUserCoverLetters(10);
    expect(fallbackLetters).toHaveLength(1);
    expect(fallbackLetters[0].id).toBe('cov-offline');

    // Diagnostic log must stay privacy-safe (no resume or cover letter body logged)
    const logged = JSON.stringify(warnSpy.mock.calls);
    expect(logged).toContain('CoverLetterService.getUserCoverLetters');
    expect(logged).toContain('unavailable');
    expect(logged).not.toContain('Secret local cover letter body');

    // Empty result set returns [] cleanly
    vi.mocked(firestoreModule.getDocs).mockResolvedValueOnce({
      forEach: () => {},
    } as any);
    const emptyMatches = await getUserJobMatches(10);
    expect(emptyMatches).toEqual([]);
  });
});
