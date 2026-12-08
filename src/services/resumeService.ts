import {
  collection,
  doc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import { auth } from '../lib/firebase/auth';
import { buildApiUrl, parseSafeApiError } from '../lib/api/client';
import { db } from '../lib/firebase/firestore';
import { logFirestoreDiagnostic, withErrorCause } from '../lib/firebase/errors';
import { Resume } from '../types';
import { getAnalysesForResume } from './analysisService';
import { extractResumeText } from './resumeParser';
import {
  saveLocalResume,
  getLocalResumes,
  deleteLocalResume,
  getLocalAnalyses,
} from '../lib/storage/localStore';

export const ALLOWED_RESUME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

export const MAX_RESUME_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

export interface UploadResumeOptions {
  targetRole: string;
  experienceLevel: string;
  jobDescription?: string;
  signal?: AbortSignal;
}

/**
 * Computes an adaptive upload timeout (25s–45s) based on file size and
 * Vercel's 60s serverless maxDuration so cold starts and 5 MB Tigris uploads
 * do not fail prematurely.
 */
export function computeResumeUploadTimeoutMs(fileSizeBytes: number): number {
  const safeBytes = Number.isFinite(fileSizeBytes) && fileSizeBytes > 0 ? fileSizeBytes : 0;
  const sizeBonusMs = Math.ceil(safeBytes / (1024 * 1024)) * 3000;
  return Math.min(45000, Math.max(25000, 25000 + sizeBonusMs));
}

/**
 * Validates that a storage path is safely isolated under the authenticated user's directory.
 */
export function isAuthorizedStoragePath(userId: string, path: string): boolean {
  if (!userId || !path || path.includes('..')) return false;
  return path.startsWith(`users/${userId}/resumes/`);
}

/**
 * Validate resume file format and size.
 */
export function validateResumeFile(file: File): { valid: boolean; error?: string } {
  const fileNameLower = file.name.toLowerCase();
  const isPdf = fileNameLower.endsWith('.pdf') || file.type === 'application/pdf';
  const isDocx =
    fileNameLower.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  if (!isPdf && !isDocx) {
    return {
      valid: false,
      error: 'Unsupported file format. Please upload a PDF or DOCX file.',
    };
  }

  if (file.size === 0) {
    return {
      valid: false,
      error: 'The selected resume file is empty.',
    };
  }

  if (file.size > MAX_RESUME_FILE_SIZE) {
    return {
      valid: false,
      error: 'File size exceeds the 5 MB limit.',
    };
  }

  return { valid: true };
}

async function parseResumeApiError(response: Response, fallbackMessage: string): Promise<string> {
  const parsed = await parseSafeApiError(response, fallbackMessage);
  return parsed.message;
}

/**
 * Upload a resume file to private authenticated backend storage and persist metadata in Firestore.
 */
export async function uploadResume(
  file: File,
  options: UploadResumeOptions
): Promise<Resume> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to upload and persist resumes.');
  }

  const validation = validateResumeFile(file);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid resume file.');
  }

  const userId = currentUser.uid;
  const idToken = await currentUser.getIdToken();
  const formData = new FormData();
  formData.append('resume', file);
  formData.append('targetRole', options.targetRole.trim());
  formData.append('experienceLevel', options.experienceLevel.trim());
  if (options.jobDescription?.trim()) {
    formData.append('jobDescription', options.jobDescription.trim());
  }

  const timeoutMs = computeResumeUploadTimeoutMs(file.size);
  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      throw new Error('Resume upload was cancelled.');
    }
    options.signal.addEventListener('abort', onCallerAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const uploadStartMs = Date.now();

  let response: Response;
  try {
    response = await fetch(buildApiUrl('/api/resumes'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      body: formData,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    const elapsedMs = Date.now() - uploadStartMs;
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (options.signal?.aborted && !timedOut) {
        throw new Error('Resume upload was cancelled.');
      }
      console.warn(
        `[ResumeService] Upload timed out after ${elapsedMs}ms (limit=${timeoutMs}ms, size=${file.size}B)`
      );
      throw new Error(
        `Resume upload timed out after ${Math.round(timeoutMs / 1000)} seconds while saving to private cloud storage. Please try again.`
      );
    }
    const msg = err instanceof Error ? err.message : 'Network error during upload';
    throw new Error(`Resume upload failed: ${msg}`);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onCallerAbort);
  }

  console.info(
    `[ResumeService] Upload request finished: status=${response.status} size=${file.size}B duration=${Date.now() - uploadStartMs}ms`
  );

  if (!response.ok) {
    const msg = await parseResumeApiError(
      response,
      `Resume upload failed (HTTP ${response.status}).`
    );
    throw new Error(`Resume upload failed: ${msg}`);
  }

  const payload = (await response.json()) as { resume?: Resume };
  if (!payload?.resume?.id) {
    throw new Error('Resume upload failed: Invalid response from storage server.');
  }

  const completeResume: Resume = {
    ...payload.resume,
    userId,
    downloadUrl: '',
  };

  saveLocalResume(userId, completeResume);
  clearResumesCache(userId);

  return completeResume;
}

