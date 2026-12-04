import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  matchJobWithGemini,
  createJobMatch,
  getJobMatch,
  deleteJobMatch,
  JobMatchError,
} from '../../src/services/jobMatchService';
import * as firestoreModule from 'firebase/firestore';

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'test-user-match-123',
      getIdToken: vi.fn().mockResolvedValue('valid.match.token'),
    },
  },
}));

vi.mock('firebase/firestore', async () => {
  const actual = await vi.importActual<any>('firebase/firestore');
  return {
    ...actual,
    collection: vi.fn().mockReturnValue('mock-collection-ref'),
    doc: vi.fn().mockReturnValue({ id: 'match-mock-doc-123' }),
    setDoc: vi.fn().mockResolvedValue(undefined),
    deleteDoc: vi.fn().mockResolvedValue(undefined),
    getDoc: vi.fn(),
    getDocs: vi.fn(),
    serverTimestamp: vi.fn().mockReturnValue('MOCK_TIMESTAMP'),
  };
});

describe('Job Match Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('matchJobWithGemini', () => {
    it('throws 400 when resumeId is missing', async () => {
      await expect(
        matchJobWithGemini({
          resumeId: '',
          jobDescription: 'Looking for a Senior TypeScript Engineer',
        })
      ).rejects.toThrow('Please select a resume.');
    });

    it('throws 400 when job description is missing or blank', async () => {
      await expect(
        matchJobWithGemini({
          resumeId: 'res-1',
          jobDescription: '   ',
        })
      ).rejects.toThrow('Please enter a job description.');
    });

    it('throws 400 when job description exceeds character threshold', async () => {
      await expect(
        matchJobWithGemini({
          resumeId: 'res-1',
          jobDescription: 'A'.repeat(10001),
        })
      ).rejects.toThrow(/too long/);
    });

    it('successfully calls backend /api/job-match and returns structured match result', async () => {
      const mockBackendMatch = {
        resumeId: 'res-1',
        resumeFileName: 'My_Resume.pdf',
        targetRole: 'Full Stack Engineer',
        jobDescription: 'Looking for React, Node, and Postgres',
        matchScore: 88,
        matchPercentage: 88,
        summary: 'Strong match for full stack developer competencies.',
        matchingSkills: ['React', 'Node.js', 'PostgreSQL'],
        missingSkills: ['Kubernetes'],
        keywordMatch: { matchedKeywords: ['React', 'Node.js'], missingKeywords: ['Kubernetes'] },
        experienceMatch: { score: 90, summary: 'Experience aligns well.' },
        responsibilityMatch: { score: 85, summary: 'Prior roles match key duties.' },
        educationMatch: { score: 95, summary: 'Degree matches requirements.' },
        recommendations: ['Emphasize container orchestration knowledge.'],
        readinessLevel: 'Strong Fit',
        readinessSummary: 'Well qualified candidate.',
      };

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: mockBackendMatch }),
        })
      );

      const result = await matchJobWithGemini({
        resumeId: 'res-1',
        resumeFileName: 'My_Resume.pdf',
        targetRole: 'Full Stack Engineer',
        jobDescription: 'Looking for React, Node, and Postgres',
        resumeText: 'Experience building full stack web applications with React and Node.js.',
      });

      expect(result).toBeDefined();
      expect(result.matchScore).toBe(88);
      expect(result.matchingSkills).toContain('React');
      expect(result.missingSkills).toContain('Kubernetes');
    });
  });

  describe('createJobMatch & getJobMatch', () => {
    it('creates job match record and persists to Firestore', async () => {
      const saved = await createJobMatch({
        resumeId: 'res-1',
        resumeFileName: 'Resume.pdf',
        targetRole: 'Data Engineer',
        jobDescription: 'Python, SQL, Spark',
        matchScore: 82,
        summary: 'Good alignment',
        matchingSkills: [
          { skill: 'Python', importance: 'High', evidence: 'Used in 3 production projects' },
          { skill: 'SQL', importance: 'High', evidence: 'Optimized complex relational queries' },
        ],
        missingSkills: [
          { skill: 'Apache Spark', importance: 'Medium', reason: 'Not mentioned in resume' },
        ],
        keywordMatch: {
          matchedKeywords: [{ keyword: 'Python', importance: 'High', reason: 'Found in experience' }],
          missingKeywords: [{ keyword: 'Spark', importance: 'Medium', reason: 'Missing from skills' }],
        },
        experienceMatch: { score: 85, assessment: 'Strong data foundation' },
        responsibilityMatch: { matched: [], gaps: [] },
        educationMatch: { score: 90, assessment: 'Relevant degree', gaps: [] },
        recommendations: [
          {
            title: 'Add Spark project experience',
            description: 'Include distributed data processing projects.',
            impact: 'High',
            category: 'Projects',
            suggestedAction: 'Detail PySpark pipelines in experience section.',
          },
        ],
        readinessLevel: 'Good Match',
        readinessSummary: 'Meets most criteria.',
      });

      expect(saved).toBeDefined();
      expect(saved.id).toBe('match-mock-doc-123');
      expect(saved.userId).toBe('test-user-match-123');
      expect(firestoreModule.setDoc).toHaveBeenCalled();
    });

    it('enforces ownership check on getJobMatch and rejects cross-user access', async () => {
      vi.mocked(firestoreModule.getDoc).mockResolvedValue({
        exists: () => true,
        id: 'foreign-match',
        data: () => ({
          userId: 'other-user-999',
          matchScore: 92,
        }),
      } as any);

      await expect(getJobMatch('foreign-match')).rejects.toThrow(JobMatchError);
    });

    it('deletes job match document when owner matches authenticated user', async () => {
      vi.mocked(firestoreModule.getDoc).mockResolvedValue({
        exists: () => true,
        id: 'my-match-1',
        data: () => ({
          userId: 'test-user-match-123',
          matchScore: 80,
        }),
      } as any);

      await deleteJobMatch('my-match-1');
      expect(firestoreModule.deleteDoc).toHaveBeenCalled();
    });
  });
});
