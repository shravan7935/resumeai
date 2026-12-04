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
  serverTimestamp,
} from 'firebase/firestore';
import {
  ref as storageRef,
  uploadBytes,
  getDownloadURL,
  deleteObject,
  getBlob,
} from 'firebase/storage';
import { auth } from '../lib/firebase/auth';
import { db } from '../lib/firebase/firestore';
import { storage } from '../lib/firebase/storage';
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
}

/**
 * Validates that a storage path is safely isolated under the authenticated user's directory.
 */
export function isAuthorizedStoragePath(userId: string, path: string): boolean {
  if (!userId || !path) return false;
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

  if (file.size > MAX_RESUME_FILE_SIZE) {
    return {
      valid: false,
      error: 'File size exceeds the 5 MB limit.',
    };
  }

  return { valid: true };
}

/**
 * Upload a resume file to Firebase Storage and save metadata in Firestore.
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

  // Generate unique document ID in 'resumes' collection
  const resumeDocRef = doc(collection(db, 'resumes'));
  const resumeId = resumeDocRef.id;

  // Sanitize filename and construct isolated storage path
  const cleanFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath = `users/${userId}/resumes/${resumeId}/${cleanFileName}`;

  const contentType =
    file.type ||
    (file.name.toLowerCase().endsWith('.pdf')
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');

  const fileRef = storageRef(storage, storagePath);
  let uploadSucceeded = false;

  // Add timeout wrapper so uploadBytes never hangs indefinitely
  const uploadWithTimeout = async () => {
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error('Cloud storage upload timed out after 12 seconds.')),
        12000
      );
    });

    try {
      const uploadPromise = uploadBytes(fileRef, file, {
        contentType,
        customMetadata: {
          userId,
          resumeId,
          originalName: file.name,
        },
      });
      return await Promise.race([uploadPromise, timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  try {
    // 1. Upload to Firebase Storage with bounded timeout
    const uploadResult = await uploadWithTimeout();
    uploadSucceeded = true;

    // 2. Obtain download URL with timeout
    let downloadTimer: NodeJS.Timeout | undefined;
    const downloadTimeout = new Promise<never>((_, reject) => {
      downloadTimer = setTimeout(
        () => reject(new Error('Fetching download URL timed out.')),
        8000
      );
    });
    let downloadUrl = '';
    try {
      downloadUrl = await Promise.race([getDownloadURL(uploadResult.ref), downloadTimeout]);
    } finally {
      if (downloadTimer) clearTimeout(downloadTimer);
    }

    // 3. Create Firestore metadata record
    const resumeData = {
      id: resumeId,
      userId,
      fileName: file.name,
      fileType: contentType,
      fileSize: file.size,
      storagePath,
      downloadUrl,
      targetRole: options.targetRole.trim(),
      experienceLevel: options.experienceLevel.trim(),
      jobDescription: options.jobDescription?.trim() || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    let setDocTimer: NodeJS.Timeout | undefined;
    const setDocTimeout = new Promise<never>((_, reject) => {
      setDocTimer = setTimeout(
        () => reject(new Error('Saving resume metadata timed out.')),
        8000
      );
    });
    try {
      await Promise.race([setDoc(resumeDocRef, resumeData), setDocTimeout]);
    } finally {
      if (setDocTimer) clearTimeout(setDocTimer);
    }

    const completeResume: Resume = {
      ...resumeData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Cache locally for offline resilience only after successful cloud save
    saveLocalResume(userId, completeResume);
    clearResumesCache(userId);

    return completeResume;
  } catch (firebaseError: unknown) {
    // If Storage upload succeeded, but Firestore write failed, perform safe cleanup
    // so no orphaned files remain in Firebase Storage
    if (uploadSucceeded) {
      try {
        await deleteObject(fileRef);
        console.warn(`[ResumeService] Cleaned up orphaned Storage file at ${storagePath} after Firestore failure.`);
      } catch (cleanupErr) {
        console.error(`[ResumeService] Failed to clean up orphaned Storage file at ${storagePath}:`, cleanupErr);
      }
    }

    const message = firebaseError instanceof Error ? firebaseError.message : 'Unknown cloud storage failure';
    console.error('[ResumeService] uploadResume failure:', message);
    throw new Error(`Resume upload failed: ${message}`);
  }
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
      where('userId', '==', targetUid)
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
    console.warn('[ResumeService] Firestore getUserResumes deferred to localStore:', error);

    const locals = getLocalResumes(targetUid)
      .filter((r) => includeDeleted || !r.deletedAt)
      .sort((a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime());

    // If local cached records exist, return them gracefully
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

  // 1. Authenticated Storage SDK Retrieval via storagePath
  if (resume.storagePath) {
    if (!isAuthorizedStoragePath(currentUser.uid, resume.storagePath)) {
      throw new ResumeAccessError('You do not have permission to access this resume.', 'PERMISSION_DENIED');
    }

    try {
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

  const userId = currentUser.uid;
  const cleanFileName = newFile.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const newStoragePath = `users/${userId}/resumes/${resumeId}/${cleanFileName}`;

  try {
    // 1. Upload new file
    const fileRef = storageRef(storage, newStoragePath);
    const uploadResult = await uploadBytes(fileRef, newFile, {
      contentType:
        newFile.type ||
        (newFile.name.endsWith('.pdf')
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
      customMetadata: {
        userId,
        resumeId,
        originalName: newFile.name,
      },
    });

    const downloadUrl = await getDownloadURL(uploadResult.ref);

    // 2. Safely remove old storage file if the path changed
    if (
      existing.storagePath &&
      existing.storagePath !== newStoragePath &&
      isAuthorizedStoragePath(userId, existing.storagePath)
    ) {
      try {
        const oldFileRef = storageRef(storage, existing.storagePath);
        await deleteObject(oldFileRef);
      } catch (err) {
        console.warn('Could not clean up prior file path:', err);
      }
    }

    // 3. Update Firestore record
    const updatedRecord: Partial<Resume> = {
      fileName: newFile.name,
      fileType:
        newFile.type ||
        (newFile.name.endsWith('.pdf')
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
      fileSize: newFile.size,
      storagePath: newStoragePath,
      downloadUrl,
      targetRole: options?.targetRole ? options.targetRole.trim() : existing.targetRole,
      experienceLevel: options?.experienceLevel
        ? options.experienceLevel.trim()
        : existing.experienceLevel,
      jobDescription:
        options?.jobDescription !== undefined
          ? options.jobDescription.trim()
          : existing.jobDescription,
      deletedAt: null, // Reactivate if it was soft-deleted
      updatedAt: serverTimestamp(),
    };

    const docRef = doc(db, 'resumes', resumeId);
    await updateDoc(docRef, updatedRecord);
    clearResumeTextCache(resumeId);

    return {
      ...existing,
      ...updatedRecord,
      id: resumeId,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    console.error('Error replacing resume:', error);
    throw new Error('Unable to replace resume. Please try again.');
  }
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
      throw new Error('Resume not found or access denied.');
    }

    // Check if any analyses reference this resume
    const relatedAnalyses = await getAnalysesForResume(resumeId);

    if (relatedAnalyses.length > 0 && !options?.forcePermanent) {
      // Soft-delete to protect historical analysis records
      const docRef = doc(db, 'resumes', resumeId);
      await updateDoc(docRef, {
        deletedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { softDeleted: true };
    }

    // Permanent hard deletion
    if (
      existing.storagePath &&
      isAuthorizedStoragePath(currentUser.uid, existing.storagePath)
    ) {
      try {
        const fileRef = storageRef(storage, existing.storagePath);
        await deleteObject(fileRef);
      } catch (storageErr) {
        console.warn('Storage file deletion note:', storageErr);
      }
    }

    const docRef = doc(db, 'resumes', resumeId);
    await deleteDoc(docRef);
    deleteLocalResume(currentUser.uid, resumeId);
    clearResumesCache(currentUser.uid);
    clearResumeTextCache(resumeId);
    return { softDeleted: false };
  } catch (error) {
    console.warn('[ResumeService] Error deleting resume from Firestore, purging local record:', error);
    deleteLocalResume(currentUser.uid, resumeId);
    clearResumesCache(currentUser.uid);
    clearResumeTextCache(resumeId);
    return { softDeleted: false };
  }
}
