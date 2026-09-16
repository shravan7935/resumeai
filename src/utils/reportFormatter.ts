import { Analysis } from '../types';

export interface NormalizedReportData {
  id: string;
  resumeFileName: string;
  targetRole: string;
  experienceLevel: string;
  dateFormatted: string;
  isoDate: string;
  overallScore: number;
  grade: string;
  gradeLabel: string;
  atsScore: number;
  contentScore?: number;
  skillsScore?: number;
  experienceScore?: number;
  formattingScore?: number;
  keywordScore?: number;
  roleMatchScore?: number;
  summary: string;
  strengths: Array<{ title: string; description: string; impact?: string }>;
  weaknesses: Array<{ title: string; description: string; impact?: string; recommendation?: string }>;
  missingSkills: Array<{ skill: string; importance?: string; reason?: string }>;
  missingKeywords: Array<{ keyword: string; importance?: string; reason?: string }>;
  recommendations: Array<{
    title: string;
    description: string;
    impact?: string;
    category?: string;
    suggestedAction?: string;
  }>;
  jobReadiness: { level: string; summary: string };
  matchedSkills: string[];
  candidateName?: string;
}

/**
 * Normalizes timestamp or string date into human-readable format.
 */
export function formatReportDate(rawDate?: unknown): string {
  if (!rawDate) {
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date());
  }

  try {
    let dateObj: Date;
    if (typeof (rawDate as { toDate?: () => Date }).toDate === 'function') {
      dateObj = (rawDate as { toDate: () => Date }).toDate();
    } else if (typeof rawDate === 'number') {
      dateObj = new Date(rawDate);
    } else if (typeof rawDate === 'string') {
      dateObj = new Date(rawDate);
    } else {
      dateObj = new Date();
    }

    if (isNaN(dateObj.getTime())) {
      dateObj = new Date();
    }

    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(dateObj);
  } catch {
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date());
  }
}

/**
 * Calculates grade and label based on overall score.
 */
export function calculateGrade(score: number): { grade: string; label: string } {
  const safeScore = Math.max(0, Math.min(100, Math.round(score || 0)));
  if (safeScore >= 90) return { grade: 'A', label: 'Exceptional Profile' };
  if (safeScore >= 80) return { grade: 'A-', label: 'Highly Competitive' };
  if (safeScore >= 70) return { grade: 'B+', label: 'Solid Contender' };
  if (safeScore >= 60) return { grade: 'B', label: 'Above Average' };
  if (safeScore >= 50) return { grade: 'C', label: 'Action Needed' };
  return { grade: 'D', label: 'Requires Revisions' };
}

/**
 * Safely sanitizes a string for use in download filenames.
 * Strips path separators, control characters, and special symbols.
 */
export function sanitizeFilename(input: string, fallback = 'Resume'): string {
  if (!input || typeof input !== 'string') return fallback;
  const cleaned = input
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_\-]/g, '')
    .substring(0, 40);
  return cleaned || fallback;
}

/**
 * Intelligent text truncation utility.
 */