// In-memory cache for user resumes
let inMemoryResumesCache: { userId: string; items: Resume[]; fetchedAt: number } | null = null;

export function clearResumesCache(userId?: string): void {
  if (!userId || (inMemoryResumesCache && inMemoryResumesCache.userId === userId)) {
    inMemoryResumesCache = null;
  }
}

export interface GetUserResumesOptions {
  userId?: string;
  timeoutMs?: number;
  throwOnError?: boolean;
  forceRefresh?: boolean;
  limitCount?: number;
}

/**
 * Retrieve resumes belonging to the currently authenticated user (or specified userId).
 * By default excludes soft-deleted resumes unless includeDeleted is true.
 * Features in-memory caching, bounded network timeout, resilient local fallback,
 * and safe schema sanitization.
 */
export async function getUserResumes(
  includeDeleted: boolean = false,
  options?: GetUserResumesOptions
): Promise<Resume[]> {
  const targetUid = options?.userId || auth.currentUser?.uid;
  if (!targetUid) {
    return [];
  }

  const timeoutMs = options?.timeoutMs || 3500;
  const forceRefresh = options?.forceRefresh || false;
  const throwOnError = options?.throwOnError ?? true;
  const effectiveLimit =
    typeof options?.limitCount === 'number' && options.limitCount > 0
      ? Math.min(options.limitCount, 200)
      : 100;

  // 1. In-memory cache check (freshness window: 60s)
  if (
    !forceRefresh &&
    inMemoryResumesCache &&
    inMemoryResumesCache.userId === targetUid &&
    Date.now() - inMemoryResumesCache.fetchedAt < 60000
  ) {
    return inMemoryResumesCache.items.filter((r) => includeDeleted || !r.deletedAt);
  }

  // 2. Query Firestore with bounded timeout
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            'Network request timed out while loading stored resumes. Please check your connection and retry.'
          )
        ),
      timeoutMs
    );
  });

  try {
    const resumesQuery = query(
      collection(db, 'resumes'),
      where('userId', '==', targetUid),
      limit(effectiveLimit)
    );

    const snapshot = (await Promise.race([getDocs(resumesQuery), timeoutPromise])) as any;
    const cloudResumes: Resume[] = [];

    if (snapshot && typeof snapshot.forEach === 'function') {
      snapshot.forEach((docSnap: any) => {
        if (!docSnap || (typeof docSnap.exists === 'function' && !docSnap.exists())) return;
        const data = docSnap.data() as Resume;
        if (!data || typeof data !== 'object') return;

        // Filter out soft-deleted resumes unless explicitly requested
        if (!includeDeleted && data.deletedAt) {
          return;
        }

        // Sanitize fields safely to handle missing or corrupted document data
        cloudResumes.push({
          ...data,
          id: docSnap.id || data.id,
          userId: targetUid,
          fileName: data.fileName || 'Untitled Resume',
          targetRole: data.targetRole || '',
          experienceLevel: data.experienceLevel || '',
          createdAt: data.createdAt || new Date().toISOString(),
          updatedAt: data.updatedAt || new Date().toISOString(),
        });
      });
    }

    // 3. Merge cloud resumes with any local records to preserve local-session resumes
    const locals = getLocalResumes(targetUid);
    const mergedMap = new Map<string, Resume>();
    locals.forEach((r) => {
      if (r && r.id) mergedMap.set(r.id, r);
    });

    cloudResumes.forEach((r) => {
      if (r && r.id) {
        mergedMap.set(r.id, r);
        saveLocalResume(targetUid, r);
      }
    });

    const combined = Array.from(mergedMap.values())
      .filter((r) => includeDeleted || !r.deletedAt)
      .sort((a, b) => {
        const timeA = new Date(String(a.createdAt || 0)).getTime();
        const timeB = new Date(String(b.createdAt || 0)).getTime();
        return timeB - timeA;
      });

    // Populate in-memory cache
    inMemoryResumesCache = {
      userId: targetUid,
      items: combined,
      fetchedAt: Date.now(),
    };

    return combined;
  } catch (error) {
    const classified = logFirestoreDiagnostic('ResumeService.getUserResumes', error);

    // Do not mask permanent authorization, invalid-query, or missing-index errors behind local cache
    if (!classified.shouldFallbackToLocal) {
      if (error instanceof Error) {
        throw error;
      }
      throw withErrorCause(new Error(classified.userMessage), error);
    }

    const locals = getLocalResumes(targetUid)
      .filter((r) => includeDeleted || !r.deletedAt)
      .sort((a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime());

    // If local cached records exist, return them gracefully for transient network/timeout errors
    if (locals.length > 0) {
      inMemoryResumesCache = {
        userId: targetUid,
        items: locals,
        fetchedAt: Date.now(),
      };
      return locals;
    }

    // If NO local records exist and throwOnError is enabled, throw so caller can display actionable error + retry
    if (throwOnError) {
      throw error;
    }

    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Retrieve active (non-soft-deleted) resumes for the authenticated user.
 */
export async function getActiveResumes(): Promise<Resume[]> {
  return getUserResumes(false);
}

/**
 * Retrieve the latest active resume uploaded by the current authenticated user.
 */
export async function getLatestResume(): Promise<Resume | null> {
  try {
    const resumes = await getUserResumes(false);
    return resumes.length > 0 ? resumes[0] : null;
  } catch (error) {
    console.error('Error fetching latest resume:', error);
    return null;
  }
}

/**
 * Fetch a specific resume by ID, verifying ownership.
 */
export async function getResume(
  resumeId: string,
  allowDeleted: boolean = false
): Promise<Resume | null> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }

  try {
    const docRef = doc(db, 'resumes', resumeId);
    const docSnap = await getDoc(docRef);

    if (docSnap.exists()) {
      const resume = docSnap.data() as Resume;
      if (resume.userId === currentUser.uid) {
        if (!allowDeleted && resume.deletedAt) {
          return null;
        }
        return {
          ...resume,
          id: docSnap.id,
        };
      }
    }
  } catch (error) {
    console.warn('[ResumeService] Firestore getResume deferred to localStore:', error);
  }

  const locals = getLocalResumes(currentUser.uid);
  const found = locals.find((r) => r.id === resumeId);
  if (found && found.userId === currentUser.uid) {
    if (!allowDeleted && found.deletedAt) return null;
    return found;
  }
  return null;
}

