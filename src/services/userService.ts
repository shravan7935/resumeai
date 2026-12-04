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
  writeBatch,
} from 'firebase/firestore';
import { auth } from '../lib/firebase/auth';
import { db } from '../lib/firebase/firestore';
import {
  getLocalUserProfile,
  setLocalUserProfile,
  updateLocalNotificationPreferences,
  clearAllLocalUserData,
  getActiveLocalUser,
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
    matchAlerts?: boolean;
    emailAlerts?: boolean;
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
        matchAlerts:
          existingData.matchAlerts !== undefined
            ? Boolean(existingData.matchAlerts)
            : defaults.matchAlerts !== undefined
            ? defaults.matchAlerts
            : true,
        emailAlerts:
          existingData.emailAlerts !== undefined
            ? Boolean(existingData.emailAlerts)
            : defaults.emailAlerts !== undefined
            ? defaults.emailAlerts
            : true,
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
      matchAlerts: defaults.matchAlerts !== undefined ? defaults.matchAlerts : true,
      emailAlerts: defaults.emailAlerts !== undefined ? defaults.emailAlerts : true,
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
        matchAlerts:
          existing.matchAlerts !== undefined
            ? existing.matchAlerts
            : defaults.matchAlerts !== undefined
            ? defaults.matchAlerts
            : true,
        emailAlerts:
          existing.emailAlerts !== undefined
            ? existing.emailAlerts
            : defaults.emailAlerts !== undefined
            ? defaults.emailAlerts
            : true,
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
      matchAlerts: defaults.matchAlerts !== undefined ? defaults.matchAlerts : true,
      emailAlerts: defaults.emailAlerts !== undefined ? defaults.emailAlerts : true,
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
    const activeLocal = getActiveLocalUser();
    if (activeLocal && activeLocal.uid === uid) {
      return getLocalUserProfile(uid);
    }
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
    const activeLocal = getActiveLocalUser();
    if (activeLocal) {
      const currentLocal = getLocalUserProfile(activeLocal.uid) || {
        uid: activeLocal.uid,
        displayName: activeLocal.displayName || 'User',
        email: activeLocal.email || '',
      };
      setLocalUserProfile(activeLocal.uid, {
        ...currentLocal,
        ...updates,
        updatedAt: new Date().toISOString(),
      });
      return;
    }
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
    throw err;
  }
}

/**
 * Persists diagnostic notification preferences directly into users/{uid} in Firestore
 * and local storage, ensuring unrelated profile fields remain untouched.
 */
