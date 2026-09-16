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
import {
  CoverLetterRequest,
  CoverLetterResult,
  SavedCoverLetter,
} from '../types';
import {
  saveLocalCoverLetter,
  getLocalCoverLetters,
} from '../lib/storage/localStore';

export class CoverLetterError extends Error {
  statusCode?: number;
  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'CoverLetterError';
    this.statusCode = statusCode;
  }
}

/**
 * Calls the secure server-side Gemini Cover Letter Generator endpoint
 */
export async function generateCoverLetterWithGemini(
  request: CoverLetterRequest
): Promise<CoverLetterResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new CoverLetterError('Please sign in to generate a tailored cover letter.', 401);
  }

  const idToken = await currentUser.getIdToken();
  if (!idToken) {
    throw new CoverLetterError('Authentication token expired or unavailable. Please sign in again.', 401);
  }

  if (!request.resumeId) {
    throw new CoverLetterError('Please select a resume.', 400);
  }

  if (!request.jobDescription || !request.jobDescription.trim()) {
    throw new CoverLetterError('Please enter a target job description.', 400);
  }

  if (request.jobDescription.trim().length > 10000) {
    throw new CoverLetterError('Job description is too long (maximum 10,000 characters).', 400);
  }

  if (!request.resumeText || !request.resumeText.trim()) {
    throw new CoverLetterError('Resume text is required to generate a tailored cover letter.', 400);
  }

  const response = await fetch('/api/cover-letter', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      resumeId: request.resumeId,
      jobMatchId: request.jobMatchId,
      targetRole: request.targetRole,
      jobDescription: request.jobDescription.trim(),
      resumeText: request.resumeText,
      tone: request.tone || 'Formal',
      recipientName: request.recipientName?.trim(),
      companyName: request.companyName?.trim(),
      customNotes: request.customNotes?.trim(),
      candidateName: request.candidateName?.trim(),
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
        ? 'Please sign in to generate a cover letter.'
        : response.status === 404
        ? 'Unable to access this resume or job match.'
        : response.status === 409
        ? 'A cover letter is already being generated for this job match. Please wait a moment.'
        : response.status === 504
        ? 'Cover letter generation timed out. Please try again.'
        : response.status === 429
        ? 'AI service rate limit reached. Please wait a moment and try again.'
        : 'Unable to generate cover letter right now. Please try again.');

    throw new CoverLetterError(message, response.status);
  }

  const resultPayload = await response.json();
  const result: CoverLetterResult = resultPayload.data || resultPayload;
  return result;
}

/**
 * Persists a generated cover letter in Firestore under the authenticated user's ID
 */
export async function saveCoverLetter(
  data: Omit<SavedCoverLetter, 'id' | 'createdAt' | 'updatedAt'>
): Promise<SavedCoverLetter> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new CoverLetterError('Authentication required to save cover letter.', 401);
  }

  const userId = currentUser.uid;
  const letterDocRef = doc(collection(db, 'coverLetters'));
  const letterId = letterDocRef.id;

  const docPayload = {
    ...data,
    id: letterId,
    userId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const localLetter: SavedCoverLetter = {
    ...data,
    id: letterId,
    userId,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  saveLocalCoverLetter(userId, localLetter);

  try {
    await setDoc(letterDocRef, docPayload);
  } catch (err) {
    console.warn('[CoverLetterService] Firestore setDoc deferred to localStore:', err);
  }

  return localLetter;
}

/**
 * Retrieves all saved cover letters created by the current user
 */
export async function getUserCoverLetters(limitCount: number = 20): Promise<SavedCoverLetter[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return [];
  }

  const effectiveLimit = Math.max(1, Math.min(100, limitCount));

  try {
    const q = query(
      collection(db, 'coverLetters'),
      where('userId', '==', currentUser.uid),
      orderBy('createdAt', 'desc'),
      limit(effectiveLimit)
    );

    const snapshot = await getDocs(q);
    const letters: SavedCoverLetter[] = [];

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as SavedCoverLetter;
      letters.push({
        ...data,
        id: docSnap.id,
      });
    });

    return letters;
  } catch (err) {
    console.warn('Cover letter query composite order fallback:', err);
    try {
      const fallbackQuery = query(
        collection(db, 'coverLetters'),
        where('userId', '==', currentUser.uid)
      );

      const snapshot = await getDocs(fallbackQuery);
      const letters: SavedCoverLetter[] = [];

      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as SavedCoverLetter;
        letters.push({
          ...data,
          id: docSnap.id,
        });
      });

      // Sort in memory by createdAt descending
      letters.sort((a, b) => {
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

      if (letters.length > 0) {
        letters.forEach((l) => saveLocalCoverLetter(currentUser.uid, l));
        return letters.slice(0, effectiveLimit);
      }
    } catch (fallbackErr) {
      console.warn('Failed to load user cover letters from Firestore:', fallbackErr);
    }
  }

  const locals = getLocalCoverLetters(currentUser.uid);
  return locals.slice(0, effectiveLimit);
}

/**
 * Deletes a saved cover letter from Firestore
 */
export async function deleteCoverLetter(id: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new CoverLetterError('Authentication required to delete cover letter.', 401);
  }

  try {
    const letterRef = doc(db, 'coverLetters', id);
    const snap = await getDoc(letterRef);
    if (snap.exists() && snap.data()?.userId === currentUser.uid) {
      await deleteDoc(letterRef);
    }
  } catch (err) {
    console.error('Failed to delete cover letter:', err);
    throw new CoverLetterError('Unable to delete cover letter.', 500);
  }
}

/**
 * Calls server endpoint to generate executive 1-Page PDF
 */
export async function exportCoverLetterPdf(data: {
  letterBody: string;
  candidateName?: string;
  recipientName?: string;
  companyName?: string;
  targetRole?: string;
  tone?: string;
}): Promise<Blob> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new CoverLetterError('Please sign in to export PDF.', 401);
  }

  const idToken = await currentUser.getIdToken();
  if (!idToken) {
    throw new CoverLetterError('Authentication token expired. Please sign in again.', 401);
  }

  const response = await fetch('/api/cover-letter/export/pdf', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    throw new CoverLetterError('Failed to generate Cover Letter PDF.', response.status);
  }

  return await response.blob();
}

/**
 * Helper to trigger client-side file download
 */
export function downloadBlobAsFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Download as plain text (.txt)
 */
export function downloadCoverLetterText(letterBody: string, filename: string): void {
  const blob = new Blob([letterBody], { type: 'text/plain;charset=utf-8' });
  downloadBlobAsFile(blob, filename.endsWith('.txt') ? filename : `${filename}.txt`);
}

/**
 * Download as formatted Markdown (.md)
 */
export function downloadCoverLetterMarkdown(
  coverLetter: {
    role: string;
    company?: string | null;
    recipient: string;
    letterBody: string;
    toneApplied: string;
    highlightsUsed: string[];
  },
  filename: string
): void {
  const mdContent = `# Cover Letter — ${coverLetter.role}${coverLetter.company ? ` at ${coverLetter.company}` : ''}

**Tone:** ${coverLetter.toneApplied}  
**Date:** ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}  

---

${coverLetter.letterBody}

---

### Resume Highlights Featured
${
  coverLetter.highlightsUsed.length > 0
    ? coverLetter.highlightsUsed.map((h) => `- ${h}`).join('\n')
    : '- Tailored career experience and skills alignment'
}

*Generated with ResumeAI Job Application Suite*
`;

  const blob = new Blob([mdContent], { type: 'text/markdown;charset=utf-8' });
  downloadBlobAsFile(blob, filename.endsWith('.md') ? filename : `${filename}.md`);
}
