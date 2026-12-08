import {
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile as firebaseUpdateProfile,
  sendPasswordResetEmail,
  EmailAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword as firebaseUpdatePassword,
  deleteUser as firebaseDeleteUser,
  linkWithPopup,
  linkWithCredential,
  unlink,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider, formatAuthError } from '../lib/firebase/auth';
import { buildApiUrl } from '../lib/api/client';
import { ensureUserProfile, getUserProfile, updateUserProfile, deleteUserData } from './userService';
import { getUserResumes } from './resumeService';
import { getActiveLocalUser, clearAllLocalUserData } from '../lib/storage/localStore';
import { clearAnalysesCache } from './analysisService';
import { UserProfileData, UserAuthProvidersInfo, DeleteAccountOptions } from '../types';

/**
 * Register a new user account with real Firebase Email & Password authentication.
 * Updates display name via Firebase updateProfile and initializes user profile in Firestore.
 */
export async function signUpWithEmail(
  name: string,
  email: string,
  pass: string
): Promise<{ user: FirebaseUser; profile: UserProfileData }> {
  const trimmedName = name.trim();
  const trimmedEmail = email.trim().toLowerCase();

  // 1. Create real Firebase user account
  const userCredential = await createUserWithEmailAndPassword(auth, trimmedEmail, pass);
  const user = userCredential.user;

  // 2. Set Firebase displayName
  if (trimmedName) {
    try {
      await firebaseUpdateProfile(user, { displayName: trimmedName });
    } catch (err) {
      console.warn('[ResumeAI Auth] Firebase updateProfile displayName deferred:', err);
    }
  }

  // 3. Create initial Firestore user document under users/{uid}
  const profile = await ensureUserProfile(user.uid, {
    name: trimmedName || 'User',
    displayName: trimmedName || 'User',
    email: user.email || trimmedEmail,
    photoURL: user.photoURL || '',
    provider: 'password',
  });

  return { user, profile };
}

/**
 * Sign in an existing user with real Firebase Email & Password authentication.
 */
export async function signInWithEmail(
  email: string,
  pass: string,
  rememberMe: boolean = true
): Promise<{ user: FirebaseUser; profile: UserProfileData }> {
  const trimmedEmail = email.trim().toLowerCase();

  // Configure persistence according to rememberMe preference if supported
  if (typeof window !== 'undefined' && setPersistence) {
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    } catch (err) {
      console.warn('[ResumeAI Auth] setPersistence note:', err);
    }
  }

  // 1. Real Firebase sign-in
  const userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, pass);
  const user = userCredential.user;

  // 2. Fetch canonical profile without overwriting existing data
  const profile = await ensureUserProfile(user.uid, {
    name: user.displayName || 'User',
    displayName: user.displayName || 'User',
    email: user.email || trimmedEmail,
    photoURL: user.photoURL || '',
    provider: 'password',
  });

  return { user, profile };
}

export interface GoogleSignInOptions {
  redirectPath?: string;
  preferRedirect?: boolean;
}

export interface GoogleSignInOutcome {
  redirected: boolean;
  user: FirebaseUser | null;
  profile: UserProfileData | null;
}

export interface GoogleRedirectOutcome {
  user: FirebaseUser;
  profile: UserProfileData;
  redirectPath?: string;
}

interface PendingGoogleRedirectState {
  startedAt: number;
  redirectPath?: string;
}

const GOOGLE_REDIRECT_PENDING_KEY = 'resumeai_google_redirect_pending';
const GOOGLE_REDIRECT_PENDING_TTL_MS = 5 * 60 * 1000;
const GOOGLE_REDIRECT_LOOP_GUARD_MS = 10 * 1000;

let googleSignInInFlight: Promise<GoogleSignInOutcome> | null = null;
let googleRedirectResultInFlight: Promise<GoogleRedirectOutcome | null> | null = null;