export class ResumeAccessError extends Error {
  code: string;
  constructor(message: string, code: string = 'ACCESS_ERROR') {
    super(message);
    this.name = 'ResumeAccessError';
    this.code = code;
  }
}

// In-memory text cache to prevent repeated re-extraction for the same resume
const resumeTextCache = new Map<string, string>();

export function clearResumeTextCache(resumeId?: string): void {
  if (resumeId) {
    resumeTextCache.delete(resumeId);
  } else {
    resumeTextCache.clear();
  }
}

/**
 * Retrieves the underlying File object for an uploaded resume.
 * Prioritizes authenticated Firebase Storage SDK (getBlob), with graceful fallback to downloadUrl.
 */
export async function retrieveResumeFile(resume: Resume): Promise<File> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ResumeAccessError('Your session has expired. Please sign in again.', 'UNAUTHENTICATED');
  }

  // Verify ownership of the resume record
  if (resume.userId && resume.userId !== currentUser.uid) {
    throw new ResumeAccessError('You do not have permission to access this resume.', 'PERMISSION_DENIED');
  }

  // 0. Authenticated Private Backend Storage Retrieval
  if (resume.storageProvider === 'backend_fs' || resume.storageProvider === 'tigris' || resume.storageKey) {
    if (resume.storageKey && !isAuthorizedStoragePath(currentUser.uid, resume.storageKey)) {
      throw new ResumeAccessError('You do not have permission to access this resume.', 'PERMISSION_DENIED');
    }

    const idToken = await currentUser.getIdToken();
    const fetchController = new AbortController();
    const timer = setTimeout(() => fetchController.abort(), 10000);
    let response: Response;
    try {
      response = await fetch(buildApiUrl(`/api/resumes/${encodeURIComponent(resume.id)}/download`), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
        signal: fetchController.signal,
      });
    } catch (fetchErr: any) {
      if (fetchErr?.name === 'AbortError') {
        throw new ResumeAccessError('Private resume download timed out. Please check your connection.', 'TIMEOUT');
      }
      throw new ResumeAccessError('The file could not be downloaded because of a network error.', 'NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401) {
      throw new ResumeAccessError('Your session has expired. Please sign in again.', 'UNAUTHENTICATED');
    }
    if (response.status === 403) {
      throw new ResumeAccessError('You do not have permission to access this resume.', 'PERMISSION_DENIED');
    }
    if (response.status === 404) {
      throw new ResumeAccessError('This resume file could not be found in storage. Please upload it again.', 'OBJECT_NOT_FOUND');
    }
    if (!response.ok) {
      throw new ResumeAccessError(`Failed to download resume file (HTTP ${response.status}).`, 'NETWORK_ERROR');
    }

    const blob = await response.blob();
    const isDocx = resume.fileName.toLowerCase().endsWith('.docx');
    const mimeType =
      blob.type ||
      (isDocx
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf');
    return new File([blob], resume.fileName, { type: mimeType });
  }

  // 1. Legacy Authenticated Firebase Storage SDK Retrieval via storagePath
  if (resume.storagePath) {
    if (!isAuthorizedStoragePath(currentUser.uid, resume.storagePath)) {
      throw new ResumeAccessError('You do not have permission to access this resume.', 'PERMISSION_DENIED');
    }

    try {
      const [{ ref: storageRef, getBlob }, { storage }] = await Promise.all([
        import('firebase/storage'),
        import('../lib/firebase/storage'),
      ]);
      const fileRef = storageRef(storage, resume.storagePath);
      let blobTimer: NodeJS.Timeout | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        blobTimer = setTimeout(
          () => reject(new ResumeAccessError('Cloud storage retrieval timed out.', 'TIMEOUT')),
          8000
        );
      });

      const blob = await Promise.race([getBlob(fileRef), timeoutPromise]);
      if (blobTimer) clearTimeout(blobTimer);

      const isDocx = resume.fileName.toLowerCase().endsWith('.docx');
      const mimeType =
        blob.type ||
        (isDocx
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/pdf');

      return new File([blob], resume.fileName, { type: mimeType });
    } catch (storageErr: any) {
      console.warn('[ResumeService] Storage SDK getBlob failed, checking downloadUrl fallback:', storageErr?.code || storageErr?.message);

      if (storageErr?.code === 'storage/object-not-found') {
        if (!resume.downloadUrl) {
          throw new ResumeAccessError('This resume file could not be found in cloud storage. Please upload it again.', 'OBJECT_NOT_FOUND');
        }
      } else if (storageErr?.code === 'storage/unauthorized') {
        throw new ResumeAccessError('You do not have permission to access this resume.', 'PERMISSION_DENIED');
      } else if (storageErr?.code === 'storage/unauthenticated') {
        throw new ResumeAccessError('Your session has expired. Please sign in again.', 'UNAUTHENTICATED');
      }
    }
  }

  // 2. Fallback to downloadUrl if available
  if (resume.downloadUrl) {
    try {
      const fetchController = new AbortController();
      const timer = setTimeout(() => fetchController.abort(), 8000);
      let response: Response;
      try {
        response = await fetch(resume.downloadUrl, { signal: fetchController.signal });
      } finally {
        clearTimeout(timer);
      }

      if (response.status === 404) {
        throw new ResumeAccessError('This resume file could not be found. Please upload it again.', 'OBJECT_NOT_FOUND');
      }
      if (response.status === 403 || response.status === 401) {
        throw new ResumeAccessError('You do not have permission to access this resume.', 'PERMISSION_DENIED');
      }
      if (!response.ok) {
        throw new ResumeAccessError(`Failed to download resume file (HTTP ${response.status}).`, 'NETWORK_ERROR');
      }

      const blob = await response.blob();
      const isDocx = resume.fileName.toLowerCase().endsWith('.docx');
      const mimeType =
        blob.type ||
        (isDocx
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/pdf');

      return new File([blob], resume.fileName, { type: mimeType });
    } catch (fetchErr: any) {
      if (fetchErr instanceof ResumeAccessError) throw fetchErr;
      if (fetchErr?.name === 'AbortError') {
        throw new ResumeAccessError('The resume file download timed out. Please check your connection.', 'TIMEOUT');
      }
      throw new ResumeAccessError('The file could not be downloaded because of a network error. Please check your connection.', 'NETWORK_ERROR');
    }
  }

  // 3. Local-only metadata with no cloud file
  throw new ResumeAccessError(
    'This resume was saved locally without cloud file content. Please re-upload your resume on the Resume Analyzer page.',
    'LOCAL_ONLY_NO_FILE'
  );
}

