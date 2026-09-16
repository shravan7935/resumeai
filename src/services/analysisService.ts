import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import { auth } from '../lib/firebase/auth';
import { db } from '../lib/firebase/firestore';
import { Analysis, AnalysisStatus, Resume } from '../types';
import {
  saveLocalAnalysis,
  getLocalAnalyses,
  getLocalAnalysisById,
  deleteLocalAnalysis,
  getLocalResumes,
} from '../lib/storage/localStore';

/**
 * List of AI-generated diagnostic and scoring fields that are immutable
 * once an analysis report reaches "completed" status.
 */
const IMMUTABLE_COMPLETED_FIELDS: (keyof Analysis)[] = [
  'overallScore',
  'atsScore',
  'contentScore',
  'skillsScore',
  'experienceScore',
  'formattingScore',
  'keywordScore',
  'roleMatchScore',
  'summary',
  'strengths',
  'weaknesses',
  'missingSkills',
  'missingKeywords',
  'recommendations',
  'jobReadiness',
  'matchedSkills',
];

/**
 * Validates whether a state transition for an analysis record is permissible.
 */
export function isValidStatusTransition(
  currentStatus: AnalysisStatus,
  newStatus: AnalysisStatus
): boolean {
  if (currentStatus === newStatus) return true;
  if (currentStatus === 'pending' && newStatus === 'processing') return true;
  if (
    currentStatus === 'processing' &&
    (newStatus === 'completed' || newStatus === 'failed')
  ) {
    return true;
  }
  // Once completed or failed, rollback to processing is disallowed
  // Re-analysis requires creating a new analysis document
  return false;
}

/**
 * Creates and persists a new resume analysis document in Firestore.
 * Enforces ownership validation against the authenticated user and associated resume.
 */
export async function createAnalysis(
  data: Omit<Analysis, 'id' | 'userId' | 'createdAt' | 'updatedAt'> & {
    userId?: string;
  }
): Promise<Analysis> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to save resume analysis.');
  }

  const authenticatedUid = currentUser.uid;

  // 1. Verify that the requested user matches the authenticated user
  if (data.userId && data.userId !== authenticatedUid) {
    throw new Error('Unable to create analysis for another user.');
  }

  let validatedResumeFileName = data.resumeFileName;
  let validatedTargetRole = data.targetRole;
  let validatedExperienceLevel = data.experienceLevel;

  // 2. If a resumeId is specified, verify resume existence and ownership
    try {
      const resumeDocRef = doc(db, 'resumes', data.resumeId);
      const resumeSnap = await getDoc(resumeDocRef);

      if (resumeSnap.exists()) {
        const resumeData = resumeSnap.data() as Resume;
        if (resumeData.userId === authenticatedUid) {
          validatedResumeFileName = validatedResumeFileName || resumeData.fileName;
          validatedTargetRole = validatedTargetRole || resumeData.targetRole;
          validatedExperienceLevel = validatedExperienceLevel || resumeData.experienceLevel;
        }
      }
    } catch {
      const locals = getLocalResumes(authenticatedUid);
      const found = locals.find((r) => r.id === data.resumeId);
      if (found) {
        validatedResumeFileName = validatedResumeFileName || found.fileName;
        validatedTargetRole = validatedTargetRole || found.targetRole;
        validatedExperienceLevel = validatedExperienceLevel || found.experienceLevel;
      }
    }

  // 3. If a previousAnalysisId is specified (for re-analysis links), verify ownership
  if (data.previousAnalysisId) {
    const prevDocRef = doc(db, 'analyses', data.previousAnalysisId);
    const prevSnap = await getDoc(prevDocRef);

    if (prevSnap.exists()) {
      const prevData = prevSnap.data() as Analysis;
      if (prevData.userId !== authenticatedUid) {
        throw new Error('Unable to reference previous analysis.');
      }
    }
  }

  // Generate unique document reference ID in analyses collection
  const analysisDocRef = doc(collection(db, 'analyses'));
  const analysisId = analysisDocRef.id;

  const jobDescriptionProvided = Boolean(
    data.jobDescription && data.jobDescription.trim().length > 0
  );

  const newAnalysis: Analysis = {
    ...data,
    id: analysisId,
    userId: authenticatedUid,
    resumeFileName: validatedResumeFileName,
    targetRole: validatedTargetRole,
    experienceLevel: validatedExperienceLevel,
    jobDescriptionProvided,
    status: data.status || 'completed',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  saveLocalAnalysis(authenticatedUid, newAnalysis);

  try {
    await setDoc(analysisDocRef, {
      ...newAnalysis,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('[AnalysisService] Firestore createAnalysis deferred to localStore:', err);
  }

  return newAnalysis;
}

/**
 * Retrieves a specific analysis report by ID.
 * Enforces ownership validation so users can only access their own reports.
 */
export async function getAnalysis(id: string): Promise<Analysis | null> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to retrieve analysis.');
  }

  if (!id || typeof id !== 'string') {
    return null;
  }

  try {
    const analysisDocRef = doc(db, 'analyses', id);
    const snap = await getDoc(analysisDocRef);

    if (snap.exists()) {
      const data = snap.data() as Analysis;
      if (data.userId === currentUser.uid) {
        saveLocalAnalysis(currentUser.uid, { ...data, id: snap.id });
        return {
          ...data,
          id: snap.id,
        };
      }
    }
  } catch (err) {
    console.warn('[AnalysisService] Firestore getAnalysis deferred to localStore:', err);
  }

  return getLocalAnalysisById(currentUser.uid, id);
}

