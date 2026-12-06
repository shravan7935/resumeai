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
import { logFirestoreDiagnostic, withErrorCause } from '../lib/firebase/errors';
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

// =========================================================================
// High-Performance In-Memory Cache & Stale-While-Revalidate Engine
// =========================================================================

interface CachedAnalyses {
  userId: string;
  items: Analysis[];
  fetchedAt: number;
  requestedLimit?: number;
}

let inMemoryAnalysesCache: CachedAnalyses | null = null;
const CACHE_TTL_MS = 60 * 1000; // 60-second in-memory freshness window

/**
 * Safely extracts a numeric millisecond timestamp from various date representations
 * (ISO string, number, JS Date, or Firestore Timestamp with .toDate()).
 */
export function extractAnalysisTimestamp(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const t = new Date(val).getTime();
    return isNaN(t) ? 0 : t;
  }
  if (typeof val === 'object' && val !== null) {
    if ('toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
      return (val as { toDate: () => Date }).toDate().getTime();
    }
    if (val instanceof Date) {
      return val.getTime();
    }
  }
  return 0;
}

/**
 * Clears the in-memory analyses cache (e.g., on user logout or account switch).
 */
export function clearAnalysesCache(): void {
  inMemoryAnalysesCache = null;
}

/**
 * Retrieves synchronously available cached analyses for a given user.
 * Checks both in-memory cache and localStorage with strict user isolation.
 */
export function getCachedAnalyses(userId?: string): Analysis[] | null {
  const targetUid = userId || auth.currentUser?.uid;
  if (!targetUid) return null;

  // 1. In-memory cache hit
  if (inMemoryAnalysesCache && inMemoryAnalysesCache.userId === targetUid) {
    return inMemoryAnalysesCache.items;
  }

  // 2. Synchronous localStore fallback
  const locals = getLocalAnalyses(targetUid);
  if (locals && locals.length > 0) {
    locals.sort((a, b) => extractAnalysisTimestamp(b.createdAt) - extractAnalysisTimestamp(a.createdAt));
    inMemoryAnalysesCache = {
      userId: targetUid,
      items: locals,
      fetchedAt: Date.now(),
    };
    return locals;
  }

  return null;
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

  try {
    await setDoc(analysisDocRef, {
      ...newAnalysis,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    saveLocalAnalysis(authenticatedUid, newAnalysis);

    // Synchronize in-memory cache immediately
    if (inMemoryAnalysesCache && inMemoryAnalysesCache.userId === authenticatedUid) {
      inMemoryAnalysesCache.items = [
        newAnalysis,
        ...inMemoryAnalysesCache.items.filter((a) => a.id !== newAnalysis.id),
      ];
      inMemoryAnalysesCache.fetchedAt = Date.now();
    } else {
      inMemoryAnalysesCache = {
        userId: authenticatedUid,
        items: [newAnalysis],
        fetchedAt: Date.now(),
        requestedLimit: 1,
      };
    }

    return newAnalysis;
  } catch (err) {
    console.error('[AnalysisService] Firestore createAnalysis failed:', err);
    throw new Error('Failed to save analysis report to cloud storage.');
  }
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

export interface GetUserAnalysesOptions {
  forceRefresh?: boolean;
  timeoutMs?: number;
}

/**
 * Retrieves all analysis reports for the currently authenticated user.
 * Optimized with user-scoped in-memory caching, timeout protection,
 * and resilient in-memory sorting.
 */
export async function getUserAnalyses(
  limitCount: number = 20,
  options?: GetUserAnalysesOptions
): Promise<Analysis[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return [];
  }

  const uid = currentUser.uid;
  const effectiveLimit = Math.max(1, Math.min(100, limitCount));
  const forceRefresh = options?.forceRefresh || false;
  const timeoutMs = options?.timeoutMs || 2500;

  // 1. Fast Path: In-memory cache hit with freshness and limit-sufficiency check
  if (
    !forceRefresh &&
    inMemoryAnalysesCache &&
    inMemoryAnalysesCache.userId === uid &&
    Date.now() - inMemoryAnalysesCache.fetchedAt < CACHE_TTL_MS &&
    effectiveLimit <= (inMemoryAnalysesCache.requestedLimit ?? inMemoryAnalysesCache.items.length)
  ) {
    return inMemoryAnalysesCache.items.slice(0, effectiveLimit);
  }

  // 2. Query Firestore with server-side ordering + timeout protection
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const analysesRef = collection(db, 'analyses');
    const q = query(
      analysesRef,
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(effectiveLimit)
    );

    const fetchPromise = getDocs(q);
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Firestore query timeout')), timeoutMs);
    });

    const querySnapshot = (await Promise.race([fetchPromise, timeoutPromise])) as any;
    const results: Analysis[] = [];

    querySnapshot.forEach((docSnap: any) => {
      const data = docSnap.data() as Analysis;
      if (data?.userId && data.userId !== uid) {
        return;
      }
      results.push({
        ...data,
        id: docSnap.id,
      });
    });

    if (results.length > 0) {
      // Defensive in-memory sort handles mixed timestamp formats or missing createdAt safely
      results.sort(
        (a, b) => extractAnalysisTimestamp(b.createdAt) - extractAnalysisTimestamp(a.createdAt)
      );

      // Populate memory cache
      inMemoryAnalysesCache = {
        userId: uid,
        items: results,
        fetchedAt: Date.now(),
        requestedLimit: effectiveLimit,
      };

      // Synchronize to local storage
      results.forEach((a) => saveLocalAnalysis(uid, a));

      return results.slice(0, effectiveLimit);
    }
  } catch (error) {
    const classified = logFirestoreDiagnostic('AnalysisService.getUserAnalyses', error);
    if (!classified.shouldFallbackToLocal) {
      throw withErrorCause(new Error(classified.userMessage), error);
    }
  } finally {
    if (timer) clearTimeout(timer);
  }

  // 3. Fallback: Return in-memory cache if available
  if (inMemoryAnalysesCache && inMemoryAnalysesCache.userId === uid && inMemoryAnalysesCache.items.length > 0) {
    return inMemoryAnalysesCache.items.slice(0, effectiveLimit);
  }

  // 4. Fallback: Synchronous localStorage
  const locals = getLocalAnalyses(uid);
  locals.sort(
    (a, b) => extractAnalysisTimestamp(b.createdAt) - extractAnalysisTimestamp(a.createdAt)
  );

  inMemoryAnalysesCache = {
    userId: uid,
    items: locals,
    fetchedAt: Date.now(),
    requestedLimit: effectiveLimit,
  };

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
export interface GetAnalysesForResumePageResult {
  items: Analysis[];
  hasMore: boolean;
  limitApplied: number;
}