/**
 * Resolves real resume text for AI compatibility matching.
 * Tries cloud Storage SDK retrieval, downloadUrl, and associated local analysis snapshots.
 * Guarantees that empty, missing, or corrupt resumes fail fast with clear actionable errors,
 * and never substitutes fake or sample data.
 */
export async function resolveResumeText(resume: Resume): Promise<string> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ResumeAccessError('Your session has expired. Please sign in again.', 'UNAUTHENTICATED');
  }

  // Check cache first to avoid re-downloading/re-parsing in same session
  if (resume.id && resumeTextCache.has(resume.id)) {
    const cached = resumeTextCache.get(resume.id)!;
    if (cached && cached.trim().length >= 20) {
      return cached;
    }
  }

  let fileRetrievalError: Error | null = null;
  let file: File | null = null;

  try {
    file = await retrieveResumeFile(resume);
  } catch (err: any) {
    fileRetrievalError = err;
  }

  // If file was retrieved from Storage SDK or URL, extract text using parser
  if (file) {
    const extractResult = await extractResumeText(file);
    if (!extractResult.success) {
      throw new ResumeAccessError(
        extractResult.error || 'The resume was retrieved, but its text could not be extracted.',
        'EXTRACTION_FAILED'
      );
    }

    const cleanText = extractResult.text?.trim() || '';
    if (cleanText.length < 20) {
      throw new ResumeAccessError(
        'The resume was retrieved, but contains insufficient readable text (minimum 20 characters required).',
        'INSUFFICIENT_TEXT'
      );
    }

    resumeTextCache.set(resume.id, cleanText);
    return cleanText;
  }

  // For backend-stored resumes, also try authenticated server-side text extraction endpoint
  if (
    (resume.storageProvider === 'backend_fs' || resume.storageProvider === 'tigris' || resume.storageKey) &&
    !(fileRetrievalError instanceof ResumeAccessError &&
      (fileRetrievalError.code === 'PERMISSION_DENIED' || fileRetrievalError.code === 'UNAUTHENTICATED'))
  ) {
    try {
      const idToken = await currentUser.getIdToken();
      const textRes = await fetch(buildApiUrl(`/api/resumes/${encodeURIComponent(resume.id)}/text`), {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      if (textRes.ok) {
        const textData = (await textRes.json()) as { text?: string };
        const cleanServerText = textData?.text?.trim() || '';
        if (cleanServerText.length >= 20) {
          resumeTextCache.set(resume.id, cleanServerText);
          return cleanServerText;
        }
      }
    } catch {
      // Fall through to local analysis snapshot check
    }
  }

  // If cloud storage file was inaccessible or this is a local session resume,
  // resolve genuine extracted text from prior analysis records for this user
  const localAnalyses = getLocalAnalyses(currentUser.uid);
  const matchedAnalysis =
    localAnalyses.find(
      (a) => a.resumeId === resume.id && a.extractedText && a.extractedText.trim().length >= 20
    ) ||
    localAnalyses.find(
      (a) =>
        a.resumeFileName === resume.fileName &&
        a.extractedText &&
        a.extractedText.trim().length >= 20
    );

  if (matchedAnalysis && matchedAnalysis.extractedText) {
    const resolvedText = matchedAnalysis.extractedText.trim();
    if (resolvedText.length >= 20) {
      resumeTextCache.set(resume.id, resolvedText);
      return resolvedText;
    }
  }

  // If file was not retrievable and no local text snapshot exists, report the real failure
  if (fileRetrievalError instanceof ResumeAccessError) {
    throw fileRetrievalError;
  }

  throw new ResumeAccessError(
    'Unable to access this resume. The file is not available in cloud storage and no local text was found. Please upload it again.',
    'NOT_FOUND'
  );
}

/**
 * Update editable metadata of an existing resume.
 */
export async function updateResume(
  resumeId: string,
  updates: Partial<Omit<Resume, 'id' | 'userId' | 'storagePath' | 'createdAt'>>
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }

  try {
    const existing = await getResume(resumeId, true);
    if (!existing) {
      throw new Error('Resume not found.');
    }

    const docRef = doc(db, 'resumes', resumeId);
    await updateDoc(docRef, {
      ...updates,
      updatedAt: serverTimestamp(),
    });

    saveLocalResume(currentUser.uid, {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Error updating resume metadata:', error);
    throw error;
  }
}

/**
 * Replace the file content and metadata of an existing resume.
 * Old analyses referencing this resume preserve their historical snapshot data.
 */
export async function replaceResume(
  resumeId: string,
  newFile: File,
  options?: Partial<UploadResumeOptions>
): Promise<Resume> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }

  const existing = await getResume(resumeId, true);
  if (!existing) {
    throw new Error('Resume to replace does not exist.');
  }

  const validation = validateResumeFile(newFile);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid resume file.');
  }

  const idToken = await currentUser.getIdToken();
  const formData = new FormData();
  formData.append('resume', newFile);
  if (options?.targetRole !== undefined) {
    formData.append('targetRole', options.targetRole.trim());
  }
  if (options?.experienceLevel !== undefined) {
    formData.append('experienceLevel', options.experienceLevel.trim());
  }
  if (options?.jobDescription !== undefined) {
    formData.append('jobDescription', options.jobDescription.trim());
  }

  const timeoutMs = computeResumeUploadTimeoutMs(newFile.size);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetch(buildApiUrl(`/api/resumes/${encodeURIComponent(resumeId)}`), {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      body: formData,
      signal: controller.signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(
        `Resume replacement timed out after ${Math.round(timeoutMs / 1000)} seconds. Please try again.`
      );
    }
    const msg = err instanceof Error ? err.message : 'Network error during resume replacement';
    throw new Error(`Unable to replace resume: ${msg}`);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const msg = await parseResumeApiError(response, 'Unable to replace resume. Please try again.');
    throw new Error(msg);
  }

  const payload = (await response.json()) as { resume?: Resume };
  if (!payload?.resume) {
    throw new Error('Unable to replace resume. Invalid server response.');
  }

  const updatedResume: Resume = {
    ...payload.resume,
    userId: currentUser.uid,
    downloadUrl: '',
  };

  saveLocalResume(currentUser.uid, updatedResume);
  clearResumesCache(currentUser.uid);
  clearResumeTextCache(resumeId);
  return updatedResume;
}

