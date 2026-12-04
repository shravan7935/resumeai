import {
  UserProfileData,
  Resume,
  Analysis,
  JobMatchResult,
  SavedCoverLetter,
  SavedSkillRoadmap,
  JobApplication,
} from '../../types';

export interface LocalRegisteredAccount {
  uid: string;
  email: string;
  displayName: string;
  password?: string;
  photoURL?: string;
  createdAt: string;
}

export interface LocalActiveUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  createdAt?: string;
}

const STORAGE_KEYS = {
  ACTIVE_USER: 'resumeai_active_user',
  REGISTERED_ACCOUNTS: 'resumeai_registered_accounts',
  PROFILES_PREFIX: 'resumeai_profile_',
  RESUMES_PREFIX: 'resumeai_resumes_',
  ANALYSES_PREFIX: 'resumeai_analyses_',
  JOB_MATCHES_PREFIX: 'resumeai_jobmatches_',
  COVER_LETTERS_PREFIX: 'resumeai_coverletters_',
  SKILL_ROADMAPS_PREFIX: 'resumeai_skillroadmaps_',
  APPLICATIONS_PREFIX: 'resumeai_applications_',
};

// Safe JSON parser
function safeJsonParse<T>(jsonString: string | null, fallback: T): T {
  if (!jsonString) return fallback;
  try {
    return JSON.parse(jsonString) as T;
  } catch {
    return fallback;
  }
}

// ============================================================================
// 1. User Session & Accounts
// ============================================================================

export function getActiveLocalUser(): LocalActiveUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE_USER);
  return safeJsonParse<LocalActiveUser | null>(raw, null);
}

export function setActiveLocalUser(user: LocalActiveUser | null): void {
  if (typeof window === 'undefined') return;
  if (!user) {
    localStorage.removeItem(STORAGE_KEYS.ACTIVE_USER);
  } else {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_USER, JSON.stringify(user));
  }
}

export function clearActiveLocalUser(): void {
  setActiveLocalUser(null);
}

export function getRegisteredLocalAccounts(): LocalRegisteredAccount[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(STORAGE_KEYS.REGISTERED_ACCOUNTS);
  return safeJsonParse<LocalRegisteredAccount[]>(raw, []);
}

export function saveRegisteredLocalAccount(account: LocalRegisteredAccount): void {
  if (typeof window === 'undefined') return;
  const accounts = getRegisteredLocalAccounts();
  const existingIdx = accounts.findIndex(
    (a) => a.email.toLowerCase() === account.email.toLowerCase() || a.uid === account.uid
  );
  if (existingIdx >= 0) {
    accounts[existingIdx] = { ...accounts[existingIdx], ...account };
  } else {
    accounts.push(account);
  }
  localStorage.setItem(STORAGE_KEYS.REGISTERED_ACCOUNTS, JSON.stringify(accounts));
}

export function findLocalAccountByEmail(email: string): LocalRegisteredAccount | null {
  const accounts = getRegisteredLocalAccounts();
  const target = email.trim().toLowerCase();
  return accounts.find((a) => a.email.toLowerCase() === target) || null;
}

// ============================================================================
// 2. User Profiles
// ============================================================================

export function getLocalUserProfile(uid: string): UserProfileData | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(`${STORAGE_KEYS.PROFILES_PREFIX}${uid}`);
  return safeJsonParse<UserProfileData | null>(raw, null);
}

export function setLocalUserProfile(uid: string, profile: UserProfileData): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(`${STORAGE_KEYS.PROFILES_PREFIX}${uid}`, JSON.stringify(profile));
}

export function deleteLocalUserProfile(uid: string): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(`${STORAGE_KEYS.PROFILES_PREFIX}${uid}`);
}

export function updateLocalNotificationPreferences(
  uid: string,
  preferences: { matchAlerts?: boolean; emailAlerts?: boolean }
): UserProfileData | null {
  if (typeof window === 'undefined') return null;
  const current = getLocalUserProfile(uid);
  if (!current) return null;
  const updated: UserProfileData = {
    ...current,
    ...preferences,
    updatedAt: new Date().toISOString(),
  };
  setLocalUserProfile(uid, updated);
  return updated;
}

// ============================================================================
// 3. User Resumes
// ============================================================================

export function getLocalResumes(uid: string): Resume[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(`${STORAGE_KEYS.RESUMES_PREFIX}${uid}`);
  return safeJsonParse<Resume[]>(raw, []);
}

export function saveLocalResume(uid: string, resume: Resume): void {
  if (typeof window === 'undefined') return;
  const list = getLocalResumes(uid);
  const idx = list.findIndex((r) => r.id === resume.id);
  if (idx >= 0) {
    list[idx] = resume;
  } else {
    list.unshift(resume);
  }
  localStorage.setItem(`${STORAGE_KEYS.RESUMES_PREFIX}${uid}`, JSON.stringify(list));
}

