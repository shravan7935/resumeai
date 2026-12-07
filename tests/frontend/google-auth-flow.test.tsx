// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import * as firebaseAuthModule from 'firebase/auth';
import {
  signInWithGoogle,
  completeGoogleRedirectSignIn,
  signInWithEmail,
  shouldFallbackToGoogleRedirect,
} from '../../src/services/authService';
import { AuthProvider } from '../../src/context/AuthContext';
import { AuthPage } from '../../src/pages/AuthPage';
import { ThemeProvider } from '../../src/context/ThemeContext';
import { ToastProvider } from '../../src/components/ui/Toast';
import { formatAuthError } from '../../src/lib/firebase/auth';
import * as userServiceModule from '../../src/services/userService';

vi.mock('firebase/auth', () => {
  const mockAuth = { currentUser: null };
  class MockGoogleAuthProvider {
    providerId = 'google.com';
    setCustomParameters = vi.fn();
  }
  return {
    getAuth: vi.fn(() => mockAuth),
    GoogleAuthProvider: MockGoogleAuthProvider,
    EmailAuthProvider: { credential: vi.fn((e: string, p: string) => ({ email: e, pass: p })) },
    onAuthStateChanged: vi.fn((_auth: any, cb: (u: any) => void) => {
      cb(null);
      return vi.fn();
    }),
    signInWithPopup: vi.fn(),
    signInWithRedirect: vi.fn(),
    getRedirectResult: vi.fn(async () => null),
    signInWithEmailAndPassword: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(),
    signOut: vi.fn(),
    updateProfile: vi.fn(),
    sendPasswordResetEmail: vi.fn(),
    reauthenticateWithCredential: vi.fn(),
    reauthenticateWithPopup: vi.fn(),
    updatePassword: vi.fn(),
    deleteUser: vi.fn(),
    linkWithPopup: vi.fn(),
    linkWithCredential: vi.fn(),
    unlink: vi.fn(),
    setPersistence: vi.fn(async () => undefined),
    browserLocalPersistence: { type: 'LOCAL' },
    browserSessionPersistence: { type: 'SESSION' },
  };
});

vi.mock('../../src/services/userService', () => ({
  ensureUserProfile: vi.fn(async (uid: string, data: any) => ({
    uid,
    displayName: data.displayName || 'Test User',
    email: data.email || 'test@example.com',
    ...data,
  })),
  getUserProfile: vi.fn(async (uid: string) => ({
    uid,
    displayName: 'Test User',
    email: 'test@example.com',
  })),
  updateUserProfile: vi.fn(),
  updateNotificationPreferences: vi.fn(),
  deleteUserData: vi.fn(),
}));

vi.mock('../../src/lib/storage/localStore', () => ({
  getActiveLocalUser: vi.fn(() => null),
  clearAllLocalUserData: vi.fn(),
}));

vi.mock('../../src/services/analysisService', () => ({
  clearAnalysesCache: vi.fn(),
}));

function makeFirebaseError(code: string, message = 'Firebase error'): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

