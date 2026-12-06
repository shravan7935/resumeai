import { describe, it, expect, vi, beforeEach } from 'vitest';
import { stripUndefinedDeep, timestampToMillis } from '../../src/lib/firebase/sanitize';

const mockSetDoc = vi.fn().mockResolvedValue(undefined);
const mockUpdateDoc = vi.fn().mockResolvedValue(undefined);
const mockGetDoc = vi.fn().mockResolvedValue({
  exists: () => true,
  id: 'doc-1',
  data: () => ({ userId: 'user-123', company: 'Acme', jobTitle: 'SWE', status: 'applied' }),
});
const mockGetDocs = vi.fn().mockResolvedValue({ forEach: () => {} });

vi.mock('firebase/firestore', async () => {
  const actual = await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore');
  return {
    ...actual,
    collection: vi.fn((_db, name) => ({ path: name })),
    doc: vi.fn((_colOrDb, colOrId, maybeId) => ({
      id: maybeId || colOrId || 'generated-id',
    })),
    setDoc: (...args: unknown[]) => mockSetDoc(...args),
    updateDoc: (...args: unknown[]) => mockUpdateDoc(...args),
    getDoc: (...args: unknown[]) => mockGetDoc(...args),
    getDocs: (...args: unknown[]) => mockGetDocs(...args),
    serverTimestamp: vi.fn(() => ({ _methodName: 'serverTimestamp' })),
  };
});

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: { currentUser: { uid: 'user-123', getIdToken: vi.fn().mockResolvedValue('tok') } },
}));

vi.mock('../../src/lib/firebase/firestore', () => ({
  db: {},
}));

import { createJobApplication } from '../../src/services/jobApplicationService';
import { saveSkillRoadmap } from '../../src/services/skillGapService';

function assertNoUndefinedDeep(obj: unknown): void {
  if (obj === undefined) {
    throw new Error('Found undefined value in Firestore payload');
  }
  if (obj === null || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    obj.forEach(assertNoUndefinedDeep);
    return;
  }
  for (const [, v] of Object.entries(obj as Record<string, unknown>)) {
    assertNoUndefinedDeep(v);
  }
}

describe('Firestore payload sanitization & persistence', () => {
  beforeEach(() => {
    mockSetDoc.mockClear();
    mockUpdateDoc.mockClear();
  });

  it('stripUndefinedDeep omits undefined fields while keeping valid primitives and Dates', () => {
    const now = new Date();
    const cleaned = stripUndefinedDeep({
      a: 'hello',
      b: undefined,
      c: { nested: 1, drop: undefined },
      d: ['x', undefined, { keep: true, drop: undefined }],
      e: now,
    });
    expect(cleaned).toEqual({
      a: 'hello',
      c: { nested: 1 },
      d: ['x', { keep: true }],
      e: now,
    });
    expect(timestampToMillis(now)).toBe(now.getTime());
  });

  it('createJobApplication strips undefined optional fields before calling Firestore setDoc', async () => {
    await createJobApplication({
      company: 'Acme Corp',
      jobTitle: 'Frontend Engineer',
      status: 'applied',
    });

    expect(mockSetDoc).toHaveBeenCalledTimes(1);
    const payload = mockSetDoc.mock.calls[0][1];
    expect(() => assertNoUndefinedDeep(payload)).not.toThrow();
    expect(payload.company).toBe('Acme Corp');
    expect(payload.jobTitle).toBe('Frontend Engineer');
  });

  it('saveSkillRoadmap strips undefined optional fields before calling Firestore setDoc', async () => {
    await saveSkillRoadmap({
      userId: 'user-123',
      resumeId: 'res-1',
      resumeFileName: undefined as unknown as string,
      targetRole: 'Full Stack Developer',
      jobDescription: undefined,
      jobDescriptionProvided: false,
      readiness: {
        totalIdentifiedSkills: 8,
        readinessScore: 78,
        readinessLevel: 'Good Match',
        matchedSkillsCount: 5,
        partialSkillsCount: 2,
        missingSkillsCount: 1,
        calculationFormula: 'weighted',
        summaryText: 'Strong base',
        highPriorityGaps: ['GraphQL'],
      },
      matchedSkills: [],
      partiallyMatchedSkills: [],
      missingSkills: [],
      roadmapStages: [],
      completedItemIds: [],
      progressPercentage: 0,
    });

    expect(mockSetDoc).toHaveBeenCalledTimes(1);
    const payload = mockSetDoc.mock.calls[0][1];
    expect(() => assertNoUndefinedDeep(payload)).not.toThrow();
    expect(payload.targetRole).toBe('Full Stack Developer');
  });
});
