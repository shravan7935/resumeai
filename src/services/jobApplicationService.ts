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
import {
  JobApplication,
  JobApplicationCreateInput,
  JobApplicationUpdateInput,
  JobApplicationStatus,
  JobApplicationStats,
  JobApplicationFilterOptions,
} from '../types';
import {
  saveLocalJobApplication,
  getLocalJobApplications,
  updateLocalJobApplication,
  deleteLocalJobApplication,
  getActiveLocalUser,
} from '../lib/storage/localStore';

export class JobApplicationError extends Error {
  statusCode?: number;
  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'JobApplicationError';
    this.statusCode = statusCode;
  }
}

/**
 * Validates a web URL safely.
 */
export function isValidUrl(urlString?: string): boolean {
  if (!urlString || !urlString.trim()) return true;
  try {
    const url = new URL(urlString.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates an email address format.
 */
export function isValidEmail(emailString?: string): boolean {
  if (!emailString || !emailString.trim()) return true;
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(emailString.trim());
}

/**
 * Normalizes date comparisons (checks if given date is today or in future).
 */
export function isUpcomingDate(dateString?: string): boolean {
  if (!dateString) return false;
  try {
    const target = new Date(dateString);
    if (isNaN(target.getTime())) return false;
    const now = new Date();
    // Compare at day boundary (start of today)
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return target.getTime() >= todayStart;
  } catch {
    return false;
  }
}

/**
 * Formats date and time into a friendly string.
 */
export function formatFriendlyDate(dateString?: string, includeTime = false): string {
  if (!dateString) return 'Not set';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;

    const options: Intl.DateTimeFormatOptions = {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      ...(includeTime ? { hour: 'numeric', minute: '2-digit' } : {}),
    };
    return d.toLocaleDateString('en-US', options);
  } catch {
    return dateString;
  }
}

/**
 * Generates an internal unique document ID.
 */
function generateApplicationId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `app_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `app_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Retrieves all saved job applications for the current user.
 */
export async function getUserJobApplications(limitCount: number = 100): Promise<JobApplication[]> {
  const currentUser = auth.currentUser;
  const effectiveLimit = Math.max(1, Math.min(200, limitCount));

  if (!currentUser) {
    const activeLocal = getActiveLocalUser();
    if (activeLocal) {
      return getLocalJobApplications(activeLocal.uid);
    }
    return [];
  }

  try {
    const q = query(
      collection(db, 'jobApplications'),
      where('userId', '==', currentUser.uid),
      orderBy('updatedAt', 'desc'),
      limit(effectiveLimit)
    );

    const snapshot = await getDocs(q);
    const applications: JobApplication[] = [];

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as JobApplication;
      applications.push({
        ...data,
        id: docSnap.id,
      });
    });

    // Cache to localStore for offline resilience
    applications.forEach((app) => saveLocalJobApplication(currentUser.uid, app));
    return applications;
  } catch (err) {
    console.warn('[JobApplicationService] Firestore query with composite order fallback:', err);
    try {
      const fallbackQuery = query(
        collection(db, 'jobApplications'),
        where('userId', '==', currentUser.uid),
        limit(effectiveLimit)
      );

      const snapshot = await getDocs(fallbackQuery);
      const applications: JobApplication[] = [];

      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as JobApplication;
        applications.push({
          ...data,
          id: docSnap.id,
        });
      });

      // In-memory sort by updatedAt descending
      applications.sort((a, b) => {
        const timeA = new Date((a.updatedAt as string) || (a.createdAt as string) || 0).getTime();
        const timeB = new Date((b.updatedAt as string) || (b.createdAt as string) || 0).getTime();
        return timeB - timeA;
      });

      applications.forEach((app) => saveLocalJobApplication(currentUser.uid, app));
      return applications;
    } catch (fallbackErr) {
      console.warn('[JobApplicationService] Firestore query failed, falling back to localStore:', fallbackErr);
      return getLocalJobApplications(currentUser.uid);
    }
  }
}

