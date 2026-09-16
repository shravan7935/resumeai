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
} from 'firebase/storage';
import { auth } from '../lib/firebase/auth';
import { db } from '../lib/firebase/firestore';
import { storage } from '../lib/firebase/storage';
import { Resume } from '../types';
import { getAnalysesForResume } from './analysisService';
import {
  saveLocalResume,
  getLocalResumes,
  deleteLocalResume,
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

    const localResumeData: Resume = {
      id: resumeId,
      userId,
      fileName: file.name,
      fileType:
        file.type ||
        (file.name.endsWith('.pdf')
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
      fileSize: file.size,
      storagePath,
      downloadUrl: typeof URL !== 'undefined' ? URL.createObjectURL(file) : '',
      targetRole: options.targetRole.trim(),
      experienceLevel: options.experienceLevel.trim(),
      jobDescription: options.jobDescription?.trim() || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      // 1. Upload to Firebase Storage
      const fileRef = storageRef(storage, storagePath);
      const uploadResult = await uploadBytes(fileRef, file, {
        contentType:
          file.type ||
          (file.name.endsWith('.pdf')
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
        customMetadata: {
          userId,
          resumeId,
          originalName: file.name,
        },
      });

      // 2. Obtain download URL
      const downloadUrl = await getDownloadURL(uploadResult.ref);

      // 3. Create Firestore metadata record
      const resumeData: Resume = {
        ...localResumeData,
        downloadUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(resumeDocRef, resumeData);
      saveLocalResume(userId, { ...resumeData, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });

      return {
        ...resumeData,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    } catch (firebaseError) {
      console.warn('[ResumeService] Firebase resume storage deferred to localStore:', firebaseError);
      saveLocalResume(userId, localResumeData);
      return localResumeData;
    }
}

/**
 * Retrieve resumes belonging to the currently authenticated user.
 * By default excludes soft-deleted resumes unless includeDeleted is true.
 */
export async function getUserResumes(includeDeleted: boolean = false): Promise<Resume[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return [];
  }

  const userId = currentUser.uid;

  try {
    const resumesQuery = query(
      collection(db, 'resumes'),
      where('userId', '==', userId)
    );

    const snapshot = await getDocs(resumesQuery);
    const resumes: Resume[] = [];

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Resume;
      // Filter out soft-deleted resumes unless explicitly requested
      if (!includeDeleted && data.deletedAt) {
        return;
      }
      resumes.push({
        ...data,
        id: docSnap.id,
      });
    });

    if (resumes.length > 0) {
      resumes.forEach((r) => saveLocalResume(userId, r));
      return resumes.sort((a, b) => {
        const timeA = new Date(String(a.createdAt || 0)).getTime();
        const timeB = new Date(String(b.createdAt || 0)).getTime();
        return timeB - timeA;
      });
    }
  } catch (error) {
    console.warn('[ResumeService] Firestore getUserResumes deferred to localStore:', error);
  }

  const locals = getLocalResumes(userId);
  return locals
    .filter((r) => includeDeleted || !r.deletedAt)
    .sort((a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime());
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
  if (found) {
    if (!allowDeleted && found.deletedAt) return null;
    return found;
  }
  return null;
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
    return { softDeleted: false };
  } catch (error) {
    console.warn('[ResumeService] Error deleting resume from Firestore, purging local record:', error);
    deleteLocalResume(currentUser.uid, resumeId);
    return { softDeleted: false };
  }
}