export function deleteLocalResume(uid: string, resumeId: string): void {
  if (typeof window === 'undefined') return;
  const list = getLocalResumes(uid);
  const filtered = list.filter((r) => r.id !== resumeId);
  localStorage.setItem(`${STORAGE_KEYS.RESUMES_PREFIX}${uid}`, JSON.stringify(filtered));
}

// ============================================================================
// 4. User Analyses
// ============================================================================

export function getLocalAnalyses(uid: string): Analysis[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(`${STORAGE_KEYS.ANALYSES_PREFIX}${uid}`);
  return safeJsonParse<Analysis[]>(raw, []);
}

export function getLocalAnalysisById(uid: string, analysisId: string): Analysis | null {
  const list = getLocalAnalyses(uid);
  return list.find((a) => a.id === analysisId) || null;
}

export function saveLocalAnalysis(uid: string, analysis: Analysis): void {
  if (typeof window === 'undefined') return;
  const list = getLocalAnalyses(uid);
  const idx = list.findIndex((a) => a.id === analysis.id);
  if (idx >= 0) {
    list[idx] = analysis;
  } else {
    list.unshift(analysis);
  }
  localStorage.setItem(`${STORAGE_KEYS.ANALYSES_PREFIX}${uid}`, JSON.stringify(list));
}

export function deleteLocalAnalysis(uid: string, analysisId: string): void {
  if (typeof window === 'undefined') return;
  const list = getLocalAnalyses(uid);
  const filtered = list.filter((a) => a.id !== analysisId);
  localStorage.setItem(`${STORAGE_KEYS.ANALYSES_PREFIX}${uid}`, JSON.stringify(filtered));
}

// ============================================================================
// 5. Job Matches & Cover Letters
// ============================================================================

export function getLocalJobMatches(uid: string): JobMatchResult[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(`${STORAGE_KEYS.JOB_MATCHES_PREFIX}${uid}`);
  return safeJsonParse<JobMatchResult[]>(raw, []);
}

export function saveLocalJobMatch(uid: string, jobMatch: JobMatchResult): void {
  if (typeof window === 'undefined') return;
  const list = getLocalJobMatches(uid);
  const idx = list.findIndex((m) => m.id === jobMatch.id);
  if (idx >= 0) {
    list[idx] = jobMatch;
  } else {
    list.unshift(jobMatch);
  }
  localStorage.setItem(`${STORAGE_KEYS.JOB_MATCHES_PREFIX}${uid}`, JSON.stringify(list));
}

export function getLocalCoverLetters(uid: string): SavedCoverLetter[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(`${STORAGE_KEYS.COVER_LETTERS_PREFIX}${uid}`);
  return safeJsonParse<SavedCoverLetter[]>(raw, []);
}

export function saveLocalCoverLetter(uid: string, letter: SavedCoverLetter): void {
  if (typeof window === 'undefined') return;
  const list = getLocalCoverLetters(uid);
  const idx = list.findIndex((l) => l.id === letter.id);
  if (idx >= 0) {
    list[idx] = letter;
  } else {
    list.unshift(letter);
  }
  localStorage.setItem(`${STORAGE_KEYS.COVER_LETTERS_PREFIX}${uid}`, JSON.stringify(list));
}