/**
 * Retrieves a single job application by document ID.
 */
export async function getJobApplicationById(id: string): Promise<JobApplication | null> {
  const currentUser = auth.currentUser;

  if (!currentUser) {
    const activeLocal = getActiveLocalUser();
    if (activeLocal) {
      const locals = getLocalJobApplications(activeLocal.uid);
      return locals.find((a) => a.id === id) || null;
    }
    return null;
  }

  try {
    const docRef = doc(db, 'jobApplications', id);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const data = snap.data() as JobApplication;
      if (data.userId === currentUser.uid) {
        return { ...data, id: snap.id };
      }
    }
  } catch (err) {
    console.warn('[JobApplicationService] Firestore getDoc failed, checking localStore:', err);
  }

  const locals = getLocalJobApplications(currentUser.uid);
  return locals.find((a) => a.id === id) || null;
}

/**
 * Creates and persists a new job application record.
 */
export async function createJobApplication(
  input: JobApplicationCreateInput
): Promise<JobApplication> {
  const currentUser = auth.currentUser;
  const userId = currentUser ? currentUser.uid : getActiveLocalUser()?.uid;

  if (!userId) {
    throw new JobApplicationError('You must be signed in to add job applications.', 401);
  }

  if (!input.company || !input.company.trim()) {
    throw new JobApplicationError('Company name is required.', 400);
  }

  if (!input.jobTitle || !input.jobTitle.trim()) {
    throw new JobApplicationError('Job title is required.', 400);
  }

  if (input.jobUrl && !isValidUrl(input.jobUrl)) {
    throw new JobApplicationError('Please enter a valid job posting URL (e.g., https://...).', 400);
  }

  if (input.contactEmail && !isValidEmail(input.contactEmail)) {
    throw new JobApplicationError('Please enter a valid contact email address.', 400);
  }

  const validStatuses: JobApplicationStatus[] = [
    'interested',
    'applied',
    'assessment',
    'interview',
    'offer',
    'rejected',
    'withdrawn',
  ];

  const status: JobApplicationStatus = validStatuses.includes(input.status)
    ? input.status
    : 'applied';

  const newId = generateApplicationId();
  const nowIso = new Date().toISOString();

  const newApplication: JobApplication = {
    id: newId,
    userId,
    company: input.company.trim(),
    jobTitle: input.jobTitle.trim(),
    status,
    jobUrl: input.jobUrl?.trim() || undefined,
    location: input.location?.trim() || undefined,
    workArrangement: input.workArrangement || undefined,
    dateApplied: input.dateApplied?.trim() || (status === 'applied' ? nowIso.split('T')[0] : undefined),
    salaryRange: input.salaryRange?.trim() || undefined,
    jobDescription: input.jobDescription?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    followUpDate: input.followUpDate?.trim() || undefined,
    interviewDate: input.interviewDate?.trim() || undefined,
    contactName: input.contactName?.trim() || undefined,
    contactEmail: input.contactEmail?.trim() || undefined,
    resumeId: input.resumeId || undefined,
    resumeFileName: input.resumeFileName || undefined,
    coverLetterId: input.coverLetterId || undefined,
    coverLetterTitle: input.coverLetterTitle || undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // 1. Persist to Firestore if user is authenticated with Firebase
  if (currentUser) {
    try {
      const docRef = doc(db, 'jobApplications', newId);
      const firestorePayload: Record<string, unknown> = {
        ...newApplication,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(docRef, firestorePayload);
      saveLocalJobApplication(userId, newApplication);
      return newApplication;
    } catch (err) {
      console.error('[JobApplicationService] Firestore setDoc failed:', err);
      throw new JobApplicationError('Failed to save job application to cloud storage.', 500);
    }
  }

  // Local-only mode for unauthenticated users
  saveLocalJobApplication(userId, newApplication);
  return newApplication;
}

/**
 * Updates an existing job application in-place without creating duplicates.
 */
export async function updateJobApplication(
  id: string,
  updates: JobApplicationUpdateInput
): Promise<JobApplication> {
  const currentUser = auth.currentUser;
  const userId = currentUser ? currentUser.uid : getActiveLocalUser()?.uid;

  if (!userId) {
    throw new JobApplicationError('You must be signed in to edit job applications.', 401);
  }

  const existing = await getJobApplicationById(id);
  if (!existing) {
    throw new JobApplicationError('Job application not found.', 404);
  }

  if (existing.userId !== userId) {
    throw new JobApplicationError('Unauthorized: You cannot modify this application.', 403);
  }

  if (updates.company !== undefined && !updates.company.trim()) {
    throw new JobApplicationError('Company name cannot be empty.', 400);
  }

  if (updates.jobTitle !== undefined && !updates.jobTitle.trim()) {
    throw new JobApplicationError('Job title cannot be empty.', 400);
  }

  if (updates.jobUrl !== undefined && updates.jobUrl.trim() && !isValidUrl(updates.jobUrl)) {
    throw new JobApplicationError('Please enter a valid URL (e.g., https://...).', 400);
  }

  if (updates.contactEmail !== undefined && updates.contactEmail.trim() && !isValidEmail(updates.contactEmail)) {
    throw new JobApplicationError('Please enter a valid email address.', 400);
  }

  const sanitizedUpdates: Partial<JobApplication> = {};
  if (updates.company !== undefined) sanitizedUpdates.company = updates.company.trim();
  if (updates.jobTitle !== undefined) sanitizedUpdates.jobTitle = updates.jobTitle.trim();
  if (updates.status !== undefined) sanitizedUpdates.status = updates.status;
  if (updates.jobUrl !== undefined) sanitizedUpdates.jobUrl = updates.jobUrl.trim() || undefined;
  if (updates.location !== undefined) sanitizedUpdates.location = updates.location.trim() || undefined;
  if (updates.workArrangement !== undefined) sanitizedUpdates.workArrangement = updates.workArrangement || undefined;
  if (updates.dateApplied !== undefined) sanitizedUpdates.dateApplied = updates.dateApplied.trim() || undefined;
  if (updates.salaryRange !== undefined) sanitizedUpdates.salaryRange = updates.salaryRange.trim() || undefined;
  if (updates.jobDescription !== undefined) sanitizedUpdates.jobDescription = updates.jobDescription.trim() || undefined;
  if (updates.notes !== undefined) sanitizedUpdates.notes = updates.notes.trim() || undefined;
  if (updates.followUpDate !== undefined) sanitizedUpdates.followUpDate = updates.followUpDate.trim() || undefined;
  if (updates.interviewDate !== undefined) sanitizedUpdates.interviewDate = updates.interviewDate.trim() || undefined;
  if (updates.contactName !== undefined) sanitizedUpdates.contactName = updates.contactName.trim() || undefined;
  if (updates.contactEmail !== undefined) sanitizedUpdates.contactEmail = updates.contactEmail.trim() || undefined;
  if (updates.resumeId !== undefined) sanitizedUpdates.resumeId = updates.resumeId || undefined;
  if (updates.resumeFileName !== undefined) sanitizedUpdates.resumeFileName = updates.resumeFileName || undefined;
  if (updates.coverLetterId !== undefined) sanitizedUpdates.coverLetterId = updates.coverLetterId || undefined;
  if (updates.coverLetterTitle !== undefined) sanitizedUpdates.coverLetterTitle = updates.coverLetterTitle || undefined;

  const nowIso = new Date().toISOString();
  const merged: JobApplication = {
    ...existing,
    ...sanitizedUpdates,
    id,
    userId: existing.userId,
    createdAt: existing.createdAt,
    updatedAt: nowIso,
  };

  // 1. Update Firestore if authenticated
  if (currentUser) {
    try {
      const docRef = doc(db, 'jobApplications', id);
      const firestorePayload: Record<string, unknown> = {
        ...sanitizedUpdates,
        updatedAt: serverTimestamp(),
      };
      // Never overwrite immutable fields
      delete firestorePayload.id;
      delete firestorePayload.userId;
      delete firestorePayload.createdAt;

      await updateDoc(docRef, firestorePayload);
      updateLocalJobApplication(userId, id, sanitizedUpdates);

      if (
        sanitizedUpdates.status &&
        ['interview', 'offer', 'assessment'].includes(sanitizedUpdates.status) &&
        sanitizedUpdates.status !== existing.status &&
        typeof (currentUser as any).getIdToken === 'function' &&
        typeof fetch === 'function'
      ) {
        void (currentUser as any)
          .getIdToken()
          .then((token: string) =>
            fetch('/api/notifications/events', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                applicationId: id,
                company: merged.company,
                role: merged.jobTitle,
                status: sanitizedUpdates.status,
              }),
            })
          )
          .catch(() => {});
      }

      return merged;
    } catch (err) {
      console.error('[JobApplicationService] Firestore updateDoc failed:', err);
      throw new JobApplicationError('Failed to update job application in cloud storage.', 500);
    }
  }

  // Local-only update for unauthenticated users
  updateLocalJobApplication(userId, id, sanitizedUpdates);
  return merged;
}