export function truncateText(text: string, maxLength: number): string {
  if (!text || typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.substring(0, maxLength - 3).trim() + '...';
}

/**
 * Normalizes an Analysis document into a consistent, validated data structure.
 * Gracefully handles missing fields, empty arrays, and varying data types.
 */
export function normalizeReportData(
  analysis: Partial<Analysis> | null | undefined,
  candidateName?: string
): NormalizedReportData {
  const safeAnalysis = analysis || {};

  const overallScore = Math.max(
    0,
    Math.min(100, Math.round(Number(safeAnalysis.overallScore) || 0))
  );
  const atsScore = Math.max(
    0,
    Math.min(100, Math.round(Number(safeAnalysis.atsScore) || overallScore))
  );

  const { grade, label: gradeLabel } = calculateGrade(overallScore);

  // Normalize strengths
  const strengths = Array.isArray(safeAnalysis.strengths)
    ? safeAnalysis.strengths
        .filter((s) => s && typeof s.title === 'string' && s.title.trim().length > 0)
        .map((s) => ({
          title: s.title.trim(),
          description: s.description?.trim() || '',
          impact: s.impact?.trim() || 'High',
        }))
    : [];

  // Normalize weaknesses
  const weaknesses = Array.isArray(safeAnalysis.weaknesses)
    ? safeAnalysis.weaknesses
        .filter((w) => w && typeof w.title === 'string' && w.title.trim().length > 0)
        .map((w) => ({
          title: w.title.trim(),
          description: w.description?.trim() || '',
          impact: w.impact?.trim() || 'High',
          recommendation: w.recommendation?.trim() || '',
        }))
    : [];

  // Normalize missing skills
  const missingSkills = Array.isArray(safeAnalysis.missingSkills)
    ? safeAnalysis.missingSkills
        .map((item) => {
          if (typeof item === 'string') {
            return { skill: item, importance: 'High', reason: 'Commonly required for target role' };
          }
          if (item && typeof item.skill === 'string') {
            return {
              skill: item.skill.trim(),
              importance: item.importance?.trim() || 'High',
              reason: item.reason?.trim() || 'Recommended for target role alignment',
            };
          }
          return null;
        })
        .filter((item): item is { skill: string; importance: string; reason: string } => item !== null)
    : [];

  // Normalize missing keywords
  const missingKeywords = Array.isArray(safeAnalysis.missingKeywords)
    ? safeAnalysis.missingKeywords
        .map((item) => {
          if (typeof item === 'string') {
            return { keyword: item, importance: 'High', reason: 'High-frequency screening keyword' };
          }
          if (item && typeof item.keyword === 'string') {
            return {
              keyword: item.keyword.trim(),
              importance: item.importance?.trim() || 'High',
              reason: item.reason?.trim() || 'Found in role requirements',
            };
          }
          return null;
        })
        .filter((item): item is { keyword: string; importance: string; reason: string } => item !== null)
    : [];

  // Normalize recommendations
  const recommendations = Array.isArray(safeAnalysis.recommendations)
    ? safeAnalysis.recommendations
        .filter((r) => r && typeof r.title === 'string' && r.title.trim().length > 0)
        .map((r) => ({
          title: r.title.trim(),
          description: r.description?.trim() || '',
          impact: r.impact?.trim() || 'Medium',
          category: r.category?.trim() || 'Resume Optimization',
          suggestedAction: r.suggestedAction?.trim() || '',
        }))
    : [];

  // Normalize matched skills
  const matchedSkills = Array.isArray(safeAnalysis.matchedSkills)
    ? safeAnalysis.matchedSkills
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
    : [];

  // Job readiness
  const jobReadiness = {
    level: safeAnalysis.jobReadiness?.level?.trim() || (overallScore >= 70 ? 'Interview Ready' : 'Optimization Recommended'),
    summary: safeAnalysis.jobReadiness?.summary?.trim() || (overallScore >= 70 ? 'Your resume demonstrates solid alignment with core job screening criteria.' : 'Key revisions in keywords and technical achievements will substantially increase recruiter response.'),
  };

  return {
    id: safeAnalysis.id || 'analysis-report',
    resumeFileName: safeAnalysis.resumeFileName?.trim() || 'Uploaded Resume',
    targetRole: safeAnalysis.targetRole?.trim() || 'Target Professional Role',
    experienceLevel: safeAnalysis.experienceLevel?.trim() || 'Mid Level',
    dateFormatted: formatReportDate(safeAnalysis.createdAt),
    isoDate: new Date().toISOString(),
    overallScore,
    grade,
    gradeLabel,
    atsScore,
    contentScore: safeAnalysis.contentScore !== undefined ? Math.round(safeAnalysis.contentScore) : undefined,
    skillsScore: safeAnalysis.skillsScore !== undefined ? Math.round(safeAnalysis.skillsScore) : undefined,
    experienceScore: safeAnalysis.experienceScore !== undefined ? Math.round(safeAnalysis.experienceScore) : undefined,
    formattingScore: safeAnalysis.formattingScore !== undefined ? Math.round(safeAnalysis.formattingScore) : undefined,
    keywordScore: safeAnalysis.keywordScore !== undefined ? Math.round(safeAnalysis.keywordScore) : undefined,
    roleMatchScore: safeAnalysis.roleMatchScore !== undefined ? Math.round(safeAnalysis.roleMatchScore) : undefined,
    summary: safeAnalysis.summary?.trim() || 'Comprehensive resume screening analysis based on applicant tracking system criteria and industry recruiting standards.',
    strengths,
    weaknesses,
    missingSkills,
    missingKeywords,
    recommendations,
    jobReadiness,
    matchedSkills,
    candidateName: candidateName?.trim(),
  };
}