/**
 * Retrieves all analysis reports for the currently authenticated user.
 * Results are sorted from newest to oldest with safe default pagination.
 */
export async function getUserAnalyses(limitCount: number = 20): Promise<Analysis[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return [];
  }

  const effectiveLimit = Math.max(1, Math.min(100, limitCount));

  try {
    const analysesRef = collection(db, 'analyses');
    const q = query(
      analysesRef,
      where('userId', '==', currentUser.uid),
      orderBy('createdAt', 'desc'),
      limit(effectiveLimit)
    );

    const querySnapshot = await getDocs(q);
    const results: Analysis[] = [];

    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data() as Analysis;
      results.push({
        ...data,
        id: docSnap.id,
      });
    });

    if (results.length > 0) {
      results.forEach((a) => saveLocalAnalysis(currentUser.uid, a));
      return results;
    }
  } catch (error) {
    console.warn('[AnalysisService] Firestore getUserAnalyses deferred to localStore:', error);
  }

  const locals = getLocalAnalyses(currentUser.uid);
  return locals.slice(0, effectiveLimit);
}

/**
 * Detects and automatically recovers analyses that have been stuck in 'pending' or 'processing'
 * status for longer than 5 minutes due to network drops or browser closures.
 */
export async function detectAndRecoverStuckAnalyses(): Promise<number> {
  const currentUser = auth.currentUser;
  if (!currentUser) return 0;

  try {
    const q = query(
      collection(db, 'analyses'),
      where('userId', '==', currentUser.uid)
    );
    const snapshot = await getDocs(q);
    const now = Date.now();
    const STUCK_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes
    let recoveredCount = 0;

    for (const docSnap of snapshot.docs) {
      const data = docSnap.data() as Analysis;
      if (data.status === 'pending' || data.status === 'processing') {
        const createdAtTime = data.createdAt
          ? typeof (data.createdAt as { toDate?: () => Date }).toDate === 'function'
            ? (data.createdAt as { toDate: () => Date }).toDate().getTime()
            : new Date(data.createdAt as string).getTime()
          : 0;

        if (createdAtTime > 0 && now - createdAtTime > STUCK_THRESHOLD_MS) {
          await updateDoc(doc(db, 'analyses', docSnap.id), {
            status: 'failed',
            summary: 'Analysis timed out or was interrupted. Please re-run the analysis.',
            updatedAt: serverTimestamp(),
          });
          recoveredCount++;
        }
      }
    }
    return recoveredCount;
  } catch (err) {
    console.error('Error checking for stuck analyses:', err);
    return 0;
  }
}