/**
 * Fast helper to update an application's status directly.
 */
export async function updateJobApplicationStatus(
  id: string,
  status: JobApplicationStatus
): Promise<JobApplication> {
  return updateJobApplication(id, { status });
}

/**
 * Permanently deletes a single job application record.
 */
export async function deleteJobApplication(id: string): Promise<void> {
  const currentUser = auth.currentUser;
  const userId = currentUser ? currentUser.uid : getActiveLocalUser()?.uid;

  if (!userId) {
    throw new JobApplicationError('You must be signed in to delete applications.', 401);
  }

  // Purge from local storage
  deleteLocalJobApplication(userId, id);

  // Purge from Firestore
  if (currentUser) {
    try {
      const docRef = doc(db, 'jobApplications', id);
      await deleteDoc(docRef);
    } catch (err) {
      console.warn('[JobApplicationService] Firestore deleteDoc failed:', err);
      throw new JobApplicationError('Failed to delete application from cloud storage. Please check connection.', 500);
    }
  }
}

/**
 * Calculates aggregate stats from actual saved job applications.
 * Ensures consistent, non-overlapping categorizations.
 */
export function calculateJobApplicationStats(applications: JobApplication[]): JobApplicationStats {
  const stats: JobApplicationStats = {
    total: applications.length,
    applied: 0,
    inProgress: 0,
    interview: 0,
    offer: 0,
    rejected: 0,
    interested: 0,
    withdrawn: 0,
  };

  applications.forEach((app) => {
    switch (app.status) {
      case 'applied':
        stats.applied += 1;
        break;
      case 'assessment':
        stats.inProgress += 1;
        break;
      case 'interview':
        stats.inProgress += 1;
        stats.interview += 1;
        break;
      case 'offer':
        stats.offer += 1;
        break;
      case 'rejected':
        stats.rejected += 1;
        break;
      case 'interested':
        stats.interested += 1;
        break;
      case 'withdrawn':
        stats.withdrawn += 1;
        break;
      default:
        break;
    }
  });

  return stats;
}