export async function getAnalysesForResumePage(
  resumeId: string,
  options?: { limitCount?: number }
): Promise<GetAnalysesForResumePageResult> {
  const currentUser = auth.currentUser;
  const effectiveLimit =
    typeof options?.limitCount === 'number' && options.limitCount > 0
      ? Math.min(Math.floor(options.limitCount), 200)
      : 50;

  if (!currentUser || !resumeId) {
    return { items: [], hasMore: false, limitApplied: effectiveLimit };
  }

  try {
    const analysesRef = collection(db, 'analyses');
    const q = query(
      analysesRef,
      where('userId', '==', currentUser.uid),
      where('resumeId', '==', resumeId),
      limit(effectiveLimit + 1)
    );

    const querySnapshot = await getDocs(q);
    const allResults: Analysis[] = [];

    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data() as Analysis;
      allResults.push({
        ...data,
        id: docSnap.id,
      });
    });

    const hasMore = allResults.length > effectiveLimit;
    const items = hasMore ? allResults.slice(0, effectiveLimit) : allResults;
    if (hasMore) {
      console.warn(
        `[AnalysisService] getAnalysesForResume reached limit (${effectiveLimit}); additional records exist.`
      );
    }

    return { items, hasMore, limitApplied: effectiveLimit };
  } catch (error) {
    const classified = logFirestoreDiagnostic('AnalysisService.getAnalysesForResume', error);
    if (!classified.shouldFallbackToLocal) {
      throw withErrorCause(new Error(classified.userMessage), error);
    }
    return { items: [], hasMore: false, limitApplied: effectiveLimit };
  }
}

export async function getAnalysesForResume(
  resumeId: string,
  options?: { limitCount?: number }
): Promise<Analysis[]> {
  const page = await getAnalysesForResumePage(resumeId, options);
  return page.items;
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
  try {
    await updateDoc(analysisDocRef, {
      ...updates,
      updatedAt: serverTimestamp(),
    });

    saveLocalAnalysis(currentUser.uid, {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString(),
    });

    if (inMemoryAnalysesCache && inMemoryAnalysesCache.userId === currentUser.uid) {
      const idx = inMemoryAnalysesCache.items.findIndex((a) => a.id === id);
      if (idx >= 0) {
        inMemoryAnalysesCache.items[idx] = {
          ...inMemoryAnalysesCache.items[idx],
          ...updates,
          updatedAt: new Date().toISOString(),
        };
      }
    }
  } catch (err) {
    console.error(`[AnalysisService] Failed to update analysis ${id}:`, err);
    throw new Error('Failed to update analysis record in cloud storage.');
  }
}