function readPendingGoogleRedirect(): PendingGoogleRedirectState | null {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingGoogleRedirectState;
    if (!parsed || typeof parsed.startedAt !== 'number') {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
      return null;
    }
    if (Date.now() - parsed.startedAt > GOOGLE_REDIRECT_PENDING_TTL_MS) {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writePendingGoogleRedirect(redirectPath?: string): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    const payload: PendingGoogleRedirectState = {
      startedAt: Date.now(),
      ...(redirectPath ? { redirectPath } : {}),
    };
    window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage restriction errors
  }
}

function clearPendingGoogleRedirect(): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
  } catch {
    // Ignore storage restriction errors
  }
}

/**
 * Determines whether a Firebase popup error warrants automatic redirect fallback.
 * Never falls back on deliberate user closure, unauthorized domain, disabled provider,
 * network failures, or credential conflicts.
 */
export function shouldFallbackToGoogleRedirect(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return (
    code === 'auth/popup-blocked' ||
    code === 'auth/operation-not-supported-in-this-environment'
  );
}

async function syncGoogleUserProfile(user: FirebaseUser): Promise<UserProfileData> {
  return ensureUserProfile(user.uid, {
    name: user.displayName || 'User',
    displayName: user.displayName || 'User',
    email: user.email || '',
    photoURL: user.photoURL || '',
    provider: 'google.com',
  });
}

async function initiateGoogleRedirect(redirectPath?: string): Promise<GoogleSignInOutcome> {
  const pending = readPendingGoogleRedirect();
  if (pending && Date.now() - pending.startedAt < GOOGLE_REDIRECT_LOOP_GUARD_MS) {
    throw new Error('A Google sign-in redirect is already in progress. Please wait or try again.');
  }

  if (typeof window !== 'undefined' && typeof setPersistence === 'function') {
    try {
      await setPersistence(auth, browserLocalPersistence);
    } catch (err) {
      console.warn('[ResumeAI Auth] Pre-redirect persistence note:', err);
    }
  }

  writePendingGoogleRedirect(redirectPath);
  try {
    await signInWithRedirect(auth, googleProvider);
    return {
      redirected: true,
      user: null,
      profile: null,
    };
  } catch (err) {
    clearPendingGoogleRedirect();
    throw err;
  }
}

/**
 * Sign in or Register using Google OAuth via Firebase Authentication.
 * Initiates `signInWithPopup` synchronously from the user click gesture (no preceding `await`),
 * prevents duplicate concurrent popup attempts, and automatically falls back to
 * `signInWithRedirect` when the browser blocks popups or doesn't support popups.
 */
export async function signInWithGoogle(
  options?: GoogleSignInOptions
): Promise<GoogleSignInOutcome> {
  if (googleSignInInFlight) {
    return googleSignInInFlight;
  }

  const run = async (): Promise<GoogleSignInOutcome> => {
    if (options?.preferRedirect) {
      return initiateGoogleRedirect(options.redirectPath);
    }

    try {
      // Trigger Google OAuth popup synchronously inside click activation (no awaits before this call)
      const userCredential = await signInWithPopup(auth, googleProvider);
      const user = userCredential.user;
      const profile = await syncGoogleUserProfile(user);
      return {
        redirected: false,
        user,
        profile,
      };
    } catch (err: unknown) {
      if (shouldFallbackToGoogleRedirect(err)) {
        return initiateGoogleRedirect(options?.redirectPath);
      }
      throw err;
    }
  };

  googleSignInInFlight = run().finally(() => {
    googleSignInInFlight = null;
  });

  return googleSignInInFlight;
}

/**
 * Processes an incoming Firebase OAuth redirect result once on application startup.
 * Deduplicates concurrent React StrictMode invocations and clears pending redirect state
 * to prevent infinite redirect loops.
 */