/**
 * Soft deletes a resume by setting deletedAt timestamp.
 * Preserves the Firestore record for historical analysis references.
 */
export async function softDeleteResume(resumeId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }

  const existing = await getResume(resumeId, true);
  if (!existing) {
    throw new Error('Resume not found or access denied.');
  }

  const docRef = doc(db, 'resumes', resumeId);
  await updateDoc(docRef, {
    deletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Restores a soft-deleted resume back to active status.
 */
export async function restoreResume(resumeId: string): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required.');
  }

  const existing = await getResume(resumeId, true);
  if (!existing) {
    throw new Error('Resume not found or access denied.');
  }

  const docRef = doc(db, 'resumes', resumeId);
  await updateDoc(docRef, {
    deletedAt: null,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Safely deletes a user's resume according to historical relationship rules:
 * - If historical analyses reference this resume, it performs a soft delete (setting deletedAt)
 *   so that historical analysis records remain valid and unbroken.
 * - If no analyses reference this resume or forcePermanent is requested, it permanently
 *   removes the Storage file and Firestore metadata record.
 */
export async function deleteResume(
  resumeId: string,
  options?: { forcePermanent?: boolean }
): Promise<{ softDeleted: boolean }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to delete resume.');
  }

  try {
    const existing = await getResume(resumeId, true);
    if (!existing) {
      deleteLocalResume(currentUser.uid, resumeId);
      clearResumesCache(currentUser.uid);
      clearResumeTextCache(resumeId);
      if (!resumeId.startsWith('local-')) {
        await deleteDoc(doc(db, 'resumes', resumeId)).catch(() => {});
      }
      return { softDeleted: false };
    }

    // Backend-managed private storage deletion (preserves soft-delete vs reference-counted hard delete)
    if (existing.storageProvider === 'backend_fs' || existing.storageProvider === 'tigris' || existing.storageKey) {
      const idToken = await currentUser.getIdToken();
      const forceQuery = options?.forcePermanent ? '?forcePermanent=true' : '';
      const delController = new AbortController();
      const delTimer = setTimeout(() => delController.abort(), 5000);
      let delRes: Response | null = null;
      let backendSoftDeleted = false;

      try {
        delRes = await fetch(
          buildApiUrl(`/api/resumes/${encodeURIComponent(resumeId)}${forceQuery}`),
          {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
            signal: delController.signal,
          }
        );

        if (delRes.ok) {
          const delBody = (await delRes.json()) as { softDeleted?: boolean };
          backendSoftDeleted = Boolean(delBody.softDeleted);
        } else if (delRes.status !== 404) {
          const errMsg = await parseResumeApiError(
            delRes,
            'Unable to delete resume from private storage.'
          );
          throw new Error(errMsg);
        }
      } catch (fetchErr: any) {
        if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
          throw new Error('Delete request timed out. Please try again.');
        }
        throw fetchErr;
      } finally {
        clearTimeout(delTimer);
      }

      deleteLocalResume(currentUser.uid, resumeId);
      clearResumesCache(currentUser.uid);
      clearResumeTextCache(resumeId);
      return { softDeleted: backendSoftDeleted };
    }

    // Legacy Firebase Storage / Firestore record deletion
    const relatedAnalyses = await getAnalysesForResume(resumeId);

    if (relatedAnalyses.length > 0 && !options?.forcePermanent) {
      // Soft-delete to protect historical analysis records
      const docRef = doc(db, 'resumes', resumeId);
      await updateDoc(docRef, {
        deletedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      deleteLocalResume(currentUser.uid, resumeId);
      clearResumesCache(currentUser.uid);
      clearResumeTextCache(resumeId);
      return { softDeleted: true };
    }

    // Permanent hard deletion for legacy Storage files
    if (
      existing.storagePath &&
      isAuthorizedStoragePath(currentUser.uid, existing.storagePath)
    ) {
      try {
        const [{ ref: storageRef, deleteObject }, { storage }] = await Promise.all([
          import('firebase/storage'),
          import('../lib/firebase/storage'),
        ]);
        const fileRef = storageRef(storage, existing.storagePath);
        await deleteObject(fileRef);
      } catch (storageErr: any) {
        if (storageErr?.code !== 'storage/object-not-found') {
          console.warn('Legacy Storage file deletion note:', storageErr);
        }
      }
    }

    const docRef = doc(db, 'resumes', resumeId);
    await deleteDoc(docRef);
    deleteLocalResume(currentUser.uid, resumeId);
    clearResumesCache(currentUser.uid);
    clearResumeTextCache(resumeId);
    return { softDeleted: false };
  } catch (error) {
    if (resumeId.startsWith('local-')) {
      deleteLocalResume(currentUser.uid, resumeId);
      clearResumesCache(currentUser.uid);
      clearResumeTextCache(resumeId);
      return { softDeleted: false };
    }
    throw error;
  }
}
