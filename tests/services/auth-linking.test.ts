import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getUserAuthProviders,
  linkGoogleAccount,
  linkPasswordAccount,
  unlinkAuthProvider,
} from '../../src/services/authService';
import { auth, googleProvider } from '../../src/lib/firebase/auth';
import * as authModule from 'firebase/auth';
import * as userServiceModule from '../../src/services/userService';

// Mock Firebase Auth lib
vi.mock('../../src/lib/firebase/auth', () => ({
  auth: { currentUser: null },
  googleProvider: { providerId: 'google.com' },
  formatAuthError: vi.fn((err: any) => err?.message || 'Authentication error'),
}));

// Mock firebase/auth module
vi.mock('firebase/auth', () => ({
  linkWithPopup: vi.fn(),
  linkWithCredential: vi.fn(),
  unlink: vi.fn(),
  EmailAuthProvider: {
    credential: vi.fn((email: string, pass: string) => ({
      providerId: 'password',
      email,
      pass,
    })),
  },
  signInWithPopup: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
  updateProfile: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  reauthenticateWithCredential: vi.fn(),
  reauthenticateWithPopup: vi.fn(),
  updatePassword: vi.fn(),
  deleteUser: vi.fn(),
}));

// Mock userService
vi.mock('../../src/services/userService', () => ({
  ensureUserProfile: vi.fn(async (uid: string, data: any) => ({
    uid,
    displayName: data.displayName || 'Test Candidate',
    email: data.email || 'user@example.com',
    targetRole: 'Full Stack Engineer',
    ...data,
  })),
  getUserProfile: vi.fn(async (uid: string) => ({
    uid,
    displayName: 'Test Candidate',
    email: 'user@example.com',
    targetRole: 'Full Stack Engineer',
  })),
  updateUserProfile: vi.fn(),
  deleteUserData: vi.fn(),
}));

// Mock localStore
vi.mock('../../src/lib/storage/localStore', () => ({
  getActiveLocalUser: vi.fn(() => null),
  clearAllLocalUserData: vi.fn(),
}));