export async function completeGoogleRedirectSignIn(): Promise<GoogleRedirectOutcome | null> {
  if (googleRedirectResultInFlight) {
    return googleRedirectResultInFlight;
  }

  const run = async (): Promise<GoogleRedirectOutcome | null> => {
    if (typeof getRedirectResult !== 'function') {
      clearPendingGoogleRedirect();
      return null;
    }

    const pending = readPendingGoogleRedirect();
    try {
      const result = await getRedirectResult(auth);
      if (!result || !result.user) {
        return null;
      }

      const profile = await syncGoogleUserProfile(result.user);
      return {
        user: result.user,
        profile,
        redirectPath: pending?.redirectPath,
      };
    } finally {
      clearPendingGoogleRedirect();
    }
  };

  googleRedirectResultInFlight = run().finally(() => {
    googleRedirectResultInFlight = null;
  });

  return googleRedirectResultInFlight;
}

export function buildPasswordResetActionSettings(options?: {
  configuredAppUrl?: string;
  browserOrigin?: string;
}): { url: string; handleCodeInApp: false } | undefined {
  const rawConfigured = (
    options?.configuredAppUrl ??
    (typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_APP_URL as string | undefined) : '') ??
    ''
  ).trim();

  let baseOrigin = '';
  if (rawConfigured && rawConfigured !== 'MY_APP_URL') {
    try {
      const parsed = new URL(rawConfigured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        baseOrigin = parsed.origin;
      }
    } catch {
      // Ignore malformed configured URL and fall back to browserOrigin
    }
  }

  if (!baseOrigin) {
    const rawOrigin =
      options?.browserOrigin ??
      (typeof window !== 'undefined' ? window.location?.origin || '' : '');
    if (rawOrigin) {
      try {
        const parsed = new URL(rawOrigin);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          baseOrigin = parsed.origin;
        }
      } catch {
        // Ignore invalid origin
      }
    }
  }

  if (!baseOrigin) {
    return undefined;
  }

  // Keep handleCodeInApp: false so Firebase's hosted reset flow redirects back cleanly to /login
  // once completed without conflicting with /auth/action custom handlers.
  return {
    url: `${baseOrigin}/login`,
    handleCodeInApp: false,
  };
}

/**
 * Sends a password reset email via Firebase Authentication, attaching a clean
 * environment-aware return URL back to `/login`.
 */
export async function resetPassword(email: string): Promise<void> {
  const trimmedEmail = email.trim();
  const actionSettings = buildPasswordResetActionSettings();
  if (actionSettings) {
    try {
      await sendPasswordResetEmail(auth, trimmedEmail, actionSettings);
      return;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/unauthorized-continue-uri' && code !== 'auth/invalid-continue-uri') {
        throw err;
      }
    }
  }
  await sendPasswordResetEmail(auth, trimmedEmail);
}

/**
 * Sign out current authenticated user via Firebase Authentication.
 */
export async function signOutUser(): Promise<void> {
  clearAnalysesCache();
  await firebaseSignOut(auth);
}

/**
 * Detects authentication provider mechanisms linked to the current account.
 */
export function getUserAuthProviders(): UserAuthProvidersInfo {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    const activeLocal = getActiveLocalUser();
    return {
      isPasswordUser: Boolean(activeLocal),
      isGoogleUser: false,
      email: activeLocal?.email || null,
      linkedProviders: activeLocal ? ['password'] : [],
      providerCount: activeLocal ? 1 : 0,
    };
  }

  const linkedProviders = currentUser.providerData.map((p) => p.providerId);
  const isPasswordUser = linkedProviders.includes('password');
  const isGoogleUser = linkedProviders.includes('google.com');

  return {
    isPasswordUser,
    isGoogleUser,
    email: currentUser.email || null,
    linkedProviders,
    providerCount: linkedProviders.length,
  };
}

/**
 * Links a Google OAuth account to the currently authenticated user.
 * Preserves user UID, profile, resumes, and analysis history.
 * Detects conflicts, prevents duplicate accounts, and handles re-auth requirements.
 */
