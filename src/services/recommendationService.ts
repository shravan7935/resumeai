import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { auth } from '../lib/firebase/auth';
import { buildApiUrl } from '../lib/api/client';
import { db } from '../lib/firebase/firestore';
import { logFirestoreDiagnostic, withErrorCause } from '../lib/firebase/errors';
import {
  Analysis,
  RecommendationAction,
  RecommendationPriority,
  RecommendationEffort,
  RecommendationStatus,
  BulletRewriteRequest,
  BulletRewriteResult,
} from '../types';
import { getUserAnalyses } from './analysisService';

export class RecommendationError extends Error {
  constructor(message: string, public statusCode?: number) {
    super(message);
    this.name = 'RecommendationError';
  }
}

/**
 * Retrieves the user's latest completed resume analysis report.
 * Returns null if no completed analysis exists.
 */
export async function getLatestCompletedAnalysis(): Promise<Analysis | null> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return null;
  }

  try {
    const analyses = await getUserAnalyses(10);
    const completed = analyses.find((a) => a.status === 'completed');
    return completed || null;
  } catch (err) {
    console.error('Error retrieving latest completed analysis:', err);
    return null;
  }
}

/**
 * Retrieves all recommendation actions for a specific analysis belonging to the current user.
 * If no actions exist yet, generates and persists personalized actions based on the analysis.
 */
export async function getRecommendationActions(
  analysis: Analysis
): Promise<RecommendationAction[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new RecommendationError('Authentication required to access recommendations.', 401);
  }

  if (!analysis || !analysis.id) {
    return [];
  }

  try {
    const actionsRef = collection(db, 'recommendationActions');
    const q = query(
      actionsRef,
      where('userId', '==', currentUser.uid),
      where('analysisId', '==', analysis.id)
    );

    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      const actions: RecommendationAction[] = [];
      snapshot.forEach((docSnap) => {
        actions.push({
          ...(docSnap.data() as RecommendationAction),
          id: docSnap.id,
        });
      });

      // Sort actions by priority (High -> Medium -> Low) and status (not_started first)
      return sortActions(actions);
    }

    // Initialize from analysis data if no actions exist yet
    return await initializeRecommendationActions(analysis);
  } catch (err) {
    const classified = logFirestoreDiagnostic('RecommendationService.getRecommendationActions', err);
    throw withErrorCause(
      new RecommendationError(classified.userMessage, classified.httpStatus),
      err
    );
  }
}

/**
 * Transforms an analysis report into a prioritized set of actionable fix checklist items
 * and persists them into the `recommendationActions` Firestore collection.
 */
