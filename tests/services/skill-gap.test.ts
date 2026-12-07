import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateSkillGapAnalysis,
  normalizeSkillGapResult,
  updateRoadmapProgress,
  exportSkillRoadmapMarkdown,
  SkillGapError,
} from '../../src/services/skillGapService';
import {
  calculateJobApplicationStats,
  filterAndSortJobApplications,
} from '../../src/services/jobApplicationService';
import { auth } from '../../src/lib/firebase/auth';
import * as firestoreModule from 'firebase/firestore';
import { SkillGapResult, JobApplication } from '../../src/types';

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: { currentUser: null },
}));

vi.mock('../../src/lib/firebase/firestore', () => ({
  db: {},
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn(() => ({ id: 'mock-doc-id' })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  serverTimestamp: vi.fn(),
}));

describe('Skill Gap & Job Tracker Services', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (auth as any).currentUser = {
      uid: 'user-sg-123',
      getIdToken: vi.fn().mockResolvedValue('valid-token'),
    };
  });

  describe('generateSkillGapAnalysis', () => {
    it('throws error when user is unauthenticated', async () => {
      (auth as any).currentUser = null;
      await expect(
        generateSkillGapAnalysis({
          resumeId: 'res-1',
          targetRole: 'Frontend Developer',
          resumeText: 'Valid resume text with sufficient length',
        })
      ).rejects.toThrow('Please sign in to analyze skill gaps.');
    });

    it('throws error when resumeId or resumeText is missing', async () => {
      await expect(
        generateSkillGapAnalysis({
          resumeId: '',
          targetRole: 'Dev',
          resumeText: 'Some resume text',
        })
      ).rejects.toThrow('Please select a resume.');

      await expect(
        generateSkillGapAnalysis({
          resumeId: 'res-1',
          targetRole: 'Dev',
          resumeText: '',
        })
      ).rejects.toThrow('Resume text is required');
    });

    it('returns structured roadmap data on successful API response', async () => {
      const mockResult: SkillGapResult = {
        resumeId: 'res-1',
        resumeFileName: 'my_resume.pdf',
        targetRole: 'Frontend Developer',
        jobDescriptionProvided: false,
        readiness: {
          totalIdentifiedSkills: 5,
          matchedSkillsCount: 3,
          partialSkillsCount: 1,
          missingSkillsCount: 1,
          readinessScore: 70,
          readinessLevel: 'Good Match',
          calculationFormula: '(Matched + Partial * 0.5) / Total * 100',
          summaryText: 'Good match with high potential',
          highPriorityGaps: ['TypeScript'],
        },
        matchedSkills: [],
        partiallyMatchedSkills: [],
        missingSkills: [],
        roadmapStages: [
          {
            stageNumber: 1,
            title: 'Fundamentals',
            description: 'Core gaps',
            estimatedDuration: '2 weeks',
            items: [
              {
                id: 'item-1',
                skill: 'TypeScript',
                priority: 'High',
                estimatedDuration: '1 week',
                keyObjectives: ['Master types'],
                practicalExercises: ['Exercise 1'],
                projectTask: 'Project 1',
                completionCriteria: 'Passes lint',
                resources: [{ title: 'TS Docs', type: 'Documentation', description: 'Official docs' }],
                status: 'not_started',
              },
            ],
          },
        ],
      };

      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: mockResult }),
        })
      );

      const result = await generateSkillGapAnalysis({
        resumeId: 'res-1',
        targetRole: 'Frontend Developer',
        resumeText: 'Sufficient resume text for analysis',
      });

      expect(result.targetRole).toBe('Frontend Developer');
      expect(result.readiness.readinessScore).toBe(70);
      expect(result.roadmapStages).toHaveLength(1);
    });

    it('handles API error responses gracefully and throws SkillGapError', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue({
          ok: false,
          status: 429,
          json: async () => ({
            success: false,
            error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many requests' },
          }),
        })
      );

      await expect(
        generateSkillGapAnalysis({
          resumeId: 'res-1',
          targetRole: 'Frontend Developer',
          resumeText: 'Sufficient resume text for analysis',
        })
      ).rejects.toThrow(SkillGapError);
    });
  });

  describe('updateRoadmapProgress Calculation', () => {
    it('accurately computes progress percentage', async () => {
      const mockRoadmap = {
        id: 'roadmap-1',
        userId: 'user-sg-123',
        completedItemIds: [],
        roadmapStages: [
          {
            stageNumber: 1,
            title: 'Stage 1',
            items: [{ id: 'item-1' }, { id: 'item-2' }],
          },
          {
            stageNumber: 2,
            title: 'Stage 2',
            items: [{ id: 'item-3' }, { id: 'item-4' }],
          },
        ],
      };

      vi.mocked(firestoreModule.getDoc).mockResolvedValue({
        exists: () => true,
        data: () => mockRoadmap,
      } as any);
      vi.mocked(firestoreModule.updateDoc).mockResolvedValue(undefined as any);

      // 2 completed items out of 4 total = 50%
      const result = await updateRoadmapProgress('roadmap-1', ['item-1', 'item-2']);
      expect(result.progressPercentage).toBe(50);
      expect(firestoreModule.updateDoc).toHaveBeenCalled();

      // 4 out of 4 = 100%
      const full = await updateRoadmapProgress('roadmap-1', ['item-1', 'item-2', 'item-3', 'item-4']);
      expect(full.progressPercentage).toBe(100);
    });
  });

  describe('exportSkillRoadmapMarkdown Generator', () => {
    it('creates formatted Markdown containing readiness scores and roadmap stages', () => {
      const mockResult: SkillGapResult = {
        resumeId: 'res-1',
        resumeFileName: 'test.pdf',
        targetRole: 'Backend Engineer',
        jobDescriptionProvided: false,
        readiness: {
          totalIdentifiedSkills: 4,
          matchedSkillsCount: 2,
          partialSkillsCount: 1,
          missingSkillsCount: 1,
          readinessScore: 63,
          readinessLevel: 'Good Match',
          calculationFormula: '(2 + 0.5) / 4',
          summaryText: 'Promising candidate',
          highPriorityGaps: ['Docker'],
        },
        matchedSkills: [
          {
            skill: 'Node.js',
            status: 'matched',
            importance: 'High',
            whyItMatters: 'Backend runtime',
            suggestedAction: 'Keep sharp',
            resumeEvidence: 'Built REST APIs',
          },
        ],
        partiallyMatchedSkills: [],
        missingSkills: [
          {
            skill: 'Docker',
            status: 'missing',
            importance: 'High',
            whyItMatters: 'Containerization',
            suggestedAction: 'Learn Dockerfiles',
          },
        ],
        roadmapStages: [
          {
            stageNumber: 1,
            title: 'Containerization Basics',
            description: 'Docker fundamentals',
            estimatedDuration: '1 week',
            items: [
              {
                id: 'item-1',
                skill: 'Docker',
                priority: 'High',
                estimatedDuration: '1 week',
                keyObjectives: ['Build images', 'Compose services'],
                practicalExercises: ['Dockerize Node app'],
                projectTask: 'Deploy multi-container app',
                completionCriteria: 'Runs with docker compose up',
                resources: [{ title: 'Docker Get Started', type: 'Documentation', description: 'Docs' }],
                status: 'not_started',
              },
            ],
          },
        ],
      };

      const md = exportSkillRoadmapMarkdown(mockResult);
      expect(md).toContain('# Skill Gap Analysis & Personalized Learning Roadmap');
      expect(md).toContain('Backend Engineer');
      expect(md).toContain('63%');
      expect(md).toContain('Docker');
    });
  });

  describe('Job Tracker Aggregations & Filtering', () => {
    const sampleApps: JobApplication[] = [
      {
        id: 'app-1',
        userId: 'u1',
        company: 'Google',
        jobTitle: 'Software Engineer',
        status: 'applied',
        workArrangement: 'remote',
        dateApplied: '2026-10-01',
      },
      {
        id: 'app-2',
        userId: 'u1',
        company: 'Microsoft',
        jobTitle: 'Cloud Architect',
        status: 'interview',
        workArrangement: 'hybrid',
        dateApplied: '2026-10-05',
        interviewDate: '2026-10-25T10:00',
      },
      {
        id: 'app-3',
        userId: 'u1',
        company: 'Amazon',
        jobTitle: 'Frontend Engineer',
        status: 'offer',
        workArrangement: 'onsite',
        dateApplied: '2026-09-15',
      },
      {
        id: 'app-4',
        userId: 'u1',
        company: 'Meta',
        jobTitle: 'Data Engineer',
        status: 'rejected',
        workArrangement: 'remote',
        dateApplied: '2026-09-20',
      },
    ];

    it('calculates accurate application statistics across all stages', () => {
      const stats = calculateJobApplicationStats(sampleApps);
      expect(stats.total).toBe(4);
      expect(stats.applied).toBe(1);
      expect(stats.interview).toBe(1);
      expect(stats.inProgress).toBe(1); // interview counts as inProgress
      expect(stats.offer).toBe(1);
      expect(stats.rejected).toBe(1);
    });

    it('filters correctly by status and work arrangement', () => {
      const remoteOnly = filterAndSortJobApplications(sampleApps, {
        workArrangement: 'remote',
      });
      expect(remoteOnly).toHaveLength(2);
      expect(remoteOnly.every((a) => a.workArrangement === 'remote')).toBe(true);

      const offerOnly = filterAndSortJobApplications(sampleApps, {
        status: 'offer',
      });
      expect(offerOnly).toHaveLength(1);
      expect(offerOnly[0].company).toBe('Amazon');
    });

    it('filters by search query matching company or job title', () => {
      const searchMeta = filterAndSortJobApplications(sampleApps, {
        searchQuery: 'meta',
      });
      expect(searchMeta).toHaveLength(1);
      expect(searchMeta[0].company).toBe('Meta');

      const searchArchitect = filterAndSortJobApplications(sampleApps, {
        searchQuery: 'Architect',
      });
      expect(searchArchitect).toHaveLength(1);
      expect(searchArchitect[0].company).toBe('Microsoft');
    });

    it('sorts applications alphabetically by company name', () => {
      const sorted = filterAndSortJobApplications(sampleApps, {
        sortBy: 'company_asc',
      });
      expect(sorted[0].company).toBe('Amazon');
      expect(sorted[1].company).toBe('Google');
      expect(sorted[2].company).toBe('Meta');
      expect(sorted[3].company).toBe('Microsoft');
    });

    it('normalizes partial SkillGapResult payloads with missing nested arrays safely', () => {
      const partial = {
        resumeId: 'res-1',
        resumeFileName: 'functionalsample.pdf',
        targetRole: 'Software Engineer',
        jobDescriptionProvided: false,
        readiness: {
          readinessScore: 55,
        },
        roadmapStages: [{ stageNumber: 1, title: 'Stage 1', description: '', estimatedDuration: '1w' }],
      } as unknown as SkillGapResult;

      const normalized = normalizeSkillGapResult(partial);
      expect(normalized.matchedSkills).toEqual([]);
      expect(normalized.partiallyMatchedSkills).toEqual([]);
      expect(normalized.missingSkills).toEqual([]);
      expect(normalized.readiness.highPriorityGaps).toEqual([]);
      expect(normalized.roadmapStages[0].items).toEqual([]);
    });
  });
});
