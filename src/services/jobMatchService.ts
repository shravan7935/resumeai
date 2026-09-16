import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import { auth } from '../lib/firebase/auth';
import { db } from '../lib/firebase/firestore';
import { JobMatchInput, JobMatchResult } from '../types';
import {
  saveLocalJobMatch,
  getLocalJobMatches,
} from '../lib/storage/localStore';

export class JobMatchError extends Error {
  statusCode?: number;
  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'JobMatchError';
    this.statusCode = statusCode;
  }
}

/**
  * Calls the secure server-side Gemini Job Match endpoint
  */
export async function matchJobWithGemini(input: JobMatchInput): Promise<JobMatchResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new JobMatchError('Please sign in to use Job Match.', 401);
  }

  const idToken = await currentUser.getIdToken();
  if (!idToken) {
    throw new JobMatchError('Authentication token expired or unavailable. Please sign in again.', 401);
  }

  if (!input.resumeId) {
    throw new JobMatchError('Please select a resume.', 400);
  }

  if (!input.jobDescription || !input.jobDescription.trim()) {
    throw new JobMatchError('Please enter a job description.', 400);
  }

  if (input.jobDescription.trim().length > 10000) {
    throw new JobMatchError('Job description is too long. Please shorten it and try again.', 400);
  }

  const response = await fetch('/api/job-match', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      resumeId: input.resumeId,
      resumeFileName: input.resumeFileName,
      targetRole: input.targetRole,
      jobDescription: input.jobDescription.trim(),
      resumeText: input.resumeText,
    }),
  });

  if (!response.ok) {
    let errorData: { error?: string | { code?: string; message?: string } } = {};
    try {
      errorData = await response.json();
    } catch {
      // JSON parse error fallback
    }

    const message =
      (typeof errorData.error === 'string'
        ? errorData.error
        : errorData.error?.message) ||
      (response.status === 401
        ? 'Please sign in to use Job Match.'
        : response.status === 404
        ? 'Unable to access this resume.'
        : response.status === 504
        ? 'Job match analysis timed out. Please try again.'
        : response.status === 429
        ? 'AI job match service rate limit reached. Please wait a moment and try again.'
        : 'Unable to analyze this job right now. Please try again.');

    throw new JobMatchError(message, response.status);
  }

  const resultPayload = await response.json();
  const result: JobMatchResult = resultPayload.data || resultPayload;
  return result;
}

/**
 * Persists a completed Job Match report in Firestore under the authenticated user's ID
 */
export async function createJobMatch(
  data: Omit<JobMatchResult, 'id' | 'createdAt' | 'updatedAt'>
): Promise<JobMatchResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new JobMatchError('Authentication required to save job match report.', 401);
  }

  const userId = currentUser.uid;
  const matchDocRef = doc(collection(db, 'jobMatches'));
  const matchId = matchDocRef.id;

  const docPayload = {
    ...data,
    id: matchId,
    userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const localMatch: JobMatchResult = {
    ...data,
    id: matchId,
    userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  saveLocalJobMatch(userId, localMatch);

  try {
    await setDoc(matchDocRef, docPayload);
  } catch (err) {
    console.warn('[JobMatchService] Firestore setDoc deferred to localStore:', err);
  }

  return localMatch;
}

/**
 * Retrieves all Job Match evaluations created by the current authenticated user.
 * Sorted from newest to oldest with safe pagination limit.
 */
export async function getUserJobMatches(limitCount: number = 20): Promise<JobMatchResult[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return [];
  }

  const effectiveLimit = Math.max(1, Math.min(100, limitCount));

  try {
    const q = query(
      collection(db, 'jobMatches'),
      where('userId', '==', currentUser.uid),
      orderBy('createdAt', 'desc'),
      limit(effectiveLimit)
    );

    const snapshot = await getDocs(q);
    const matches: JobMatchResult[] = [];

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as JobMatchResult;
      matches.push({
        ...data,
        id: docSnap.id,
      });
    });

    return matches;
  } catch (err) {
    console.warn('Job match query with composite ordering fallback:', err);
    try {
      const fallbackQuery = query(
        collection(db, 'jobMatches'),
        where('userId', '==', currentUser.uid)
      );

      const snapshot = await getDocs(fallbackQuery);
      const matches: JobMatchResult[] = [];

      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as JobMatchResult;
        matches.push({
          ...data,
          id: docSnap.id,
        });
      });

      // Sort by createdAt descending in memory
      matches.sort((a, b) => {
        const timeA =
          a.createdAt &&
          typeof a.createdAt === 'object' &&
          'toMillis' in (a.createdAt as { toMillis: () => number })
            ? (a.createdAt as { toMillis: () => number }).toMillis()
            : new Date(String(a.createdAt || 0)).getTime();
        const timeB =
          b.createdAt &&
          typeof b.createdAt === 'object' &&
          'toMillis' in (b.createdAt as { toMillis: () => number })
            ? (b.createdAt as { toMillis: () => number }).toMillis()
            : new Date(String(b.createdAt || 0)).getTime();
        return timeB - timeA;
      });

      if (matches.length > 0) {
        matches.forEach((m) => saveLocalJobMatch(currentUser.uid, m));
        return matches.slice(0, effectiveLimit);
      }
    } catch (fallbackErr) {
      console.warn('Error fetching user job matches from Firestore:', fallbackErr);
    }
  }

  const locals = getLocalJobMatches(currentUser.uid);
  return locals.slice(0, effectiveLimit);
}

/**
 * Retrieves a single Job Match evaluation by ID, strictly verifying user ownership
 */
export async function getJobMatch(id: string): Promise<JobMatchResult | null> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new JobMatchError('Please sign in to view this job match.', 401);
  }

  try {
    const docRef = doc(db, 'jobMatches', id);
    const docSnap = await getDoc(docRef);

    if (!docSnap.exists()) {
      return null;
    }

    const data = docSnap.data() as JobMatchResult;
    if (data.userId !== currentUser.uid) {
      throw new JobMatchError('Unable to access this job match.', 403);
    }

    return {
      ...data,
      id: docSnap.id,
    };
  } catch (err) {
    if (err instanceof JobMatchError) {
      throw err;
    }
    console.error('Error fetching job match by ID:', err);
    throw new JobMatchError('Unable to access this job match.', 500);
  }
}

/**
 * Deletes a Job Match evaluation record without affecting the associated resume document
 */
export async function deleteJobMatch(id: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new JobMatchError('Authentication required.', 401);
  }

  const existing = await getJobMatch(id);
  if (!existing) {
    throw new JobMatchError('Unable to access this job match.', 404);
  }

  try {
    const docRef = doc(db, 'jobMatches', id);
    await deleteDoc(docRef);
  } catch (err) {
    console.error('Error deleting job match record:', err);
    throw new JobMatchError('Unable to delete job match result.', 500);
  }
}