export async function initializeRecommendationActions(
  analysis: Analysis
): Promise<RecommendationAction[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new RecommendationError('Authentication required.', 401);
  }

  const generatedActions: Omit<RecommendationAction, 'id'>[] = [];

  // 1. Process explicit recommendations from the analysis report
  if (Array.isArray(analysis.recommendations)) {
    analysis.recommendations.forEach((rec, idx) => {
      if (!rec || !rec.title) return;

      const titleLower = (rec.title + ' ' + (rec.category || '')).toLowerCase();

      // Determine priority based on category and score severity
      let priority: RecommendationPriority = 'Medium';
      if (
        titleLower.includes('ats') ||
        titleLower.includes('contact') ||
        titleLower.includes('header') ||
        (analysis.atsScore && analysis.atsScore < 65) ||
        (analysis.overallScore && analysis.overallScore < 60)
      ) {
        priority = idx === 0 ? 'High' : 'Medium';
      } else if (titleLower.includes('format') || titleLower.includes('style') || titleLower.includes('font')) {
        priority = 'Low';
      }

      // Determine effort
      let effort: RecommendationEffort = 'High Effort';
      if (
        titleLower.includes('keyword') ||
        titleLower.includes('verb') ||
        titleLower.includes('heading') ||
        titleLower.includes('date') ||
        titleLower.includes('format') ||
        titleLower.includes('skill')
      ) {
        effort = 'Quick Win';
      }

      generatedActions.push({
        userId: currentUser.uid,
        analysisId: analysis.id,
        title: rec.title,
        category: rec.category || 'ATS Optimization',
        priority,
        effort,
        problem: rec.description || 'Areas for improvement detected in this section of your resume.',
        whyItMatters:
          rec.impact ||
          'Addressing this directly boosts ATS machine-readability and candidate evaluation scores.',
        suggestedAction:
          rec.suggestedAction || 'Review and update this section to align with industry recruiting standards.',
        status: 'not_started',
      });
    });
  }

  // 2. Add Quick Win for missing keywords if detected
  if (Array.isArray(analysis.missingKeywords) && analysis.missingKeywords.length > 0) {
    const topKeywords = analysis.missingKeywords.slice(0, 4).map((k) => k.keyword).join(', ');
    generatedActions.push({
      userId: currentUser.uid,
      analysisId: analysis.id,
      title: 'Integrate critical role keywords into experience bullets',
      category: 'Keywords',
      priority: 'High',
      effort: 'Quick Win',
      problem: `Your resume is missing key industry terms expected for ${analysis.targetRole}: ${topKeywords}.`,
      whyItMatters:
        'ATS scanners filter candidate resumes by comparing keyword frequency and context against the target job profile.',
      suggestedAction: `Seamlessly incorporate missing terms (${topKeywords}) into descriptions of relevant tools, frameworks, and projects you have worked on.`,
      status: 'not_started',
    });
  }

  // 3. Add Quick Win for missing skills if detected
  if (Array.isArray(analysis.missingSkills) && analysis.missingSkills.length > 0) {
    const topSkills = analysis.missingSkills.slice(0, 3).map((s) => s.skill).join(', ');
    generatedActions.push({
      userId: currentUser.uid,
      analysisId: analysis.id,
      title: 'Highlight core technical skills in a dedicated Skills section',
      category: 'Skills',
      priority: 'Medium',
      effort: 'Quick Win',
      problem: `Recognized competencies for ${analysis.targetRole} (${topSkills}) were not explicitly found in standard headings.`,
      whyItMatters:
        'Technical recruiters scan for a standard "Skills" or "Technologies" section in the first 6 seconds of resume review.',
      suggestedAction: `Add a clean, comma-delimited Technical Skills section near the top or bottom of your resume listing ${topSkills} and related technologies.`,
      status: 'not_started',
    });
  }

  // 4. Add High Effort action for experience impact if content score or weaknesses warrant it
  if (
    (analysis.contentScore && analysis.contentScore < 75) ||
    (Array.isArray(analysis.weaknesses) && analysis.weaknesses.some((w) => w.title.toLowerCase().includes('impact') || w.title.toLowerCase().includes('metric')))
  ) {
    generatedActions.push({
      userId: currentUser.uid,
      analysisId: analysis.id,
      title: 'Quantify project accomplishments using the XYZ formula',
      category: 'Experience',
      priority: 'High',
      effort: 'High Effort',
      problem: 'Several experience bullet points describe tasks performed rather than measurable business outcomes.',
      whyItMatters:
        'Hiring managers look for evidence of results (e.g. latency reduced, users served, features delivered) to gauge seniority.',
      suggestedAction:
        'Use the Interactive Bullet Point Rewriter below to restructure your bullets: "Accomplished [X], measured by [Y], by doing [Z]".',
      status: 'not_started',
    });
  }

  // 5. Ensure we have at least 3 varied actions if analysis had sparse recommendations
  if (generatedActions.length === 0) {
    generatedActions.push({
      userId: currentUser.uid,
      analysisId: analysis.id,
      title: 'Verify single-column ATS typography and margins',
      category: 'Formatting',
      priority: 'Medium',
      effort: 'Quick Win',
      problem: 'Formatting consistency check recommended for automated parsing.',
      whyItMatters: 'Tables, graphics, and multi-column layouts frequently cause text parsing errors in older ATS systems.',
      suggestedAction: 'Ensure standard 0.5" to 1" margins and standard web-safe typography (e.g. Calibri, Arial, Helvetica).',
      status: 'not_started',
    });
  }

  // Persist all generated actions into Firestore with unique IDs
  const savedActions: RecommendationAction[] = [];
  const actionsRef = collection(db, 'recommendationActions');

  for (let i = 0; i < generatedActions.length; i++) {
    const act = generatedActions[i];
    const newDocRef = doc(actionsRef);
    const actionData: RecommendationAction = {
      ...act,
      id: newDocRef.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(newDocRef, actionData);
    savedActions.push(actionData);
  }

  return sortActions(savedActions);
}

/**
 * Updates the completion status of a recommendation action in Firestore.
 */