/**
 * Deletes an analysis report from Firestore and local cache.
 * Note: Deleting an analysis does NOT delete referenced resume files in Storage or Firestore,
 * as resumes are independent assets shared across analyses and features.
 */
export async function deleteAnalysis(
  id: string,
  options?: { timeoutMs?: number }
): Promise<void> {
  if (!id || typeof id !== 'string' || !id.trim()) {
    throw new Error('Analysis ID is required.');
  }

  const cleanId = id.trim();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to delete analysis.');
  }

  const uid = currentUser.uid;
  const timeoutMs = options?.timeoutMs || 2500;

  // 1. Fast authorization & existence verification
  let existing: Analysis | null = null;

  // Check in-memory cache first (< 0.1ms)
  if (inMemoryAnalysesCache && inMemoryAnalysesCache.userId === uid) {
    existing = inMemoryAnalysesCache.items.find((a) => a.id === cleanId) || null;
  }

  // Check localStorage second (< 0.1ms)
  if (!existing) {
    existing = getLocalAnalysisById(uid, cleanId);
  }

  // Check Firestore with timeout guard if not cached
  if (!existing) {
    try {
      const analysisDocRef = doc(db, 'analyses', cleanId);
      const getSnapPromise = getDoc(analysisDocRef);
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Firestore read timeout')), timeoutMs)
      );
      const snap = (await Promise.race([getSnapPromise, timeoutPromise])) as any;
      if (snap && snap.exists()) {
        const data = snap.data() as Analysis;
        if (data.userId === uid) {
          existing = { ...data, id: snap.id };
        } else {
          throw new Error('You do not have permission to delete this analysis report.');
        }
      }
    } catch (err: any) {
      if (err.message?.includes('permission')) {
        throw err;
      }
      console.warn('[AnalysisService] Firestore getDoc timeout/error during delete check:', err);
    }
  }

  if (!existing) {
    throw new Error('Analysis report not found or access denied.');
  }

  // Strict ownership enforcement
  if (existing.userId && existing.userId !== uid) {
    throw new Error('You do not have permission to delete this analysis report.');
  }

  // 2. Delete from Firestore with timeout protection (skip for local-only IDs)
  if (!cleanId.startsWith('local-')) {
    try {
      const analysisDocRef = doc(db, 'analyses', cleanId);
      const deletePromise = deleteDoc(analysisDocRef);
      const timeoutPromise = new Promise<void>((resolve) =>
        setTimeout(() => {
          console.warn(`[AnalysisService] Firestore deleteDoc timed out after ${timeoutMs}ms for ${cleanId}; progressing with local removal.`);
          resolve();
        }, timeoutMs)
      );
      await Promise.race([deletePromise, timeoutPromise]);
    } catch (err: any) {
      if (err?.code === 'permission-denied') {
        // In Firestore rules, delete on a non-existent document returns permission-denied because resource is null.
        // Collection queries with where('userId', '==', uid) return [] cleanly without throwing when a doc is absent.
        let existsOwnedInCloud = false;
        try {
          const checkSnap = await getDocs(
            query(collection(db, 'analyses'), where('userId', '==', uid), limit(50))
          );
          existsOwnedInCloud = checkSnap.docs.some((d) => d.id === cleanId);
        } catch {
          // Treat unreadable/absent remote doc cleanly if removing local record
          existsOwnedInCloud = false;
        }
        if (existsOwnedInCloud) {
          throw new Error('You do not have permission to delete this analysis report.');
        }
      } else {
        console.warn('[AnalysisService] Firestore deleteDoc exception, progressing with local cache removal:', err);
      }
    }
  }

  // 3. Clean up related recommendationActions belonging to this analysis
  try {
    const actionsQuery = query(
      collection(db, 'recommendationActions'),
      where('analysisId', '==', cleanId),
      where('userId', '==', uid)
    );
    const actionsPromise = getDocs(actionsQuery);
    const timeoutPromise = new Promise<any>((resolve) =>
      setTimeout(() => resolve(null), 1500)
    );
    const actionsSnap = await Promise.race([actionsPromise, timeoutPromise]);
    if (actionsSnap && actionsSnap.docs) {
      for (const actionDoc of actionsSnap.docs) {
        deleteDoc(doc(db, 'recommendationActions', actionDoc.id)).catch(() => {});
      }
    }
  } catch {
    // Non-blocking cleanup of orphaned action items
  }

  // 4. Clean up from local storage and in-memory cache
  deleteLocalAnalysis(uid, cleanId);
  if (inMemoryAnalysesCache && inMemoryAnalysesCache.userId === uid) {
    inMemoryAnalysesCache.items = inMemoryAnalysesCache.items.filter((a) => a.id !== cleanId);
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