/**
 * Filters and sorts job applications client-side.
 */
export function filterAndSortJobApplications(
  applications: JobApplication[],
  filters: JobApplicationFilterOptions
): JobApplication[] {
  let result = [...applications];

  // 1. Status Filter
  if (filters.status && filters.status !== 'all') {
    result = result.filter((a) => a.status === filters.status);
  }

  // 2. Work Arrangement Filter
  if (filters.workArrangement && filters.workArrangement !== 'all') {
    result = result.filter((a) => a.workArrangement === filters.workArrangement);
  }

  // 3. Timeline Filter
  if (filters.timeline && filters.timeline !== 'all') {
    if (filters.timeline === 'upcoming_interview') {
      result = result.filter((a) => a.interviewDate && isUpcomingDate(a.interviewDate));
    } else if (filters.timeline === 'upcoming_followup') {
      result = result.filter((a) => a.followUpDate && isUpcomingDate(a.followUpDate));
    }
  }

  // 4. Search Query (Company, Job Title, Location, Notes, Contact)
  if (filters.searchQuery && filters.searchQuery.trim()) {
    const q = filters.searchQuery.trim().toLowerCase();
    result = result.filter(
      (a) =>
        a.company.toLowerCase().includes(q) ||
        a.jobTitle.toLowerCase().includes(q) ||
        (a.location && a.location.toLowerCase().includes(q)) ||
        (a.notes && a.notes.toLowerCase().includes(q)) ||
        (a.contactName && a.contactName.toLowerCase().includes(q))
    );
  }

  // 5. Sorting
  const sortBy = filters.sortBy || 'updated_desc';
  result.sort((a, b) => {
    switch (sortBy) {
      case 'applied_desc': {
        const timeA = a.dateApplied ? new Date(a.dateApplied).getTime() : 0;
        const timeB = b.dateApplied ? new Date(b.dateApplied).getTime() : 0;
        return timeB - timeA;
      }
      case 'applied_asc': {
        const timeA = a.dateApplied ? new Date(a.dateApplied).getTime() : Number.MAX_SAFE_INTEGER;
        const timeB = b.dateApplied ? new Date(b.dateApplied).getTime() : Number.MAX_SAFE_INTEGER;
        return timeA - timeB;
      }
      case 'company_asc':
        return a.company.localeCompare(b.company);
      case 'interview_soonest': {
        const timeA = a.interviewDate ? new Date(a.interviewDate).getTime() : Number.MAX_SAFE_INTEGER;
        const timeB = b.interviewDate ? new Date(b.interviewDate).getTime() : Number.MAX_SAFE_INTEGER;
        return timeA - timeB;
      }
      case 'updated_desc':
      default: {
        const timeA = new Date((a.updatedAt as string) || (a.createdAt as string) || 0).getTime();
        const timeB = new Date((b.updatedAt as string) || (b.createdAt as string) || 0).getTime();
        return timeB - timeA;
      }
    }
  });

  return result;
}

