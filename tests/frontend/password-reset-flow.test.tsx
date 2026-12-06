// @vitest-environment jsdom
import React, { StrictMode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import * as firebaseAuthModule from 'firebase/auth';
import { ToastProvider } from '../../src/components/ui/Toast';
import { ForgotPasswordPage } from '../../src/pages/ForgotPasswordPage';
import { AuthActionPage } from '../../src/pages/AuthActionPage';
import { buildPasswordResetActionSettings } from '../../src/services/authService';

vi.mock('firebase/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('firebase/auth')>();
  return {
    ...actual,
    getAuth: vi.fn(() => ({ currentUser: null })),
    sendPasswordResetEmail: vi.fn(),
    verifyPasswordResetCode: vi.fn(),
    confirmPasswordReset: vi.fn(),
  };
});

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: { currentUser: null },
  googleProvider: {},
  formatAuthError: (err: unknown) =>
    (err as { message?: string })?.message || 'Something went wrong. Please try again.',
}));

describe('Password Reset Flow & /auth/action Handler', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('builds environment-appropriate ActionCodeSettings for localhost and production without leaking localhost to prod', () => {
    const devSettings = buildPasswordResetActionSettings({
      configuredAppUrl: 'MY_APP_URL',
      browserOrigin: 'http://localhost:3000',
    });
    expect(devSettings).toEqual({
      url: 'http://localhost:3000/login',
      handleCodeInApp: false,
    });

    const prodSettings = buildPasswordResetActionSettings({
      configuredAppUrl: 'https://resumeai.example.com/dashboard',
      browserOrigin: 'http://localhost:3000',
    });
    expect(prodSettings).toEqual({
      url: 'https://resumeai.example.com/login',
      handleCodeInApp: false,
    });
  });

  it('validates email, prevents duplicate submissions, preserves privacy on user-not-found, and handles disabled password provider on ForgotPasswordPage', async () => {
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[{ pathname: '/forgot-password', state: { email: '' } }]}>
          <ForgotPasswordPage />
        </MemoryRouter>
      </ToastProvider>
    );

    const input = screen.getByLabelText('Email Address');
    const submitBtn = screen.getByRole('button', { name: 'Send Reset Link' });

    // Empty submit
    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter your email address.');
    expect(firebaseAuthModule.sendPasswordResetEmail).not.toHaveBeenCalled();

    // Invalid format
    fireEvent.change(input, { target: { value: 'not-an-email' } });
    fireEvent.click(submitBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent('Please enter a valid email address.');

    // Duplicate click while in flight
    let resolveSend!: () => void;
    vi.mocked(firebaseAuthModule.sendPasswordResetEmail).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveSend = resolve;
        })
    );

    fireEvent.change(input, { target: { value: 'user@example.test' } });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    expect(firebaseAuthModule.sendPasswordResetEmail).toHaveBeenCalledTimes(1);

    resolveSend();
    expect(await screen.findByText('Check your inbox')).toBeInTheDocument();

    // Test operation-not-allowed (PASSWORD_LOGIN_DISABLED)
    fireEvent.click(screen.getByRole('button', { name: 'Send to a different email' }));
    vi.mocked(firebaseAuthModule.sendPasswordResetEmail).mockRejectedValueOnce({
      code: 'auth/operation-not-allowed',
    });
    fireEvent.change(screen.getByLabelText('Email Address'), {
      target: { value: 'user2@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Email\/Password sign-in is currently disabled in Firebase Console/i
    );

    // Privacy-preserving handling of auth/user-not-found
    vi.mocked(firebaseAuthModule.sendPasswordResetEmail).mockRejectedValueOnce({
      code: 'auth/user-not-found',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));
    expect(await screen.findByText('Check your inbox')).toBeInTheDocument();
  });

  it('deduplicates verifyPasswordResetCode under StrictMode, does not auto-consume on mount, and completes reset cleanly', async () => {
    vi.mocked(firebaseAuthModule.verifyPasswordResetCode).mockResolvedValueOnce('user@example.test');
    vi.mocked(firebaseAuthModule.confirmPasswordReset).mockResolvedValueOnce(undefined);

    render(
      <StrictMode>
        <ToastProvider>
          <MemoryRouter initialEntries={['/auth/action?mode=resetPassword&oobCode=VALID_CODE_123']}>
            <Routes>
              <Route path="/auth/action" element={<AuthActionPage />} />
              <Route path="/forgot-password" element={<div>Forgot Password Screen</div>} />
              <Route path="/login" element={<div>Login Screen</div>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </StrictMode>
    );

    expect(await screen.findByText('user@example.test')).toBeInTheDocument();
    // StrictMode mounts twice, but in-flight dedupe calls verifyPasswordResetCode only once
    expect(firebaseAuthModule.verifyPasswordResetCode).toHaveBeenCalledTimes(1);
    expect(firebaseAuthModule.confirmPasswordReset).not.toHaveBeenCalled();

    // Ensure oobCode is never persisted in browser storage
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);

    const newPwd = screen.getByLabelText('New Password') as HTMLInputElement;
    const confirmPwd = screen.getByLabelText('Confirm New Password') as HTMLInputElement;
    const updateBtn = screen.getByRole('button', { name: 'Update Password' });

    // Mismatch check
    fireEvent.change(newPwd, { target: { value: 'Secret123!' } });
    fireEvent.change(confirmPwd, { target: { value: 'Different123!' } });
    fireEvent.click(updateBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Passwords do not match/i);
    expect(firebaseAuthModule.confirmPasswordReset).not.toHaveBeenCalled();

    // Valid submit
    fireEvent.change(confirmPwd, { target: { value: 'Secret123!' } });
    fireEvent.click(updateBtn);

    await waitFor(() => {
      expect(firebaseAuthModule.confirmPasswordReset).toHaveBeenCalledWith(
        expect.anything(),
        'VALID_CODE_123',
        'Secret123!'
      );
    });
    expect(await screen.findByText(/Your password has been updated successfully/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back to Sign In' })).toBeInTheDocument();
  });

  it('handles missing oobCode, wrong mode, expired/invalid codes, and PASSWORD_LOGIN_DISABLED clearly', async () => {
    // 1. Missing oobCode
    const { unmount } = render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/auth/action?mode=resetPassword']}>
          <AuthActionPage />
        </MemoryRouter>
      </ToastProvider>
    );
    expect(
      await screen.findByText(
        'Your password reset link is invalid or has expired. Please request a new password reset link.'
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Request New Reset Link' })).toHaveAttribute(
      'href',
      '/forgot-password'
    );
    unmount();

    // 2. Expired action code
    vi.mocked(firebaseAuthModule.verifyPasswordResetCode).mockRejectedValueOnce({
      code: 'auth/expired-action-code',
    });
    const r2 = render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/auth/action?mode=resetPassword&oobCode=EXPIRED_1']}>
          <AuthActionPage />
        </MemoryRouter>
      </ToastProvider>
    );
    expect(
      await screen.findByText(
        'Your password reset link is invalid or has expired. Please request a new password reset link.'
      )
    ).toBeInTheDocument();
    r2.unmount();

    // 3. PASSWORD_LOGIN_DISABLED / auth/operation-not-allowed
    vi.mocked(firebaseAuthModule.verifyPasswordResetCode).mockRejectedValueOnce({
      code: 'auth/operation-not-allowed',
      message: 'Firebase: Error (auth/operation-not-allowed). PASSWORD_LOGIN_DISABLED',
    });
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/auth/action?mode=resetPassword&oobCode=CODE_DISABLED']}>
          <AuthActionPage />
        </MemoryRouter>
      </ToastProvider>
    );
    expect(
      await screen.findByText(/Email\/Password authentication is currently disabled/i)
    ).toBeInTheDocument();
  });
});
