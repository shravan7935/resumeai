import { describe, it, expect, vi, beforeEach } from 'vitest';
import { deleteUserData } from '../../src/services/userService';
import { deleteUserAccount } from '../../src/services/authService';
import { auth } from '../../src/lib/firebase/auth';
import { storage } from '../../src/lib/firebase/storage';
import * as firestoreModule from 'firebase/firestore';
import * as authModule from 'firebase/auth';
import * as storageModule from 'firebase/storage';
import * as localStoreModule from '../../src/lib/storage/localStore';

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: { currentUser: null },
  googleProvider: {},
}));

vi.mock('../../src/lib/firebase/firestore', () => ({
  db: {},
}));

vi.mock('../../src/lib/firebase/storage', () => ({
  storage: {},
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: vi.fn((_db, col, id) => ({ path: `${col}/${id}` })),
  query: vi.fn(),
  where: vi.fn(),
  getDocs: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(),
  serverTimestamp: vi.fn(),
}));

vi.mock('firebase/auth', () => ({
  reauthenticateWithCredential: vi.fn(),
  reauthenticateWithPopup: vi.fn(),
  EmailAuthProvider: { credential: vi.fn(() => ({})) },
  deleteUser: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock('firebase/storage', () => ({
  ref: vi.fn((_storage, path) => ({ fullPath: path })),
  listAll: vi.fn(),
  deleteObject: vi.fn(),
}));

vi.mock('../../src/lib/storage/localStore', () => ({
  clearAllLocalUserData: vi.fn(),
  getActiveLocalUser: vi.fn(() => null),
  getLocalUserProfile: vi.fn(() => null),
  setLocalUserProfile: vi.fn(),
  updateLocalNotificationPreferences: vi.fn(),
  getRegisteredLocalAccounts: vi.fn(() => []),
  saveRegisteredLocalAccount: vi.fn(),
  setActiveLocalUser: vi.fn(),
  clearActiveLocalUser: vi.fn(),
  getLocalResumes: vi.fn(() => []),
  saveLocalResume: vi.fn(),
}));

describe('Account Deletion & Data Cleanup Service', () => {
  const mockUid = 'user-to-delete-123';

  beforeEach(() => {
    vi.clearAllMocks();
    (auth as any).currentUser = {
      uid: mockUid,
      email: 'user@example.com',
      providerData: [{ providerId: 'password' }],
      getIdTokenResult: vi.fn().mockResolvedValue({ authTime: new Date().toISOString() }),
      getIdToken: vi.fn().mockResolvedValue('valid-token-for-delete'),
    };
  });

  describe('deleteUserData (Fail-Closed Zero-Trust)', () => {
    it('rejects attempt to delete another user data', async () => {
      // currentUser is mockUid, but target is different
      await expect(deleteUserData('different-uid-999')).rejects.toThrow(
        'Unauthorized: You cannot delete data belonging to another user.'
      );
    });

    it('rejects empty or invalid UID', async () => {
      await expect(deleteUserData('')).rejects.toThrow('Valid user UID is required');
    });

    it('reports failure and retains local storage if a Firestore query fails', async () => {
      // Mock one collection query failing
      vi.mocked(firestoreModule.getDocs).mockRejectedValueOnce(new Error('Permission denied on analyses'));

      const result = await deleteUserData(mockUid);

      expect(result.success).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0]).toContain('Failed to query collection');

      // Crucial: local storage must NOT be cleared when cloud delete was incomplete
      expect(localStoreModule.clearAllLocalUserData).not.toHaveBeenCalled();
    });

    it('successfully cascades through all collections and clears localStore', async () => {
      // Mock empty/successful query returns for all 7 collections
      vi.mocked(firestoreModule.getDocs).mockResolvedValue({
        docs: [
          { ref: { id: 'doc-1' } },
          { ref: { id: 'doc-2' } },
        ],
      } as any);

      const mockBatch = {
        delete: vi.fn(),
        commit: vi.fn().mockResolvedValue(undefined),
      };
      vi.mocked(firestoreModule.writeBatch).mockReturnValue(mockBatch as any);

      const result = await deleteUserData(mockUid);

      expect(result.success).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(mockBatch.commit).toHaveBeenCalled();
      // Local storage cleared after full success
      expect(localStoreModule.clearAllLocalUserData).toHaveBeenCalledWith(mockUid);
    });

    it('is safe and idempotent when user has no existing records', async () => {
      vi.mocked(firestoreModule.getDocs).mockResolvedValue({
        docs: [],
      } as any);

      const mockBatch = {
        delete: vi.fn(),
        commit: vi.fn().mockResolvedValue(undefined),
      };
      vi.mocked(firestoreModule.writeBatch).mockReturnValue(mockBatch as any);

      const result = await deleteUserData(mockUid);

      expect(result.success).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('deleteUserAccount Full Workflow', () => {
    it('requires password re-authentication for password-based accounts', async () => {
      await expect(deleteUserAccount()).rejects.toThrow(
        'Please enter your current password to verify authorization.'
      );
    });

    it('aborts deletion immediately if re-authentication fails', async () => {
      const err = new Error('Wrong password');
      (err as any).code = 'auth/wrong-password';
      vi.mocked(authModule.reauthenticateWithCredential).mockRejectedValueOnce(err);

      await expect(
        deleteUserAccount({ currentPassword: 'incorrect-password' })
      ).rejects.toThrow('Your password was entered incorrectly. Account deletion was aborted.');

      // Ensure Firebase Auth user was NOT deleted
      expect(authModule.deleteUser).not.toHaveBeenCalled();
    });

    it('does not delete Firebase Auth user if Firestore cleanup failed', async () => {
      vi.mocked(authModule.reauthenticateWithCredential).mockResolvedValueOnce({} as any);

      // Mock listAll for Storage to succeed
      vi.mocked(storageModule.listAll).mockResolvedValue({
        items: [],
        prefixes: [],
      } as any);

      // Mock Firestore query failure
      vi.mocked(firestoreModule.getDocs).mockRejectedValue(new Error('Network error'));

      await expect(
        deleteUserAccount({ currentPassword: 'correct-password' })
      ).rejects.toThrow('Cloud database cleanup incomplete');

      // Confirm Firebase Auth delete was aborted
      expect(authModule.deleteUser).not.toHaveBeenCalled();
    });

    it('completes entire cascading deletion and calls deleteUser and server purge on success', async () => {
      vi.mocked(authModule.reauthenticateWithCredential).mockResolvedValueOnce({} as any);

      vi.mocked(storageModule.listAll).mockResolvedValue({
        items: [],
        prefixes: [],
      } as any);

      vi.mocked(firestoreModule.getDocs).mockResolvedValue({ docs: [], forEach: vi.fn() } as any);
      const mockBatch = {
        delete: vi.fn(),
        commit: vi.fn().mockResolvedValue(undefined),
      };
      vi.mocked(firestoreModule.writeBatch).mockReturnValue(mockBatch as any);

      // Mock /api/account call
      const mockFetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });
      vi.stubGlobal('fetch', mockFetch);

      await deleteUserAccount({ currentPassword: 'correct-password' });

      // Confirm server purge was called
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/account',
        expect.objectContaining({ method: 'DELETE' })
      );

      // Confirm Firebase Auth deleteUser was called
      expect(authModule.deleteUser).toHaveBeenCalled();
    });
  });
});