export async function linkGoogleAccount(): Promise<{ user: FirebaseUser; profile: UserProfileData }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to link a sign-in provider.');
  }

  const isAlreadyLinked = currentUser.providerData.some((p) => p.providerId === 'google.com');
  if (isAlreadyLinked) {
    throw new Error('Google account is already linked to your profile.');
  }

  try {
    const userCredential = await linkWithPopup(currentUser, googleProvider);
    const updatedUser = userCredential.user;

    // Synchronize profile without overriding existing resume/job match data
    const profile = await ensureUserProfile(updatedUser.uid, {
      name: updatedUser.displayName || undefined,
      displayName: updatedUser.displayName || undefined,
      email: updatedUser.email || undefined,
      photoURL: updatedUser.photoURL || undefined,
    });

    return { user: updatedUser, profile };
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    if (error?.code === 'auth/provider-already-linked') {
      throw new Error('Google account is already linked to your profile.');
    }
    if (error?.code === 'auth/credential-already-in-use') {
      throw new Error(
        'This Google account is already linked to another ResumeAI profile. To protect data integrity, please use a different Google account or log in directly with it.'
      );
    }
    if (error?.code === 'auth/email-already-in-use') {
      throw new Error(
        'An account with this Google email address already exists. Please use a different Google account.'
      );
    }
    if (error?.code === 'auth/requires-recent-login') {
      throw new Error(
        'Security check: Your login session has expired. Please sign out, log back in, and try linking Google again.'
      );
    }
    if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') {
      throw new Error('Google linking popup was closed. No changes were made.');
    }
    throw new Error(formatAuthError(err));
  }
}

/**
 * Links email and password authentication to the currently authenticated account.
 * Requires an active email on the user record and a strong password (>= 6 chars).
 * Does NOT store or log passwords.
 */
export async function linkPasswordAccount(password: string): Promise<{ user: FirebaseUser; profile: UserProfileData }> {
  if (!password || password.length < 6) {
    throw new Error('Password must be at least 6 characters long.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to configure password authentication.');
  }

  if (!currentUser.email) {
    throw new Error('An email address is required to configure password authentication.');
  }

  const isAlreadyLinked = currentUser.providerData.some((p) => p.providerId === 'password');
  if (isAlreadyLinked) {
    throw new Error('Password authentication is already configured for this account. Use Change Password instead.');
  }

  try {
    const credential = EmailAuthProvider.credential(currentUser.email, password);
    const userCredential = await linkWithCredential(currentUser, credential);
    const updatedUser = userCredential.user;

    const profile = await ensureUserProfile(updatedUser.uid, {
      email: updatedUser.email,
    });

    return { user: updatedUser, profile };
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    if (error?.code === 'auth/provider-already-linked') {
      throw new Error('Password authentication is already configured for this account.');
    }
    if (error?.code === 'auth/credential-already-in-use' || error?.code === 'auth/email-already-in-use') {
      throw new Error('An account with this email/password credential already exists.');
    }
    if (error?.code === 'auth/weak-password') {
      throw new Error('Password must be at least 6 characters long.');
    }
    if (error?.code === 'auth/requires-recent-login') {
      throw new Error(
        'Security check: Your login session has expired. Please sign out, log back in, and try configuring your password again.'
      );
    }
    throw new Error(formatAuthError(err));
  }
}

/**
 * Safely unlinks a sign-in provider (e.g. 'google.com' or 'password') from the account.
 * Strictly enforces lockout prevention: prevents unlinking if only 1 provider is linked.
 * Preserves user UID, profile, resumes, and all historical data.
 */
export async function unlinkAuthProvider(
  providerId: 'google.com' | 'password'
): Promise<{ user: FirebaseUser; profile: UserProfileData }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to unlink a sign-in method.');
  }

  const linkedProviders = currentUser.providerData.map((p) => p.providerId);

  // 1. Critical Lockout Prevention Check:
  // User MUST have at least 2 linked providers to safely unlink one!
  if (linkedProviders.length <= 1) {
    throw new Error(
      'Cannot unlink your only sign-in method. You must have at least one active authentication method to access your account.'
    );
  }

  // 2. Check if the specified provider is actually linked
  if (!linkedProviders.includes(providerId)) {
    throw new Error(
      `This ${providerId === 'google.com' ? 'Google' : 'Password'} sign-in method is not linked to your account.`
    );
  }

  try {
    const updatedUser = await unlink(currentUser, providerId);

    // Refresh profile state
    const profile = await getUserProfile(updatedUser.uid);
    return { user: updatedUser, profile: profile || ({} as UserProfileData) };
  } catch (err: unknown) {
    const error = err as { code?: string; message?: string };
    if (error?.code === 'auth/no-such-provider') {
      throw new Error('This sign-in method is not linked to your account.');
    }
    if (error?.code === 'auth/requires-recent-login') {
      throw new Error(
        'Security check: Recent authentication is required to unlink a sign-in method. Please sign out, log back in, and try again.'
      );
    }
    throw new Error(formatAuthError(err));
  }
}

