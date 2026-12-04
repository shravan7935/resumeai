// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SettingsPage } from '../../src/pages/SettingsPage';
import * as AuthContextModule from '../../src/context/AuthContext';
import * as AnalysisContextModule from '../../src/context/AnalysisContext';

// Mock AuthContext
vi.mock('../../src/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

// Mock AnalysisContext
vi.mock('../../src/context/AnalysisContext', () => ({
  useAnalysis: vi.fn(() => ({
    clearAnalysis: vi.fn(),
  })),
}));

// Mock Toast hook
vi.mock('../../src/hooks/useToast', () => ({
  useToast: () => ({
    toast: {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    },
  }),
}));

describe('SettingsPage - Provider Linking & Lockout Prevention UI (Step 6)', () => {
  const mockLinkGoogle = vi.fn();
  const mockLinkPassword = vi.fn();
  const mockUnlinkProvider = vi.fn();
  const mockUpdateProfileData = vi.fn();
  const mockUpdateNotificationSettings = vi.fn();
  const mockChangePassword = vi.fn();
  const mockDeleteAccount = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders single-provider state with lockout prevention badge and notice for Password-only user', () => {
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      currentUser: { uid: 'user-pass-1', email: 'pass@example.com', displayName: 'Password User' } as any,
      userProfile: { uid: 'user-pass-1', email: 'pass@example.com', displayName: 'Password User' } as any,
      isAuthenticated: true,
      loading: false,
      authProviders: {
        isPasswordUser: true,
        isGoogleUser: false,
        email: 'pass@example.com',
        linkedProviders: ['password'],
        providerCount: 1,
      },
      getUserInitials: () => 'PU',
      linkGoogle: mockLinkGoogle,
      linkPassword: mockLinkPassword,
      unlinkProvider: mockUnlinkProvider,
      updateProfileData: mockUpdateProfileData,
      updateNotificationSettings: mockUpdateNotificationSettings,
      changePassword: mockChangePassword,
      deleteAccount: mockDeleteAccount,
      reloadUserProfile: vi.fn(),
      signIn: vi.fn(),
      signUp: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    // Check header & badge
    expect(screen.getByText('Account Security & Sign-In Methods')).toBeInTheDocument();
    expect(screen.getByText('1 Method Linked')).toBeInTheDocument();

    // Check Lockout Prevention banner
    expect(screen.getByText(/Lockout Prevention Active:/i)).toBeInTheDocument();

    // Google row: Not connected, has "Connect Google" button
    expect(screen.getByText('Connect Google')).toBeInTheDocument();

    // Password row: Configured, Primary Sign-In badge, Change Password button, NO Unlink button
    expect(screen.getByText('Primary Sign-In')).toBeInTheDocument();
    expect(screen.getByText('Change Password')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /unlink/i })).not.toBeInTheDocument();
  });

  it('renders single-provider state with lockout prevention for Google-only user and opens Set Password modal', async () => {
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      currentUser: { uid: 'user-google-1', email: 'google@example.com', displayName: 'Google User' } as any,
      userProfile: { uid: 'user-google-1', email: 'google@example.com', displayName: 'Google User' } as any,
      isAuthenticated: true,
      loading: false,
      authProviders: {
        isPasswordUser: false,
        isGoogleUser: true,
        email: 'google@example.com',
        linkedProviders: ['google.com'],
        providerCount: 1,
      },
      getUserInitials: () => 'GU',
      linkGoogle: mockLinkGoogle,
      linkPassword: mockLinkPassword,
      unlinkProvider: mockUnlinkProvider,
      updateProfileData: mockUpdateProfileData,
      updateNotificationSettings: mockUpdateNotificationSettings,
      changePassword: mockChangePassword,
      deleteAccount: mockDeleteAccount,
      reloadUserProfile: vi.fn(),
      signIn: vi.fn(),
      signUp: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    // Google row: Connected, marked as Primary Sign-In
    expect(screen.getByText('Google Account')).toBeInTheDocument();
    expect(screen.getByText('Primary Sign-In')).toBeInTheDocument();

    // Password row: Not Configured, has "Set Password" button
    const setPasswordBtn = screen.getByRole('button', { name: /set password/i });
    expect(setPasswordBtn).toBeInTheDocument();

    // Click Set Password button to open modal
    fireEvent.click(setPasswordBtn);

    expect(screen.getByText('Configure a secure password to enable email & password sign-in alongside Google.')).toBeInTheDocument();

    // Fill in short password and test validation
    const passwordInputs = screen.getAllByLabelText(/password/i);
    const newPassInput = passwordInputs.find((input) => input.getAttribute('placeholder') === 'Minimum 6 characters');
    const confirmPassInput = passwordInputs.find((input) => input.getAttribute('placeholder') === 'Re-enter password');

    if (newPassInput && confirmPassInput) {
      fireEvent.change(newPassInput, { target: { value: '123' } });
      fireEvent.change(confirmPassInput, { target: { value: '123' } });

      const allSetPasswordBtns = screen.getAllByRole('button', { name: /set password/i });
      const submitBtn = allSetPasswordBtns.find((b) => b.getAttribute('form') === 'set-password-form') || allSetPasswordBtns[allSetPasswordBtns.length - 1];
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(screen.getByText('Password must be at least 6 characters long.')).toBeInTheDocument();
      });
      expect(mockLinkPassword).not.toHaveBeenCalled();
    }
  });

  it('renders dual-provider state with Unlink buttons and opens confirmation modal with safety guarantee', async () => {
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      currentUser: { uid: 'user-dual-1', email: 'dual@example.com', displayName: 'Dual User' } as any,
      userProfile: { uid: 'user-dual-1', email: 'dual@example.com', displayName: 'Dual User' } as any,
      isAuthenticated: true,
      loading: false,
      authProviders: {
        isPasswordUser: true,
        isGoogleUser: true,
        email: 'dual@example.com',
        linkedProviders: ['google.com', 'password'],
        providerCount: 2,
      },
      getUserInitials: () => 'DU',
      linkGoogle: mockLinkGoogle,
      linkPassword: mockLinkPassword,
      unlinkProvider: mockUnlinkProvider,
      updateProfileData: mockUpdateProfileData,
      updateNotificationSettings: mockUpdateNotificationSettings,
      changePassword: mockChangePassword,
      deleteAccount: mockDeleteAccount,
      reloadUserProfile: vi.fn(),
      signIn: vi.fn(),
      signUp: vi.fn(),
      signInWithGoogle: vi.fn(),
      signOut: vi.fn(),
    });

    render(
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    );

    // Check header
    expect(screen.getByText('2 Methods Linked')).toBeInTheDocument();

    // Lockout notice is hidden when user has 2 providers
    expect(screen.queryByText(/Lockout Prevention Active:/i)).not.toBeInTheDocument();

    // Both providers have Unlink buttons
    const unlinkButtons = screen.getAllByRole('button', { name: /unlink/i });
    expect(unlinkButtons.length).toBe(2);

    // Click Unlink on the first button (Google)
    fireEvent.click(unlinkButtons[0]);

    // Modal opens displaying safety notice
    expect(screen.getByText(/Lockout Prevention Verified/i)).toBeInTheDocument();
    expect(screen.getByText(/You will continue to have access to your account/i)).toBeInTheDocument();

    // Confirm unlink
    const confirmBtn = screen.getByRole('button', { name: /confirm unlink/i });
    fireEvent.click(confirmBtn);

    expect(mockUnlinkProvider).toHaveBeenCalledWith('google.com');
  });
});