/**
 * Retrieves all analyses associated with a specific resume belonging to the authenticated user.
 */
export async function getAnalysesForResume(resumeId: string): Promise<Analysis[]> {
  const currentUser = auth.currentUser;
  if (!currentUser || !resumeId) {
    return [];
  }

  try {
    const analysesRef = collection(db, 'analyses');
    const q = query(
      analysesRef,
      where('userId', '==', currentUser.uid),
      where('resumeId', '==', resumeId)
    );

    const querySnapshot = await getDocs(q);
    const results: Analysis[] = [];

    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data() as Analysis;
      results.push({
        ...data,
        id: docSnap.id,
      });
    });

    return results;
  } catch (error) {
    console.error('Error fetching analyses for resume:', error);
    return [];
  }
}

/**
 * Updates non-result metadata of an existing analysis record.
 * Protects AI results and score immutability once completed.
 */
export async function updateAnalysis(
  id: string,
  updates: Partial<Omit<Analysis, 'id' | 'userId' | 'createdAt'>> & {
    userId?: string;
  }
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to update analysis.');
  }

  // Pre-verify ownership and existence
  const existing = await getAnalysis(id);
  if (!existing) {
    throw new Error('Analysis report not found.');
  }

  // Prevent modifying immutable identity properties
  if (updates.userId && updates.userId !== existing.userId) {
    throw new Error('Cannot change analysis ownership.');
  }
  if (updates.resumeId && updates.resumeId !== existing.resumeId) {
    throw new Error('Cannot reassign referenced resume.');
  }
  if (
    updates.previousAnalysisId &&
    updates.previousAnalysisId !== existing.previousAnalysisId
  ) {
    throw new Error('Cannot alter previous analysis reference.');
  }

  // Status transition validation
  if (updates.status && updates.status !== existing.status) {
    if (!isValidStatusTransition(existing.status, updates.status)) {
      throw new Error('Invalid analysis status transition.');
    }
  }

  // If already completed, disallow modifying scores or diagnostic results directly
  if (existing.status === 'completed') {
    const attemptedImmutableKeys = Object.keys(updates).filter((k) =>
      IMMUTABLE_COMPLETED_FIELDS.includes(k as keyof Analysis)
    );

    if (attemptedImmutableKeys.length > 0) {
      throw new Error('Unable to modify completed analysis scores or evaluation data.');
    }
  }

  const analysisDocRef = doc(db, 'analyses', id);
  await updateDoc(analysisDocRef, {
    ...updates,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Deletes an analysis report from Firestore.
 * Note: Deleting an analysis does NOT delete the referenced resume.
 */
export async function deleteAnalysis(id: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to delete analysis.');
  }

  // Verify ownership before deleting
  const existing = await getAnalysis(id);
  if (!existing) {
    throw new Error('Analysis report not found or access denied.');
  }

  deleteLocalAnalysis(currentUser.uid, id);
  try {
    const analysisDocRef = doc(db, 'analyses', id);
    await deleteDoc(analysisDocRef);
  } catch (err) {
    console.warn('[AnalysisService] Firestore deleteDoc deferred:', err);
  }
}

import { exportAnalysisReport } from './reportExportService';

/**
 * Helper to trigger client-side download of analysis report.
 * Exports the professional 1-Page ATS Audit PDF.
 */
export async function downloadAnalysisReport(id: string): Promise<void> {
  const report = await getAnalysis(id);
  if (!report) {
    throw new Error('Unable to find analysis report to export.');
  }

  await exportAnalysisReport(id, 'pdf', report);
}