/**
 * Exports user's applications as CSV text for backup or spreadsheet analysis.
 */
export function exportApplicationsCSV(applications: JobApplication[]): string {
  const headers = [
    'Company',
    'Job Title',
    'Status',
    'Work Arrangement',
    'Location',
    'Date Applied',
    'Salary Range',
    'Follow-up Date',
    'Interview Date',
    'Contact Name',
    'Contact Email',
    'Job URL',
    'Linked Resume',
    'Notes',
  ];

  const escapeCSV = (val?: string) => {
    if (!val) return '""';
    const clean = val.replace(/"/g, '""');
    return `"${clean}"`;
  };

  const rows = applications.map((a) => [
    escapeCSV(a.company),
    escapeCSV(a.jobTitle),
    escapeCSV(a.status),
    escapeCSV(a.workArrangement),
    escapeCSV(a.location),
    escapeCSV(a.dateApplied),
    escapeCSV(a.salaryRange),
    escapeCSV(a.followUpDate),
    escapeCSV(a.interviewDate),
    escapeCSV(a.contactName),
    escapeCSV(a.contactEmail),
    escapeCSV(a.jobUrl),
    escapeCSV(a.resumeFileName),
    escapeCSV(a.notes),
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Triggers a browser file download of the exported CSV.
 */
export function downloadApplicationsCSV(applications: JobApplication[]): void {
  const csvContent = exportApplicationsCSV(applications);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `ResumeAI_Job_Applications_${new Date().toISOString().split('T')[0]}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
