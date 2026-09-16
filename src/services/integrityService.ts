import { collection, getDocs, query, where } from 'firebase/firestore';
import { auth } from '../lib/firebase/auth';
import { db } from '../lib/firebase/firestore';
import { Analysis, Resume, AnalysisStatus, JobMatchResult } from '../types';

export interface IntegrityIssue {
  type:
    | 'MISMATCHED_USER'
    | 'ORPHAN_RESUME'
    | 'INVALID_STATUS'
    | 'INVALID_SCORE'
    | 'MISSING_FIELD'
    | 'UNAUTHORIZED_STORAGE_PATH';
  severity: 'error' | 'warning';
  recordId: string;
  collection: 'resumes' | 'analyses' | 'jobMatches';
  message: string;
}

export interface IntegrityReport {
  timestamp: string;
  userId: string;
  checkedResumes: number;
  checkedAnalyses: number;
  checkedJobMatches: number;
  valid: boolean;
  issues: IntegrityIssue[];
}

const VALID_STATUSES: AnalysisStatus[] = ['pending', 'processing', 'completed', 'failed'];

/**
 * Diagnostic utility for verifying Resume-Analysis lifecycle and data consistency.
 * Validates ownership, foreign key relationships, score ranges, and status states safely
 * without printing or exposing private resume text.
 */
export async function checkDataIntegrity(): Promise<IntegrityReport> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to run integrity check.');
  }

  const userId = currentUser.uid;
  const issues: IntegrityIssue[] = [];

  // 1. Fetch user's resumes
  const resumesQuery = query(collection(db, 'resumes'), where('userId', '==', userId));
  const resumeSnap = await getDocs(resumesQuery);
  const resumeMap = new Map<string, Resume>();

  resumeSnap.forEach((docSnap) => {
    const data = docSnap.data() as Resume;
    const resume: Resume = { ...data, id: docSnap.id };
    resumeMap.set(docSnap.id, resume);

    // Verify storage path ownership
    if (resume.storagePath && !resume.storagePath.startsWith(`users/${userId}/resumes/`)) {
      issues.push({
        type: 'UNAUTHORIZED_STORAGE_PATH',
        severity: 'error',
        recordId: resume.id,
        collection: 'resumes',
        message: 'Resume storagePath does not follow isolated user directory structure.',
      });
    }

    // Verify required fields
    if (!resume.fileName || !resume.targetRole || !resume.experienceLevel) {
      issues.push({
        type: 'MISSING_FIELD',
        severity: 'error',
        recordId: resume.id,
        collection: 'resumes',
        message: 'Resume document is missing required metadata fields.',
      });
    }
  });

  // 2. Fetch user's analyses
  const analysesQuery = query(collection(db, 'analyses'), where('userId', '==', userId));
  const analysisSnap = await getDocs(analysesQuery);
  let checkedAnalysesCount = 0;

  analysisSnap.forEach((docSnap) => {
    checkedAnalysesCount++;
    const analysis = docSnap.data() as Analysis;
    const analysisId = docSnap.id;

    // Check user ownership match
    if (analysis.userId !== userId) {
      issues.push({
        type: 'MISMATCHED_USER',
        severity: 'error',
        recordId: analysisId,
        collection: 'analyses',
        message: 'Analysis record userId does not match authenticated user.',
      });
    }

    // Check resume reference if specified
    if (analysis.resumeId) {
      const referencedResume = resumeMap.get(analysis.resumeId);
      if (!referencedResume) {
        issues.push({
          type: 'ORPHAN_RESUME',
          severity: 'warning',
          recordId: analysisId,
          collection: 'analyses',
          message: 'Analysis references a resumeId that is no longer in active resumes.',
        });
      } else if (referencedResume.userId !== userId) {
        issues.push({
          type: 'MISMATCHED_USER',
          severity: 'error',
          recordId: analysisId,
          collection: 'analyses',
          message: 'Analysis references a resume belonging to a different user.',
        });
      }
    }

    // Check score boundaries
    const scoresToCheck = [
      { name: 'overallScore', value: analysis.overallScore },
      { name: 'atsScore', value: analysis.atsScore },
      { name: 'contentScore', value: analysis.contentScore },
      { name: 'skillsScore', value: analysis.skillsScore },
      { name: 'experienceScore', value: analysis.experienceScore },
      { name: 'formattingScore', value: analysis.formattingScore },
    ];

    scoresToCheck.forEach(({ name, value }) => {
      if (value !== undefined && (typeof value !== 'number' || isNaN(value) || value < 0 || value > 100)) {
        issues.push({
          type: 'INVALID_SCORE',
          severity: 'error',
          recordId: analysisId,
          collection: 'analyses',
          message: `Field ${name} contains invalid score value: ${value}`,
        });
      }
    });

    // Check status value
    if (!VALID_STATUSES.includes(analysis.status)) {
      issues.push({
        type: 'INVALID_STATUS',
        severity: 'error',
        recordId: analysisId,
        collection: 'analyses',
        message: `Analysis has unrecognized status: "${analysis.status}"`,
      });
    }

    // Check snapshot fields
    if (!analysis.resumeFileName || !analysis.targetRole || !analysis.experienceLevel) {
      issues.push({
        type: 'MISSING_FIELD',
        severity: 'warning',
        recordId: analysisId,
        collection: 'analyses',
        message: 'Analysis is missing one or more snapshot fields (resumeFileName, targetRole, experienceLevel).',
      });
    }
  });

  // 3. Fetch user's job matches
  const jobMatchesQuery = query(collection(db, 'jobMatches'), where('userId', '==', userId));
  const jobMatchSnap = await getDocs(jobMatchesQuery);
  let checkedJobMatchesCount = 0;

  jobMatchSnap.forEach((docSnap) => {
    checkedJobMatchesCount++;
    const match = docSnap.data() as JobMatchResult;
    const matchId = docSnap.id;

    if (match.userId !== userId) {
      issues.push({
        type: 'MISMATCHED_USER',
        severity: 'error',
        recordId: matchId,
        collection: 'jobMatches',
        message: 'Job match record userId does not match authenticated user.',
      });
    }

    if (match.resumeId) {
      const referencedResume = resumeMap.get(match.resumeId);
      if (!referencedResume) {
        issues.push({
          type: 'ORPHAN_RESUME',
          severity: 'warning',
          recordId: matchId,
          collection: 'jobMatches',
          message: 'Job match references a resumeId that is no longer in active resumes.',
        });
      }
    }

    if (
      match.matchScore === undefined ||
      typeof match.matchScore !== 'number' ||
      isNaN(match.matchScore) ||
      match.matchScore < 0 ||
      match.matchScore > 100
    ) {
      issues.push({
        type: 'INVALID_SCORE',
        severity: 'error',
        recordId: matchId,
        collection: 'jobMatches',
        message: `Job match contains invalid matchScore value: ${match.matchScore}`,
      });
    }
  });

  const report: IntegrityReport = {
    timestamp: new Date().toISOString(),
    userId,
    checkedResumes: resumeMap.size,
    checkedAnalyses: checkedAnalysesCount,
    checkedJobMatches: checkedJobMatchesCount,
    valid: issues.filter((i) => i.severity === 'error').length === 0,
    issues,
  };

  return report;
}
