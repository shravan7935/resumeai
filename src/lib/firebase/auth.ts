import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged as firebaseOnAuthStateChanged,
  User as FirebaseUser,
  Auth,
} from 'firebase/auth';
import { app } from './config';

// Standard Firebase Auth instance
export const auth: Auth = getAuth(app);
export const rawAuth: Auth = auth;

// Configure Google OAuth Provider
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

/**
 * Standard Firebase onAuthStateChanged listener.
 * Firebase automatically persists sessions in IndexedDB/localStorage.
 */
export function onAuthStateChanged(
  authInstance: Auth,
  callback: (user: FirebaseUser | null) => void
): () => void {
  return firebaseOnAuthStateChanged(authInstance, callback);
}

/**
 * Format Firebase Auth error codes into clean, human-readable user messages.
 * Prevents raw exceptions or technical stack traces from leaking into the UI.
 */
export function formatAuthError(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return 'Something went wrong. Please try again.';
  }

  const err = error as { code?: string; message?: string };
  const code = err.code || '';

  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Invalid email or password.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network connection failed. Please check your connection and try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site or try again to continue with redirect sign-in.';
    case 'auth/cancelled-popup-request':
      return 'A newer sign-in request replaced the previous popup. Please try again.';
    case 'auth/popup-closed-by-user':
      return 'The Google sign-in window was closed before completing authentication. Please try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method. Sign in with that method first, then connect Google in Settings.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled for this project. Enable Email/Password or Google under Firebase Console > Authentication > Sign-in method.';
    case 'auth/unauthorized-domain': {
      const hostname =
        typeof window !== 'undefined' && window.location?.hostname
          ? window.location.hostname
          : 'this domain';
      return `This domain (${hostname}) is not authorized in Firebase Authentication settings. Add "${hostname}" under Authorized domains in the Firebase Console.`;
    }
    case 'auth/web-storage-unsupported':
      return 'Browser storage is unavailable or blocked by privacy settings. Enable cookies and site storage for this site and try again.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Popup sign-in is not supported in this browser environment.';
    case 'auth/api-key-not-valid':
    case 'auth/invalid-api-key':
      return 'Invalid Firebase API key. Please check your configuration.';
    case 'auth/provider-already-linked':
      return 'This sign-in provider is already linked to your account.';
    case 'auth/credential-already-in-use':
      return 'This account or credential is already linked to another ResumeAI user.';
    case 'auth/no-such-provider':
      return 'This sign-in method is not linked to your account.';
    case 'auth/requires-recent-login':
      return 'Security check: Your login session has expired. Please sign out, log back in, and try again.';
    default: {
      if (err.message && typeof err.message === 'string') {
        const cleaned = err.message
          .replace(/^Firebase:\s*(Error\s*)?(\(auth\/[^)]+\)\.?\s*)?/i, '')
          .replace(/\(auth\/[^)]+\)\.?/gi, '')
          .trim();
        if (cleaned.length > 0 && cleaned !== 'Error') {
          return cleaned;
        }
      }
      return 'Something went wrong. Please try again.';
    }
  }
}

export type { FirebaseUser };
export default auth;