describe('Auth Provider Linking & Safe Unlinking Service (Step 6)', () => {
  const mockUid = 'uid-12345';
  const mockEmail = 'student@college.edu';

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getUserAuthProviders', () => {
    it('accurately detects a single Password provider', () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'password' }],
      };

      const info = getUserAuthProviders();
      expect(info.isPasswordUser).toBe(true);
      expect(info.isGoogleUser).toBe(false);
      expect(info.providerCount).toBe(1);
      expect(info.linkedProviders).toEqual(['password']);
    });

    it('accurately detects a single Google OAuth provider', () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }],
      };

      const info = getUserAuthProviders();
      expect(info.isPasswordUser).toBe(false);
      expect(info.isGoogleUser).toBe(true);
      expect(info.providerCount).toBe(1);
      expect(info.linkedProviders).toEqual(['google.com']);
    });

    it('accurately detects dual linked providers (Google + Password)', () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }, { providerId: 'password' }],
      };

      const info = getUserAuthProviders();
      expect(info.isPasswordUser).toBe(true);
      expect(info.isGoogleUser).toBe(true);
      expect(info.providerCount).toBe(2);
      expect(info.linkedProviders).toContain('google.com');
      expect(info.linkedProviders).toContain('password');
    });

    it('returns empty provider data when no user is signed in', () => {
      (auth as any).currentUser = null;

      const info = getUserAuthProviders();
      expect(info.isPasswordUser).toBe(false);
      expect(info.isGoogleUser).toBe(false);
      expect(info.providerCount).toBe(0);
      expect(info.linkedProviders).toEqual([]);
    });
  });

  describe('linkGoogleAccount', () => {
    it('successfully links Google OAuth and preserves user UID and data', async () => {
      const mockUser = {
        uid: mockUid,
        email: mockEmail,
        displayName: 'Student Engineer',
        photoURL: 'https://example.com/photo.jpg',
        providerData: [{ providerId: 'password' }],
      };
      (auth as any).currentUser = mockUser;

      const updatedUser = {
        ...mockUser,
        providerData: [{ providerId: 'password' }, { providerId: 'google.com' }],
      };

      vi.mocked(authModule.linkWithPopup).mockResolvedValueOnce({
        user: updatedUser as any,
        providerId: 'google.com',
        operationType: 'link',
      });

      const result = await linkGoogleAccount();

      expect(authModule.linkWithPopup).toHaveBeenCalledWith(mockUser, googleProvider);
      // UID is strictly preserved
      expect(result.user.uid).toBe(mockUid);
      expect(userServiceModule.ensureUserProfile).toHaveBeenCalledWith(
        mockUid,
        expect.objectContaining({
          name: 'Student Engineer',
          email: mockEmail,
        })
      );
    });

    it('throws error when user is not authenticated', async () => {
      (auth as any).currentUser = null;

      await expect(linkGoogleAccount()).rejects.toThrow(
        'Authentication required to link a sign-in provider.'
      );
      expect(authModule.linkWithPopup).not.toHaveBeenCalled();
    });

    it('throws error if Google account is already linked', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }],
      };

      await expect(linkGoogleAccount()).rejects.toThrow(
        'Google account is already linked to your profile.'
      );
      expect(authModule.linkWithPopup).not.toHaveBeenCalled();
    });

    it('handles credential-already-in-use conflict safely without corrupting account', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'password' }],
      };

      const conflictErr = { code: 'auth/credential-already-in-use' };
      vi.mocked(authModule.linkWithPopup).mockRejectedValueOnce(conflictErr);

      await expect(linkGoogleAccount()).rejects.toThrow(
        /This Google account is already linked to another ResumeAI profile/i
      );
    });

    it('handles requires-recent-login security challenge', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'password' }],
      };

      const reauthErr = { code: 'auth/requires-recent-login' };
      vi.mocked(authModule.linkWithPopup).mockRejectedValueOnce(reauthErr);

      await expect(linkGoogleAccount()).rejects.toThrow(
        /Your login session has expired. Please sign out, log back in/i
      );
    });

    it('handles popup cancelled/closed gracefully', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'password' }],
      };

      const closedErr = { code: 'auth/popup-closed-by-user' };
      vi.mocked(authModule.linkWithPopup).mockRejectedValueOnce(closedErr);

      await expect(linkGoogleAccount()).rejects.toThrow(
        /Google linking popup was closed. No changes were made./i
      );
    });
  });

  describe('linkPasswordAccount', () => {
    it('successfully links email and password, strictly preserving user UID', async () => {
      const mockUser = {
        uid: mockUid,
        email: mockEmail,
        displayName: 'Google Candidate',
        providerData: [{ providerId: 'google.com' }],
      };
      (auth as any).currentUser = mockUser;

      const updatedUser = {
        ...mockUser,
        providerData: [{ providerId: 'google.com' }, { providerId: 'password' }],
      };

      vi.mocked(authModule.linkWithCredential).mockResolvedValueOnce({
        user: updatedUser as any,
        providerId: 'password',
        operationType: 'link',
      });

      const result = await linkPasswordAccount('SecretPassword123!');

      expect(authModule.EmailAuthProvider.credential).toHaveBeenCalledWith(
        mockEmail,
        'SecretPassword123!'
      );
      expect(authModule.linkWithCredential).toHaveBeenCalled();
      expect(result.user.uid).toBe(mockUid);
    });

    it('rejects passwords shorter than 6 characters', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }],
      };

      await expect(linkPasswordAccount('12345')).rejects.toThrow(
        'Password must be at least 6 characters long.'
      );
      expect(authModule.linkWithCredential).not.toHaveBeenCalled();
    });

    it('rejects unauthenticated attempts', async () => {
      (auth as any).currentUser = null;

      await expect(linkPasswordAccount('ValidPassword123!')).rejects.toThrow(
        'Authentication required to configure password authentication.'
      );
    });

    it('rejects attempts if password provider is already configured', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'password' }],
      };

      await expect(linkPasswordAccount('ValidPassword123!')).rejects.toThrow(
        /Password authentication is already configured for this account/i
      );
      expect(authModule.linkWithCredential).not.toHaveBeenCalled();
    });

    it('handles credential conflict error on password linking', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }],
      };

      const conflictErr = { code: 'auth/credential-already-in-use' };
      vi.mocked(authModule.linkWithCredential).mockRejectedValueOnce(conflictErr);

      await expect(linkPasswordAccount('ValidPassword123!')).rejects.toThrow(
        'An account with this email/password credential already exists.'
      );
    });
  });

  describe('unlinkAuthProvider (Lockout Prevention & Safe Unlinking)', () => {
    it('STRICT LOCKOUT PREVENTION: throws error when attempting to unlink the only sign-in method', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }], // Only 1 provider!
      };

      await expect(unlinkAuthProvider('google.com')).rejects.toThrow(
        'Cannot unlink your only sign-in method. You must have at least one active authentication method to access your account.'
      );

      // Verify unlink was NEVER called on Firebase Auth
      expect(authModule.unlink).not.toHaveBeenCalled();
    });

    it('STRICT LOCKOUT PREVENTION: blocks password unlinking when password is the only method', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'password' }], // Only 1 provider!
      };

      await expect(unlinkAuthProvider('password')).rejects.toThrow(
        'Cannot unlink your only sign-in method. You must have at least one active authentication method to access your account.'
      );

      expect(authModule.unlink).not.toHaveBeenCalled();
    });

    it('successfully unlinks Google provider when Password provider remains', async () => {
      const mockUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }, { providerId: 'password' }],
      };
      (auth as any).currentUser = mockUser;

      const updatedUser = {
        ...mockUser,
        providerData: [{ providerId: 'password' }],
      };
      vi.mocked(authModule.unlink).mockResolvedValueOnce(updatedUser as any);

      const result = await unlinkAuthProvider('google.com');

      expect(authModule.unlink).toHaveBeenCalledWith(mockUser, 'google.com');
      expect(result.user.uid).toBe(mockUid);
      expect(userServiceModule.getUserProfile).toHaveBeenCalledWith(mockUid);
    });

    it('successfully unlinks Password provider when Google provider remains', async () => {
      const mockUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }, { providerId: 'password' }],
      };
      (auth as any).currentUser = mockUser;

      const updatedUser = {
        ...mockUser,
        providerData: [{ providerId: 'google.com' }],
      };
      vi.mocked(authModule.unlink).mockResolvedValueOnce(updatedUser as any);

      const result = await unlinkAuthProvider('password');

      expect(authModule.unlink).toHaveBeenCalledWith(mockUser, 'password');
      expect(result.user.uid).toBe(mockUid);
    });

    it('throws error when unlinking a provider that is not linked', async () => {
      (auth as any).currentUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'password' }, { providerId: 'custom-provider' }],
      };

      await expect(unlinkAuthProvider('google.com')).rejects.toThrow(
        'This Google sign-in method is not linked to your account.'
      );
      expect(authModule.unlink).not.toHaveBeenCalled();
    });

    it('handles requires-recent-login error during unlinking', async () => {
      const mockUser = {
        uid: mockUid,
        email: mockEmail,
        providerData: [{ providerId: 'google.com' }, { providerId: 'password' }],
      };
      (auth as any).currentUser = mockUser;

      const reauthErr = { code: 'auth/requires-recent-login' };
      vi.mocked(authModule.unlink).mockRejectedValueOnce(reauthErr);

      await expect(unlinkAuthProvider('google.com')).rejects.toThrow(
        /Recent authentication is required to unlink a sign-in method/i
      );
    });
  });
});