describe('Google Sign-In Popup, Redirect Fallback & Error Handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    vi.mocked(firebaseAuthModule.onAuthStateChanged).mockImplementation((_auth: any, cb: any) => {
      cb(null);
      return vi.fn();
    });
    vi.mocked(firebaseAuthModule.getRedirectResult).mockResolvedValue(null);
  });

  afterEach(() => {
    window.sessionStorage.clear();
  });

  describe('authService Google sign-in & redirect fallback', () => {
    it('completes Google sign-in via popup directly without awaiting setPersistence first', async () => {
      const mockUser = {
        uid: 'google-uid-1',
        displayName: 'Aarav Sharma',
        email: 'aarav@example.com',
        photoURL: 'https://example.com/avatar.png',
        providerData: [{ providerId: 'google.com' }],
      };

      vi.mocked(firebaseAuthModule.signInWithPopup).mockResolvedValueOnce({
        user: mockUser,
      } as any);

      const result = await signInWithGoogle({ redirectPath: '/dashboard' });

      expect(firebaseAuthModule.setPersistence).not.toHaveBeenCalled();
      expect(firebaseAuthModule.signInWithPopup).toHaveBeenCalledTimes(1);
      expect(firebaseAuthModule.signInWithRedirect).not.toHaveBeenCalled();
      expect(result.redirected).toBe(false);
      expect(result.user).toEqual(mockUser);
      expect(userServiceModule.ensureUserProfile).toHaveBeenCalledWith(
        'google-uid-1',
        expect.objectContaining({ provider: 'google.com', email: 'aarav@example.com' })
      );
    });

    it('falls back gracefully to signInWithRedirect when popup is blocked (auth/popup-blocked)', async () => {
      vi.mocked(firebaseAuthModule.signInWithPopup).mockRejectedValueOnce(
        makeFirebaseError('auth/popup-blocked')
      );
      vi.mocked(firebaseAuthModule.signInWithRedirect).mockResolvedValueOnce(undefined as never);

      const result = await signInWithGoogle({ redirectPath: '/analyze' });

      expect(firebaseAuthModule.signInWithPopup).toHaveBeenCalledTimes(1);
      expect(firebaseAuthModule.setPersistence).toHaveBeenCalledWith(
        expect.anything(),
        firebaseAuthModule.browserLocalPersistence
      );
      expect(firebaseAuthModule.signInWithRedirect).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ redirected: true, user: null, profile: null });

      const pendingRaw = window.sessionStorage.getItem('resumeai_google_redirect_pending');
      expect(pendingRaw).toBeTruthy();
      expect(JSON.parse(pendingRaw!).redirectPath).toBe('/analyze');
    });

    it('falls back to signInWithRedirect on auth/operation-not-supported-in-this-environment', async () => {
      vi.mocked(firebaseAuthModule.signInWithPopup).mockRejectedValueOnce(
        makeFirebaseError('auth/operation-not-supported-in-this-environment')
      );
      vi.mocked(firebaseAuthModule.signInWithRedirect).mockResolvedValueOnce(undefined as never);

      const result = await signInWithGoogle();

      expect(firebaseAuthModule.signInWithRedirect).toHaveBeenCalledTimes(1);
      expect(result.redirected).toBe(true);
    });

    it('prevents infinite redirect loop if a recent redirect attempt is already pending', async () => {
      window.sessionStorage.setItem(
        'resumeai_google_redirect_pending',
        JSON.stringify({ startedAt: Date.now(), redirectPath: '/dashboard' })
      );
      vi.mocked(firebaseAuthModule.signInWithPopup).mockRejectedValueOnce(
        makeFirebaseError('auth/popup-blocked')
      );

      await expect(signInWithGoogle()).rejects.toThrow(/redirect is already in progress/i);
      expect(firebaseAuthModule.signInWithRedirect).not.toHaveBeenCalled();
    });

    it('does NOT trigger redirect fallback for closed popup, unauthorized domain, disabled provider, or network error', async () => {
      const nonFallbackCodes = [
        'auth/popup-closed-by-user',
        'auth/cancelled-popup-request',
        'auth/unauthorized-domain',
        'auth/operation-not-allowed',
        'auth/account-exists-with-different-credential',
        'auth/network-request-failed',
        'auth/web-storage-unsupported',
      ];

      for (const code of nonFallbackCodes) {
        vi.clearAllMocks();
        expect(shouldFallbackToGoogleRedirect({ code })).toBe(false);
        vi.mocked(firebaseAuthModule.signInWithPopup).mockRejectedValueOnce(
          makeFirebaseError(code)
        );
        await expect(signInWithGoogle()).rejects.toMatchObject({ code });
        expect(firebaseAuthModule.signInWithRedirect).not.toHaveBeenCalled();
      }
    });

    it('deduplicates concurrent signInWithGoogle requests to prevent multiple popups', async () => {
      let resolvePopup!: (val: any) => void;
      vi.mocked(firebaseAuthModule.signInWithPopup).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePopup = resolve;
          })
      );

      const p1 = signInWithGoogle();
      const p2 = signInWithGoogle();

      expect(firebaseAuthModule.signInWithPopup).toHaveBeenCalledTimes(1);

      resolvePopup({
        user: {
          uid: 'uid-dedup',
          displayName: 'Dedup User',
          email: 'dedup@example.com',
          photoURL: '',
        },
      });

      const [r1, r2] = await Promise.all([p1, p2]);
      expect(r1.user?.uid).toBe('uid-dedup');
      expect(r2.user?.uid).toBe('uid-dedup');
    });

    it('processes redirect result cleanly once, restores redirectPath, and clears pending state', async () => {
      window.sessionStorage.setItem(
        'resumeai_google_redirect_pending',
        JSON.stringify({ startedAt: Date.now() - 2000, redirectPath: '/job-match' })
      );

      const mockRedirectUser = {
        uid: 'redirect-uid-99',
        displayName: 'Priya Verma',
        email: 'priya@example.com',
        photoURL: '',
      };

      let resolveRedirect!: (val: any) => void;
      vi.mocked(firebaseAuthModule.getRedirectResult).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRedirect = resolve;
          })
      );

      const p1 = completeGoogleRedirectSignIn();
      const p2 = completeGoogleRedirectSignIn();

      expect(firebaseAuthModule.getRedirectResult).toHaveBeenCalledTimes(1);

      resolveRedirect({ user: mockRedirectUser });
      const [o1, o2] = await Promise.all([p1, p2]);

      expect(o1?.user.uid).toBe('redirect-uid-99');
      expect(o1?.redirectPath).toBe('/job-match');
      expect(o2).toEqual(o1);
      expect(userServiceModule.ensureUserProfile).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem('resumeai_google_redirect_pending')).toBeNull();
    });

    it('preserves email/password local vs session persistence configuration', async () => {
      vi.mocked(firebaseAuthModule.signInWithEmailAndPassword).mockResolvedValue({
        user: { uid: 'email-uid', displayName: 'Email User', email: 'e@example.com', photoURL: '' },
      } as any);

      await signInWithEmail('e@example.com', 'secret123', true);
      expect(firebaseAuthModule.setPersistence).toHaveBeenLastCalledWith(
        expect.anything(),
        firebaseAuthModule.browserLocalPersistence
      );

      await signInWithEmail('e@example.com', 'secret123', false);
      expect(firebaseAuthModule.setPersistence).toHaveBeenLastCalledWith(
        expect.anything(),
        firebaseAuthModule.browserSessionPersistence
      );
    });
  });

  describe('formatAuthError human-readable error differentiation', () => {
    it('formats every Google/Firebase authentication error code distinctly without exposing secrets', () => {
      expect(formatAuthError({ code: 'auth/popup-blocked' })).toMatch(/blocked.*redirect/i);
      expect(formatAuthError({ code: 'auth/popup-closed-by-user' })).toMatch(/closed.*before completing/i);
      expect(formatAuthError({ code: 'auth/cancelled-popup-request' })).toMatch(/replaced|already open/i);
      expect(formatAuthError({ code: 'auth/unauthorized-domain' })).toMatch(/is not authorized in Firebase Authentication/i);
      expect(formatAuthError({ code: 'auth/operation-not-allowed' })).toMatch(/not enabled/i);
      expect(formatAuthError({ code: 'auth/account-exists-with-different-credential' })).toMatch(/different sign-in method/i);
      expect(formatAuthError({ code: 'auth/network-request-failed' })).toMatch(/network connection failed/i);
      expect(formatAuthError({ code: 'auth/web-storage-unsupported' })).toMatch(/storage is unavailable/i);
      expect(formatAuthError({ code: 'auth/operation-not-supported-in-this-environment' })).toMatch(/not supported/i);
    });
  });

  describe('AuthProvider + AuthPage UI integration', () => {
    const renderAuthFlow = (initialEntry: any = '/login') =>
      render(
        <ThemeProvider>
          <ToastProvider>
            <AuthProvider>
              <MemoryRouter initialEntries={[initialEntry]}>
                <Routes>
                  <Route path="/login" element={<AuthPage initialMode="signin" />} />
                  <Route path="/dashboard" element={<div>Dashboard Screen</div>} />
                  <Route path="/analyze" element={<div>Analyze Screen</div>} />
                </Routes>
              </MemoryRouter>
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      );

    it('authenticates via popup on button click, prevents duplicate clicks, and redirects cleanly', async () => {
      let resolvePopup!: (v: any) => void;
      vi.mocked(firebaseAuthModule.signInWithPopup).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePopup = resolve;
          })
      );

      renderAuthFlow('/login');

      const googleBtn = await screen.findByRole('button', { name: /continue with google/i });
      fireEvent.click(googleBtn);
      fireEvent.click(googleBtn); // Rapid second click should be ignored

      expect(firebaseAuthModule.signInWithPopup).toHaveBeenCalledTimes(1);
      expect(googleBtn).toBeDisabled();
      expect(screen.getByText(/connecting to google/i)).toBeInTheDocument();

      resolvePopup({
        user: {
          uid: 'ui-google-1',
          displayName: 'UI Google User',
          email: 'uigoogle@example.com',
          photoURL: '',
          providerData: [{ providerId: 'google.com' }],
        },
      });

      await waitFor(() => {
        expect(screen.getByText('Signed in successfully with Google.')).toBeInTheDocument();
      });
    });

    it('switches smoothly to redirect fallback when popup is blocked and shows no popup-blocked error toast', async () => {
      vi.mocked(firebaseAuthModule.signInWithPopup).mockRejectedValueOnce(
        makeFirebaseError('auth/popup-blocked')
      );
      vi.mocked(firebaseAuthModule.signInWithRedirect).mockResolvedValueOnce(undefined as never);

      renderAuthFlow({ pathname: '/login', state: { from: { pathname: '/analyze' } } });

      const googleBtn = await screen.findByRole('button', { name: /continue with google/i });
      fireEvent.click(googleBtn);

      await waitFor(() => {
        expect(firebaseAuthModule.signInWithRedirect).toHaveBeenCalledTimes(1);
      });

      expect(screen.getByText(/redirecting to google\.\.\./i)).toBeInTheDocument();
      expect(googleBtn).toBeDisabled();
      expect(
        screen.queryByText(/please allow popups and try again/i)
      ).not.toBeInTheDocument();
    });

    it('completes redirect sign-in on startup and navigates to the preserved target route', async () => {
      window.sessionStorage.setItem(
        'resumeai_google_redirect_pending',
        JSON.stringify({ startedAt: Date.now(), redirectPath: '/analyze' })
      );

      vi.mocked(firebaseAuthModule.getRedirectResult).mockResolvedValueOnce({
        user: {
          uid: 'redir-user-1',
          displayName: 'Returned User',
          email: 'returned@example.com',
          photoURL: '',
          providerData: [{ providerId: 'google.com' }],
        },
      } as any);

      renderAuthFlow('/login');

      await waitFor(() => {
        expect(screen.getByText('Analyze Screen')).toBeInTheDocument();
      });
    });

    it('displays a meaningful single error toast if returning from a failed redirect sign-in', async () => {
      vi.mocked(firebaseAuthModule.getRedirectResult).mockRejectedValueOnce(
        makeFirebaseError('auth/network-request-failed')
      );

      renderAuthFlow('/login');

      await waitFor(() => {
        expect(
          screen.getByText(/network connection failed\. please check your connection/i)
        ).toBeInTheDocument();
      });
    });
  });
});
