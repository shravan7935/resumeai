import {
  UserProfileData,
  Resume,
  Analysis,
  JobMatchResult,
  SavedCoverLetter,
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