/**
 * Changes password for an email/password authenticated user.
 * Explicitly validates inputs, re-authenticates with current credentials,
 * and updates password without persisting secrets to Firestore, storage, or logs.
 */
export async function changeUserPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  if (!currentPassword || !currentPassword.trim()) {
    throw new Error('Current password is required.');
  }
  if (!newPassword || newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters long.');
  }
  if (currentPassword === newPassword) {
    throw new Error('New password cannot be the same as your current password.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    throw new Error(
      'Password changes require an active cloud Firebase session. This action is disabled in offline local mode.'
    );
  }

  const isPasswordAccount = currentUser.providerData.some((p) => p.providerId === 'password');
  if (!isPasswordAccount) {
    throw new Error(
      'This account is authenticated through Google. Passwords for Google OAuth accounts cannot be modified here.'
    );
  }

  // 1. Re-authenticate user with current password
  try {
    const credential = EmailAuthProvider.credential(currentUser.email, currentPassword);
    await reauthenticateWithCredential(currentUser, credential);
  } catch (reauthErr: unknown) {
    const err = reauthErr as { code?: string; message?: string };
    if (err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential') {
      throw new Error('Your current password was entered incorrectly.');
    }
    if (err?.code === 'auth/too-many-requests') {
      throw new Error('Too many failed attempts. Please wait a moment before trying again.');
    }
    throw new Error(formatAuthError(reauthErr));
  }

  // 2. Update password
  try {
    await firebaseUpdatePassword(currentUser, newPassword);
  } catch (updateErr: unknown) {
    const err = updateErr as { code?: string };
    if (err?.code === 'auth/weak-password') {
      throw new Error('New password must be at least 6 characters long.');
    }
    if (err?.code === 'auth/requires-recent-login') {
      throw new Error('Session expired. Please sign out and sign back in to change your password.');
    }
    throw new Error(formatAuthError(updateErr));
  }
}

// Concurrency lock to prevent duplicate / concurrent deletion executions
let isDeletingAccountInFlight = false;

/**
 * Recursively deletes all files within a Firebase Storage folder prefix.
 * Gracefully ignores 404 (already deleted) objects and tracks real deletion errors.
 */
async function deleteStorageFolderRecursively(
  folderRef: any,
  storageApi: {
    listAll: (ref: any) => Promise<{ items: any[]; prefixes: any[] }>;
    deleteObject: (ref: any) => Promise<void>;
  }
): Promise<{ deleted: number; errors: string[] }> {
  let deleted = 0;
  const errors: string[] = [];
  try {
    const listResult = await storageApi.listAll(folderRef);
    for (const itemRef of listResult.items) {
      try {
        await storageApi.deleteObject(itemRef);
        deleted++;
      } catch (err: any) {
        if (err?.code !== 'storage/object-not-found') {
          errors.push(`Failed to delete storage file ${itemRef.fullPath}: ${err?.message || 'Unknown error'}`);
        }
      }
    }
    for (const subPrefix of listResult.prefixes) {
      const subResult = await deleteStorageFolderRecursively(subPrefix, storageApi);
      deleted += subResult.deleted;
      errors.push(...subResult.errors);
    }
  } catch (err: any) {
    if (err?.code !== 'storage/object-not-found') {
      errors.push(`Failed to list storage directory ${folderRef.fullPath}: ${err?.message || 'Unknown error'}`);
    }
  }
  return { deleted, errors };
}

