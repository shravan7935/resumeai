import {
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  updateProfile as firebaseUpdateProfile,
  sendPasswordResetEmail,
  User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider, formatAuthError } from '../lib/firebase/auth';
import { ensureUserProfile, getUserProfile, updateUserProfile } from './userService';
import { UserProfileData } from '../types';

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
  pass: string
): Promise<{ user: FirebaseUser; profile: UserProfileData }> {
  const trimmedEmail = email.trim().toLowerCase();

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

/**
 * Sign in or Register using real Google OAuth popup with Firebase Authentication.
 * Retrieves UID, displayName, email, photoURL from the Google credential.
 */
export async function signInWithGoogle(): Promise<{
  user: FirebaseUser;
  profile: UserProfileData;
}> {
  // 1. Trigger Google OAuth account picker popup
  const userCredential = await signInWithPopup(auth, googleProvider);
  const user = userCredential.user;

  // 2. Synchronize user profile into Firestore without overwriting existing user data
  const profile = await ensureUserProfile(user.uid, {
    name: user.displayName || 'User',
    displayName: user.displayName || 'User',
    email: user.email || '',
    photoURL: user.photoURL || '',
    provider: 'google.com',
  });

  return { user, profile };
}

/**
 * Sends a real password reset email via Firebase Authentication.
 */
export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

/**
 * Sign out current authenticated user via Firebase Authentication.
 */
export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

export { formatAuthError, getUserProfile, updateUserProfile };
