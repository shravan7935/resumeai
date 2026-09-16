import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth } from '../lib/firebase/auth';
import { db } from '../lib/firebase/firestore';
import {
  getLocalUserProfile,
  setLocalUserProfile,
} from '../lib/storage/localStore';
import { UserProfileData } from '../types';

/**
 * Ensures that a user profile document exists in Firestore under users/{uid}.
 * Does not overwrite existing user data on subsequent sign-ins.
 * Seamlessly catches Firestore errors so authentication never breaks if Firestore is unconfigured.
 */
export async function ensureUserProfile(
  uid: string,
  defaults: {
    displayName?: string;
    name?: string;
    email?: string;
    photoURL?: string;
    provider?: string;
    targetRole?: string;
    experienceLevel?: string;
    university?: string;
  }
): Promise<UserProfileData> {
  const resolvedName = defaults.displayName || defaults.name || 'User';

  try {
    const userDocRef = doc(db, 'users', uid);
    const existingSnap = await getDoc(userDocRef);

    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as UserProfileData;
      const normalized: UserProfileData = {
        uid,
        displayName: existingData.displayName || existingData.name || resolvedName,
        name: existingData.name || existingData.displayName || resolvedName,
        email: existingData.email || defaults.email || '',
        photoURL: existingData.photoURL || defaults.photoURL || '',
        provider: existingData.provider || defaults.provider || 'password',
        targetRole: existingData.targetRole || defaults.targetRole || '',
        experienceLevel: existingData.experienceLevel || defaults.experienceLevel || '',
        university: existingData.university || defaults.university || '',
        createdAt: existingData.createdAt,
        updatedAt: existingData.updatedAt,
      };
      setLocalUserProfile(uid, normalized);
      return normalized;
    }

    const newProfile: UserProfileData = {
      uid,
      displayName: resolvedName,
      name: resolvedName,
      email: defaults.email || '',
      photoURL: defaults.photoURL || '',
      provider: defaults.provider || 'password',
      targetRole: defaults.targetRole || '',
      experienceLevel: defaults.experienceLevel || '',
      university: defaults.university || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userDocRef, newProfile);
    setLocalUserProfile(uid, {
      ...newProfile,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    return newProfile;
  } catch (firestoreErr) {
    console.warn('[UserService] Firestore ensureUserProfile fallback (Firestore may need configuration):', firestoreErr);
    const existing = getLocalUserProfile(uid);
    if (existing) {
      const merged: UserProfileData = {
        ...existing,
        displayName: existing.displayName || existing.name || resolvedName,
        name: existing.name || existing.displayName || resolvedName,
        email: existing.email || defaults.email || '',
        photoURL: existing.photoURL || defaults.photoURL || '',
        provider: existing.provider || defaults.provider || 'password',
      };
      setLocalUserProfile(uid, merged);
      return merged;
    }

    const localProfile: UserProfileData = {
      uid,
      displayName: resolvedName,
      name: resolvedName,
      email: defaults.email || '',
      photoURL: defaults.photoURL || '',
      provider: defaults.provider || 'password',
      targetRole: defaults.targetRole || '',
      experienceLevel: defaults.experienceLevel || '',
      university: defaults.university || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setLocalUserProfile(uid, localProfile);
    return localProfile;
  }
}

/**
 * Retrieves the profile of a user by UID, validating authorization.
 */
export async function getUserProfile(uid: string): Promise<UserProfileData | null> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return null;
  }

  // Authorization check: ensure user only requests their own profile
  if (currentUser.uid !== uid) {
    throw new Error('Unauthorized attempt to read user profile.');
  }

  try {
    const userDocRef = doc(db, 'users', uid);
    const snap = await getDoc(userDocRef);

    if (snap.exists()) {
      const data = snap.data() as UserProfileData;
      setLocalUserProfile(uid, data);
      return data;
    }
  } catch (err) {
    console.warn('[UserService] Firestore getUserProfile deferred to localStore:', err);
  }

  return getLocalUserProfile(uid);
}

/**
 * Updates the profile of the current authenticated user.
 */
export async function updateUserProfile(
  updates: Partial<Omit<UserProfileData, 'uid' | 'email' | 'createdAt'>>
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Authentication required to update user profile.');
  }

  const currentLocal = getLocalUserProfile(currentUser.uid) || {
    uid: currentUser.uid,
    displayName: currentUser.displayName || 'User',
    name: currentUser.displayName || 'User',
    email: currentUser.email || '',
    photoURL: currentUser.photoURL || '',
  };

  const updatedProfile: UserProfileData = {
    ...currentLocal,
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  setLocalUserProfile(currentUser.uid, updatedProfile);

  try {
    const userDocRef = doc(db, 'users', currentUser.uid);
    await updateDoc(userDocRef, {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('[UserService] Firestore updateUserProfile deferred:', err);
  }
}