export async function updateNotificationPreferences(
  preferences: { matchAlerts?: boolean; emailAlerts?: boolean }
): Promise<{ persistedToCloud: boolean }> {
  const currentUser = auth.currentUser;

  // 1. If running in offline local development mode without Firebase session
  if (!currentUser) {
    const activeLocal = getActiveLocalUser();
    if (activeLocal) {
      updateLocalNotificationPreferences(activeLocal.uid, preferences);
      return { persistedToCloud: false };
    }
    throw new Error('Authentication required to update notification preferences.');
  }

  // 2. Real Firebase user: update local cache first
  updateLocalNotificationPreferences(currentUser.uid, preferences);

  // 3. Write directly to Firestore document users/{uid}
  try {
    const userDocRef = doc(db, 'users', currentUser.uid);
    try {
      await updateDoc(userDocRef, {
        ...preferences,
        updatedAt: serverTimestamp(),
      });
    } catch (updateErr: any) {
      if (updateErr?.code === 'not-found') {
        await setDoc(
          userDocRef,
          {
            uid: currentUser.uid,
            email: currentUser.email || '',
            displayName: currentUser.displayName || 'User',
            ...preferences,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        throw updateErr;
      }
    }
    return { persistedToCloud: true };
  } catch (firestoreErr) {
    console.warn('[UserService] Firestore updateNotificationPreferences deferred to localStore:', firestoreErr);
    throw new Error('Failed to save notification preferences to cloud storage. Please check your connection.');
  }
}

export interface UserDataDeletionResult {
  success: boolean;
  deletedCounts: Record<string, number>;
  errors: string[];
}

/**
 * Permanently deletes all user-owned records in Firestore across:
 * - resumes
 * - analyses
 * - jobMatches
 * - coverLetters
 * - recommendationActions
 * - skillRoadmaps
 * - jobApplications
 * - users/{uid}
 * Enforces zero-trust caller verification (cannot delete another user's records).
 * Uses batched writes (up to 400 operations per batch) and reports errors transparently.
 * Purges local storage only after cloud deletion completes without errors.
 */
export async function deleteUserData(uid: string): Promise<UserDataDeletionResult> {
  if (!uid || typeof uid !== 'string' || !uid.trim()) {
    throw new Error('Valid user UID is required for data deletion.');
  }

  const currentUser = auth.currentUser;
  const activeLocal = getActiveLocalUser();

  // Strict zero-trust identity verification:
  // Reject requests attempting to delete another user's records.
  if (currentUser) {
    if (currentUser.uid !== uid) {
      throw new Error('Unauthorized: You cannot delete data belonging to another user.');
    }
  } else if (activeLocal) {
    if (activeLocal.uid !== uid) {
      throw new Error('Unauthorized: You cannot delete data belonging to another user.');
    }
    // Offline local user cleanup
    clearAllLocalUserData(uid);
    return {
      success: true,
      deletedCounts: {
        resumes: 0,
        analyses: 0,
        jobMatches: 0,
        coverLetters: 0,
        recommendationActions: 0,
        skillRoadmaps: 0,
        jobApplications: 0,
        userDoc: 0,
      },
      errors: [],
    };
  } else {
    throw new Error('Authentication required to delete user data.');
  }

  const counts: Record<string, number> = {
    resumes: 0,
    analyses: 0,
    jobMatches: 0,
    coverLetters: 0,
    recommendationActions: 0,
    skillRoadmaps: 0,
    jobApplications: 0,
    userDoc: 0,
  };
  const errors: string[] = [];

  // 1. All user-owned collections in Firestore
  const userCollections = [
    'resumes',
    'analyses',
    'jobMatches',
    'coverLetters',
    'recommendationActions',
    'skillRoadmaps',
    'jobApplications',
  ];

  const docsToDelete: Array<{ ref: any; colName: string }> = [];

  for (const colName of userCollections) {
    try {
      const q = query(collection(db, colName), where('userId', '==', uid));
      const snapshot = await getDocs(q);
      for (const docSnap of snapshot.docs) {
        docsToDelete.push({ ref: docSnap.ref, colName });
      }
    } catch (colErr: any) {
      console.error(`[UserService] Error querying ${colName} for user ${uid}:`, colErr);
      errors.push(`Failed to query collection: ${colName}`);
    }
  }

  // 2. Add user profile document users/{uid}
  try {
    const userDocRef = doc(db, 'users', uid);
    docsToDelete.push({ ref: userDocRef, colName: 'userDoc' });
  } catch (docErr: any) {
    console.error(`[UserService] Error referencing user doc ${uid}:`, docErr);
    errors.push('Failed to reference user profile document.');
  }

  // 3. Delete documents using batched writes (up to 400 docs per batch; Firestore limit is 500)
  const BATCH_SIZE = 400;
  for (let i = 0; i < docsToDelete.length; i += BATCH_SIZE) {
    const chunk = docsToDelete.slice(i, i + BATCH_SIZE);
    try {
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.delete(item.ref);
      }
      await batch.commit();
      for (const item of chunk) {
        counts[item.colName] = (counts[item.colName] || 0) + 1;
      }
    } catch (batchErr: any) {
      console.warn(`[UserService] Batch deletion failed, falling back to individual deletes:`, batchErr);
      for (const item of chunk) {
        try {
          await deleteDoc(item.ref);
          counts[item.colName] = (counts[item.colName] || 0) + 1;
        } catch (itemErr: any) {
          console.error(`[UserService] Failed deleting ${item.colName}/${item.ref.id}:`, itemErr);
          errors.push(`Failed to delete record in ${item.colName}`);
        }
      }
    }
  }

  // 4. Fail-closed: only purge local storage if all remote deletes succeeded
  if (errors.length === 0) {
    clearAllLocalUserData(uid);
    return { success: true, deletedCounts: counts, errors: [] };
  } else {
    return { success: false, deletedCounts: counts, errors };
  }
}