export async function updateRecommendationStatus(
  actionId: string,
  newStatus: RecommendationStatus
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new RecommendationError('Authentication required to update action status.', 401);
  }

  if (!actionId || typeof actionId !== 'string') {
    throw new RecommendationError('Invalid action ID.');
  }

  if (newStatus !== 'completed' && newStatus !== 'not_started') {
    throw new RecommendationError('Invalid status value.');
  }

  try {
    const actionDocRef = doc(db, 'recommendationActions', actionId);
    await updateDoc(actionDocRef, {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    const classified = logFirestoreDiagnostic('RecommendationService.updateRecommendationStatus', err);
    throw withErrorCause(
      new RecommendationError(classified.userMessage, classified.httpStatus),
      err
    );
  }
}

/**
 * Calls the secure backend endpoint to rewrite a resume bullet point using Gemini.
 */
export async function rewriteBullet(
  request: BulletRewriteRequest
): Promise<BulletRewriteResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new RecommendationError('Authentication required to rewrite bullet points.', 401);
  }

  const idToken = await currentUser.getIdToken();
  if (!idToken) {
    throw new RecommendationError('Authentication token expired. Please sign in again.', 401);
  }

  const trimmedBullet = request.bullet?.trim();
  if (!trimmedBullet || trimmedBullet.length < 3) {
    throw new RecommendationError('Please provide a bullet point with at least 3 characters.', 400);
  }

  if (trimmedBullet.length > 1000) {
    throw new RecommendationError('Bullet point must be under 1,000 characters.', 400);
  }

  if (!request.targetRole?.trim()) {
    throw new RecommendationError('Target role is required.', 400);
  }

  if (!request.experienceLevel?.trim()) {
    throw new RecommendationError('Experience level is required.', 400);
  }

  const response = await fetch(buildApiUrl('/api/rewrite-bullet'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      bullet: trimmedBullet,
      targetRole: request.targetRole.trim(),
      experienceLevel: request.experienceLevel.trim(),
      jobDescription: request.jobDescription?.trim() || '',
    }),
  });

  if (!response.ok) {
    let errorMessage = 'Unable to rewrite this bullet point right now. Please try again.';
    try {
      const errorJson = await response.json();
      if (typeof errorJson?.error?.message === 'string') {
        errorMessage = errorJson.error.message;
      } else if (typeof errorJson?.error === 'string') {
        errorMessage = errorJson.error;
      }
    } catch {
      // fallback message
    }
    throw new RecommendationError(errorMessage, response.status);
  }

  const responseJson = await response.json();
  if (!responseJson.success || !responseJson.data) {
    throw new RecommendationError('Invalid response received from the rewriter service.');
  }

  return responseJson.data as BulletRewriteResult;
}

/**
 * Extracts candidate bullet points from resume text if reliable bullet delimiters are found.
 * Does not fabricate bullet points if the text lacks bullet structure.
 */
export function extractBulletsFromResume(resumeText?: string): string[] {
  if (!resumeText || typeof resumeText !== 'string') {
    return [];
  }

  const lines = resumeText.split(/\r?\n/);
  const extracted: string[] = [];

  // Common bullet indicators
  const bulletPrefixRegex = /^[\s]*[•\-\*⁃◦▪▫–—\u2022\u2023\u25E6\u25AA\u25AB\u2013\u2014]\s+/;
  const numberedPrefixRegex = /^[\s]*\d+[\.\)]\s+/;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (bulletPrefixRegex.test(line)) {
      const cleaned = line.replace(bulletPrefixRegex, '').trim();
      if (cleaned.length >= 15 && cleaned.length <= 400) {
        extracted.push(cleaned);
      }
    } else if (numberedPrefixRegex.test(line)) {
      const cleaned = line.replace(numberedPrefixRegex, '').trim();
      if (cleaned.length >= 15 && cleaned.length <= 400) {
        extracted.push(cleaned);
      }
    }
  }

  // Deduplicate and limit to top 15 most substantial bullets
  const uniqueBullets = Array.from(new Set(extracted));
  return uniqueBullets.slice(0, 15);
}

/**
 * Sorts recommendation actions:
 * 1. Status: Not started before completed
 * 2. Priority: High -> Medium -> Low
 * 3. Effort: Quick Win before High Effort
 */
function sortActions(actions: RecommendationAction[]): RecommendationAction[] {
  const priorityOrder: Record<RecommendationPriority, number> = {
    High: 3,
    Medium: 2,
    Low: 1,
  };

  return [...actions].sort((a, b) => {
    // Incomplete first
    if (a.status !== b.status) {
      return a.status === 'not_started' ? -1 : 1;
    }
    // High priority first
    const prioDiff = (priorityOrder[b.priority] || 0) - (priorityOrder[a.priority] || 0);
    if (prioDiff !== 0) return prioDiff;

    // Quick Wins first
    if (a.effort !== b.effort) {
      return a.effort === 'Quick Win' ? -1 : 1;
    }

    return 0;
  });
}
