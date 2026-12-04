import { describe, it, expect, vi } from 'vitest';
import {
  calculateComparison,
  loadAndCompareAnalyses,
} from '../../src/services/analysisComparisonService';
import { Analysis } from '../../src/types';
import * as analysisServiceModule from '../../src/services/analysisService';

describe('Analysis Comparison Engine', () => {
  const baseBeforeAnalysis: Analysis = {
    id: 'analysis-before-1',
    userId: 'user-test-1',
    resumeFileName: 'Resume_v1.pdf',
    targetRole: 'Full Stack Engineer',
    experienceLevel: 'Fresher',
    overallScore: 65,
    atsScore: 60,
    contentScore: 70,
    skillsScore: 65,
    experienceScore: 60,
    formattingScore: 65,
    keywordScore: 60,
    roleMatchScore: 65,
    summary: 'First draft resume.',
    matchedSkills: ['JavaScript', 'HTML5', 'CSS3'],
    missingSkills: [
      { skill: 'TypeScript', importance: 'High', reason: 'Required for type safety' },
      { skill: 'Docker', importance: 'Medium', reason: 'Deployment containerization' },
    ],
    missingKeywords: [
      { keyword: 'CI/CD', importance: 'High', reason: 'Modern automated deployment workflow' },
      { keyword: 'REST APIs', importance: 'High', reason: 'Standard communication protocol' },
    ],
    strengths: [
      { title: 'Clean contact info', description: 'Header is legible', impact: 'High' },
    ],
    weaknesses: [
      {
        title: 'Missing quantifiable metrics',
        description: 'Bullet points are passive',
        impact: 'High',
        recommendation: 'Add metrics such as % increase or user numbers.',
      },
      {
        title: 'No TypeScript mentioned',
        description: 'Essential for modern frontend',
        impact: 'Medium',
        recommendation: 'Highlight TypeScript projects and typing skills.',
      },
    ],
    recommendations: [],
    jobReadiness: { level: 'Developing', summary: 'Foundational profile' },
    status: 'completed',
    createdAt: '2026-03-01T10:00:00Z',
    updatedAt: '2026-03-01T10:00:00Z',
  };

  const baseAfterAnalysis: Analysis = {
    id: 'analysis-after-2',
    userId: 'user-test-1',
    resumeFileName: 'Resume_v2_Polished.pdf',
    targetRole: 'Full Stack Engineer',
    experienceLevel: 'Fresher',
    overallScore: 88,
    atsScore: 85,
    contentScore: 88,
    skillsScore: 90,
    experienceScore: 85,
    formattingScore: 90,
    keywordScore: 88,
    roleMatchScore: 88,
    summary: 'Optimized high-impact resume.',
    matchedSkills: ['JavaScript', 'HTML5', 'CSS3', 'TypeScript', 'Docker', 'REST APIs'],
    missingSkills: [],
    missingKeywords: [
      { keyword: 'Kubernetes', importance: 'Low', reason: 'Bonus orchestration knowledge' },
    ],
    strengths: [
      { title: 'Clean contact info', description: 'Header is legible', impact: 'High' },
      { title: 'Impactful action verbs', description: 'Quantified metrics on 80% of bullets', impact: 'High' },
    ],
    weaknesses: [],
    recommendations: [],
    jobReadiness: { level: 'Strong Match', summary: 'Highly competitive candidate' },
    status: 'completed',
    createdAt: '2026-03-15T10:00:00Z',
    updatedAt: '2026-03-15T10:00:00Z',
  };

  describe('calculateComparison', () => {
    it('accurately calculates overall score delta and identifies improvement', () => {
      const comparison = calculateComparison(baseBeforeAnalysis, baseAfterAnalysis);

      expect(comparison.overallScoreDelta.before).toBe(65);
      expect(comparison.overallScoreDelta.after).toBe(88);
      expect(comparison.overallScoreDelta.delta).toBe(23);
      expect(comparison.overallScoreDelta.direction).toBe('improved');

      expect(comparison.atsScoreDelta.before).toBe(60);
      expect(comparison.atsScoreDelta.after).toBe(85);
      expect(comparison.atsScoreDelta.delta).toBe(25);
      expect(comparison.atsScoreDelta.direction).toBe('improved');
    });

    it('identifies subscore improvements across all diagnostic categories', () => {
      const comparison = calculateComparison(baseBeforeAnalysis, baseAfterAnalysis);

      const skillsSub = comparison.subscoreDeltas.find((s) => s.key === 'skillsScore');
      expect(skillsSub).toBeDefined();
      expect(skillsSub?.delta).toBe(25);
      expect(skillsSub?.direction).toBe('improved');

      const formatSub = comparison.subscoreDeltas.find((s) => s.key === 'formattingScore');
      expect(formatSub).toBeDefined();
      expect(formatSub?.delta).toBe(25);
      expect(formatSub?.direction).toBe('improved');
    });

    it('identifies resolved skills and newly acquired skills', () => {
      const comparison = calculateComparison(baseBeforeAnalysis, baseAfterAnalysis);

      // TypeScript and Docker were missing in Before, and now matched in After
      expect(comparison.skillsDiff.resolvedSkills).toContain('TypeScript');
      expect(comparison.skillsDiff.resolvedSkills).toContain('Docker');
      expect(comparison.skillsDiff.newlyMatchedSkills).toContain('REST APIs');
    });

    it('identifies resolved weaknesses and retained strengths', () => {
      const comparison = calculateComparison(baseBeforeAnalysis, baseAfterAnalysis);

      expect(comparison.strengthsWeaknessesDiff.resolvedWeaknesses.length).toBe(2);
      expect(comparison.strengthsWeaknessesDiff.retainedStrengths.length).toBe(1);
      expect(comparison.strengthsWeaknessesDiff.newStrengths.length).toBe(1);
    });

    it('correctly reports decline if revision has lower scores', () => {
      const comparison = calculateComparison(baseAfterAnalysis, baseBeforeAnalysis);

      expect(comparison.overallScoreDelta.delta).toBe(-23);
      expect(comparison.overallScoreDelta.direction).toBe('declined');
    });

    it('rejects comparing identical analysis records via loadAndCompareAnalyses', async () => {
      await expect(
        loadAndCompareAnalyses('analysis-before-1', 'analysis-before-1')
      ).rejects.toThrow('Please select two distinct resume analyses');
    });
  });

  describe('loadAndCompareAnalyses', () => {
    it('retrieves both records via getAnalysis and calculates diff', async () => {
      vi.spyOn(analysisServiceModule, 'getAnalysis').mockImplementation(async (id: string) => {
        if (id === 'analysis-before-1') return baseBeforeAnalysis;
        if (id === 'analysis-after-2') return baseAfterAnalysis;
        return null;
      });

      const result = await loadAndCompareAnalyses('analysis-before-1', 'analysis-after-2');
      expect(result).toBeDefined();
      expect(result.before.id).toBe('analysis-before-1');
      expect(result.after.id).toBe('analysis-after-2');
      expect(result.overallScoreDelta.delta).toBe(23);
    });

    it('throws when one or both analyses cannot be found', async () => {
      vi.spyOn(analysisServiceModule, 'getAnalysis').mockResolvedValue(null);

      await expect(
        loadAndCompareAnalyses('non-existent-1', 'non-existent-2')
      ).rejects.toThrow('not found');
    });
  });
});
