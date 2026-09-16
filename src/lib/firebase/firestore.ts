import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
  Firestore,
} from 'firebase/firestore';
import { app, firebaseConfig } from './config';

export const db: Firestore =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);

export interface FirestoreUserData {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  targetRole?: string;
  experienceLevel?: string;
  university?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

/**
 * Fetch a user's profile document from Firestore
 */
export async function getUserProfile(uid: string): Promise<FirestoreUserData | null> {
  try {
    const userDocRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userDocRef);
    if (userSnap.exists()) {
      return userSnap.data() as FirestoreUserData;
    }
    return null;
  } catch (error) {
    console.error('Error fetching user profile from Firestore:', error);
    throw error;
  }
}

/**
 * Create or initialize a user profile document in Firestore
 */
export async function createUserProfile(
  uid: string,
  data: {
    displayName: string;
    email: string;
    photoURL?: string;
    targetRole?: string;
    experienceLevel?: string;
    university?: string;
  }
): Promise<FirestoreUserData> {
  try {
    const userDocRef = doc(db, 'users', uid);
    const existing = await getDoc(userDocRef);

    if (existing.exists()) {
      const existingData = existing.data() as FirestoreUserData;
      // Update any newly provided fields if needed
      await updateDoc(userDocRef, {
        displayName: data.displayName || existingData.displayName || '',
        photoURL: data.photoURL || existingData.photoURL || '',
        updatedAt: serverTimestamp(),
      });
      return {
        ...existingData,
        displayName: data.displayName || existingData.displayName || '',
        photoURL: data.photoURL || existingData.photoURL || '',
      };
    }

    const newUserData: FirestoreUserData = {
      uid,
      displayName: data.displayName || '',
      email: data.email || '',
      photoURL: data.photoURL || '',
      targetRole: data.targetRole || '',
      experienceLevel: data.experienceLevel || '',
      university: data.university || '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(userDocRef, newUserData);
    return newUserData;
  } catch (error) {
    console.error('Error creating user profile in Firestore:', error);
    throw error;
  }
}

/**
 * Update editable profile details in Firestore
 */
export async function updateUserProfile(
  uid: string,
  updates: Partial<Omit<FirestoreUserData, 'uid' | 'email' | 'createdAt'>>
): Promise<void> {
  try {
    const userDocRef = doc(db, 'users', uid);
    await updateDoc(userDocRef, {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.error('Error updating user profile in Firestore:', error);
    throw error;
  }
}

export default db;