/**
 * Permanently deletes the user's account and all associated resources:
 * 1. Re-authenticates to guarantee valid, fresh credentials before modifying data.
 * 2. Uploaded resume files in Cloud Storage (fails closed if deletion fails).
 * 3. Firestore documents across all user collections (fails closed if deletion fails).
 * 4. Server-side in-memory session and cache entries (/api/account).
 * 5. Firebase Authentication user credential (only after cloud resources confirmed deleted).
 * 6. Local storage and application state.
 */
export async function deleteUserAccount(options?: DeleteAccountOptions): Promise<void> {
  if (isDeletingAccountInFlight) {
    throw new Error('An account deletion operation is already in progress. Please wait.');
  }
  isDeletingAccountInFlight = true;

  try {
    const currentUser = auth.currentUser;

    // 1. Handle offline local user deletion
    if (!currentUser) {
      const activeLocal = getActiveLocalUser();
      if (activeLocal) {
        clearAllLocalUserData(activeLocal.uid);
        return;
      }
      throw new Error('No active user account found to delete.');
    }

    const userId = currentUser.uid;
    const isPasswordUser = currentUser.providerData.some((p) => p.providerId === 'password');
    const isGoogleUser = currentUser.providerData.some((p) => p.providerId === 'google.com');

    // 2. Strict Re-authentication before modifying or deleting any cloud data
    if (isPasswordUser) {
      if (!options?.currentPassword) {
        throw new Error('Please enter your current password to verify authorization.');
      }
      try {
        const credential = EmailAuthProvider.credential(currentUser.email!, options.currentPassword);
        await reauthenticateWithCredential(currentUser, credential);
      } catch (reauthErr: unknown) {
        const err = reauthErr as { code?: string };
        if (err?.code === 'auth/wrong-password' || err?.code === 'auth/invalid-credential') {
          throw new Error('Your password was entered incorrectly. Account deletion was aborted.');
        }
        if (err?.code === 'auth/too-many-requests') {
          throw new Error('Too many failed attempts. Please wait a moment before trying again.');
        }
        throw new Error(formatAuthError(reauthErr));
      }
    } else if (isGoogleUser) {
      try {
        const tokenResult = await currentUser.getIdTokenResult();
        const authTimeMs = new Date(tokenResult.authTime).getTime();
        const isRecent = Date.now() - authTimeMs < 5 * 60 * 1000;
        if (!isRecent) {
          await reauthenticateWithPopup(currentUser, googleProvider);
        }
      } catch (googleReauthErr: unknown) {
        const err = googleReauthErr as { code?: string };
        if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
          throw new Error('Authentication popup was closed. Account deletion cancelled.');
        }
        throw new Error('Recent login required to delete Google account. Please sign in again and retry.');
      }
    }

    // 3. Obtain fresh ID token for server session purge
    let idToken = '';
    try {
      idToken = await currentUser.getIdToken();
    } catch (tokenErr) {
      console.warn('[ResumeAI Cleanup] Note getting ID token:', tokenErr);
    }

    // 4. Delete legacy Firebase Storage resume files if any (Spark-tolerant when none exist)
    const storageErrors: string[] = [];
    let deletedStorageCount = 0;
    let hasLegacyFirebaseStorageFiles = false;
    let hasBackendStoredFiles = false;

    const [{ ref: storageRef, deleteObject, listAll }, { storage }] = await Promise.all([
      import('firebase/storage'),
      import('../lib/firebase/storage'),
    ]);

    // A. Query user's known resumes for explicit legacy storagePath cleanup
    try {
      const userResumes = await getUserResumes(true, { forceRefresh: true });
      for (const r of userResumes) {
        if (r.storageProvider === 'backend_fs' || r.storageProvider === 'tigris' || r.storageKey) {
          hasBackendStoredFiles = true;
          continue; // Cleaned up by DELETE /api/account below
        }
        if (r.storagePath) {
          hasLegacyFirebaseStorageFiles = true;
          try {
            const fileRef = storageRef(storage, r.storagePath);
            await deleteObject(fileRef);
            deletedStorageCount++;
          } catch (stErr: any) {
            if (stErr?.code !== 'storage/object-not-found') {
              console.warn('[ResumeAI Cleanup] Storage file delete note:', r.storagePath, stErr);
              storageErrors.push(`Failed to delete storage file: ${r.storagePath}`);
            }
          }
        }
      }
    } catch (resumesErr: any) {
      console.warn('[ResumeAI Cleanup] Error fetching resumes for storage deletion:', resumesErr);
      storageErrors.push('Failed to query resumes for storage cleanup.');
    }

    // B & C. Directory traversal cleanup only needed if Firebase Storage is active / legacy files exist
    const modernRef = storageRef(storage, `users/${userId}/resumes`);
    const modernResult = await deleteStorageFolderRecursively(modernRef, { listAll, deleteObject });
    deletedStorageCount += modernResult.deleted;
    if (hasLegacyFirebaseStorageFiles) {
      storageErrors.push(...modernResult.errors);
    } else if (modernResult.errors.length > 0) {
      console.warn('[ResumeAI Cleanup] Ignoring Spark unavailable Storage warning on empty/migrated account.');
    }

    const legacyRef = storageRef(storage, `resumes/${userId}`);
    const legacyResult = await deleteStorageFolderRecursively(legacyRef, { listAll, deleteObject });
    deletedStorageCount += legacyResult.deleted;
    if (hasLegacyFirebaseStorageFiles) {
      storageErrors.push(...legacyResult.errors);
    }

    // 5. Delete Firestore documents and user record
    const firestoreResult = await deleteUserData(userId);

    // 6. Fail-closed verification: DO NOT delete Auth user if cleanup was incomplete!
    if (!firestoreResult.success || (firestoreResult.errors && firestoreResult.errors.length > 0)) {
      const errorDetails = firestoreResult.errors?.join('; ') || 'Database cleanup failed.';
      throw new Error(`Cloud database cleanup incomplete: ${errorDetails}. Account deletion was aborted to allow retry.`);
    }

    if (storageErrors.length > 0) {
      const errorDetails = storageErrors.join('; ');
      throw new Error(`Cloud storage cleanup incomplete: ${errorDetails}. Account deletion was aborted to allow retry.`);
    }

    // 7. Purge server-side private resume files, session, and cache entries
    if (idToken) {
      try {
        const serverRes = await fetch(buildApiUrl('/api/account'), {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${idToken}`,
          },
        });
        if (!serverRes.ok && serverRes.status !== 404) {
          if (hasBackendStoredFiles) {
            throw new Error(`Private resume storage purge failed (HTTP ${serverRes.status}). Account deletion aborted.`);
          }
          console.warn(`[ResumeAI Cleanup] Server cache purge returned status ${serverRes.status}`);
        }
      } catch (serverErr) {
        if (hasBackendStoredFiles) {
          throw serverErr instanceof Error
            ? serverErr
            : new Error('Private resume storage purge failed. Account deletion aborted.');
        }
        console.warn('[ResumeAI Cleanup] Server session purge network note:', serverErr);
      }
    }

    // 8. Delete Firebase Authentication user
    try {
      await firebaseDeleteUser(currentUser);
    } catch (delErr: unknown) {
      const err = delErr as { code?: string };
      if (err?.code === 'auth/requires-recent-login') {
        if (currentUser.providerData.some((p) => p.providerId === 'google.com')) {
          try {
            await reauthenticateWithPopup(currentUser, googleProvider);
            await firebaseDeleteUser(currentUser);
          } catch {
            throw new Error('Recent login required to delete Google account. Please sign in again and retry.');
          }
        } else {
          throw new Error(
            'Security check: Your login session has expired. Please log out, sign in again, and retry account deletion.'
          );
        }
      } else {
        throw new Error(formatAuthError(delErr));
      }
    }

    // 9. Ensure local storage purge and sign out
    clearAllLocalUserData(userId);
    try {
      await firebaseSignOut(auth);
    } catch {}
  } finally {
    isDeletingAccountInFlight = false;
  }
}

export { formatAuthError, getUserProfile, updateUserProfile };