export function updateLocalCoverLetter(
  uid: string,
  letterId: string,
  updates: Partial<SavedCoverLetter>
): SavedCoverLetter | null {
  if (typeof window === 'undefined') return null;
  const list = getLocalCoverLetters(uid);
  const idx = list.findIndex((l) => l.id === letterId);
  if (idx < 0) return null;
  const updated: SavedCoverLetter = {
    ...list[idx],
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  localStorage.setItem(`${STORAGE_KEYS.COVER_LETTERS_PREFIX}${uid}`, JSON.stringify(list));
  return updated;
}

export function deleteLocalCoverLetter(uid: string, letterId: string): void {
  if (typeof window === 'undefined') return;
  const list = getLocalCoverLetters(uid);
  const filtered = list.filter((l) => l.id !== letterId);
  localStorage.setItem(`${STORAGE_KEYS.COVER_LETTERS_PREFIX}${uid}`, JSON.stringify(filtered));
}

// ============================================================================
// 6. Skill Gap & Personalized Learning Roadmaps
// ============================================================================

export function getLocalSkillRoadmaps(uid: string): SavedSkillRoadmap[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(`${STORAGE_KEYS.SKILL_ROADMAPS_PREFIX}${uid}`);
  return safeJsonParse<SavedSkillRoadmap[]>(raw, []);
}

export function saveLocalSkillRoadmap(uid: string, roadmap: SavedSkillRoadmap): void {
  if (typeof window === 'undefined') return;
  const list = getLocalSkillRoadmaps(uid);
  const idx = list.findIndex((r) => r.id === roadmap.id);
  if (idx >= 0) {
    list[idx] = roadmap;
  } else {
    list.unshift(roadmap);
  }
  localStorage.setItem(`${STORAGE_KEYS.SKILL_ROADMAPS_PREFIX}${uid}`, JSON.stringify(list));
}

export function updateLocalSkillRoadmap(
  uid: string,
  roadmapId: string,
  updates: Partial<SavedSkillRoadmap>
): SavedSkillRoadmap | null {
  if (typeof window === 'undefined') return null;
  const list = getLocalSkillRoadmaps(uid);
  const idx = list.findIndex((r) => r.id === roadmapId);
  if (idx < 0) return null;
  const updated: SavedSkillRoadmap = {
    ...list[idx],
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  list[idx] = updated;
  localStorage.setItem(`${STORAGE_KEYS.SKILL_ROADMAPS_PREFIX}${uid}`, JSON.stringify(list));
  return updated;
}

export function deleteLocalSkillRoadmap(uid: string, roadmapId: string): void {
  if (typeof window === 'undefined') return;
  const list = getLocalSkillRoadmaps(uid);
  const filtered = list.filter((r) => r.id !== roadmapId);
  localStorage.setItem(`${STORAGE_KEYS.SKILL_ROADMAPS_PREFIX}${uid}`, JSON.stringify(filtered));
}

// ============================================================================
// 7. Job Application Tracker
// ============================================================================

export function getLocalJobApplications(uid: string): JobApplication[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(`${STORAGE_KEYS.APPLICATIONS_PREFIX}${uid}`);
  return safeJsonParse<JobApplication[]>(raw, []);
}

export function saveLocalJobApplication(uid: string, app: JobApplication): void {
  if (typeof window === 'undefined') return;
  const list = getLocalJobApplications(uid);
  const existingIdx = list.findIndex((a) => a.id === app.id);
  if (existingIdx >= 0) {
    list[existingIdx] = {
      ...list[existingIdx],
      ...app,
      updatedAt: app.updatedAt || new Date().toISOString(),
    };
  } else {
    list.unshift({
      ...app,
      createdAt: app.createdAt || new Date().toISOString(),
      updatedAt: app.updatedAt || new Date().toISOString(),
    });
  }
  localStorage.setItem(`${STORAGE_KEYS.APPLICATIONS_PREFIX}${uid}`, JSON.stringify(list));
}

export function updateLocalJobApplication(
  uid: string,
  appId: string,
  updates: Partial<JobApplication>
): JobApplication | null {
  if (typeof window === 'undefined') return null;
  const list = getLocalJobApplications(uid);
  const idx = list.findIndex((a) => a.id === appId);
  if (idx < 0) return null;

  const updated: JobApplication = {
    ...list[idx],
    ...updates,
    id: appId,
    userId: list[idx].userId,
    createdAt: list[idx].createdAt,
    updatedAt: new Date().toISOString(),
  };

  list[idx] = updated;
  localStorage.setItem(`${STORAGE_KEYS.APPLICATIONS_PREFIX}${uid}`, JSON.stringify(list));
  return updated;
}

export function deleteLocalJobApplication(uid: string, appId: string): void {
  if (typeof window === 'undefined') return;
  const list = getLocalJobApplications(uid);
  const filtered = list.filter((a) => a.id !== appId);
  localStorage.setItem(`${STORAGE_KEYS.APPLICATIONS_PREFIX}${uid}`, JSON.stringify(filtered));
}

// ============================================================================
// 8. User Account & Resource Purge
// ============================================================================

/**
 * Permanently purges all data belonging to a user from local storage:
 * - Profile document
 * - Resumes list
 * - Analyses list
 * - Job match history
 * - Saved cover letters
 * - Saved skill roadmaps
 * - Saved job applications
 * - Registered accounts entry (if matches UID)
 * - Active user session (if active user is this UID)
 */
export function clearAllLocalUserData(uid: string): void {
  if (typeof window === 'undefined') return;

  deleteLocalUserProfile(uid);
  localStorage.removeItem(`${STORAGE_KEYS.RESUMES_PREFIX}${uid}`);
  localStorage.removeItem(`${STORAGE_KEYS.ANALYSES_PREFIX}${uid}`);
  localStorage.removeItem(`${STORAGE_KEYS.JOB_MATCHES_PREFIX}${uid}`);
  localStorage.removeItem(`${STORAGE_KEYS.COVER_LETTERS_PREFIX}${uid}`);
  localStorage.removeItem(`${STORAGE_KEYS.SKILL_ROADMAPS_PREFIX}${uid}`);
  localStorage.removeItem(`${STORAGE_KEYS.APPLICATIONS_PREFIX}${uid}`);

  // Purge from registered local accounts
  const accounts = getRegisteredLocalAccounts();
  const filteredAccounts = accounts.filter((a) => a.uid !== uid);
  localStorage.setItem(STORAGE_KEYS.REGISTERED_ACCOUNTS, JSON.stringify(filteredAccounts));

  // If active user is this user, clear active user
  const activeUser = getActiveLocalUser();
  if (activeUser && activeUser.uid === uid) {
    clearActiveLocalUser();
  }
}

