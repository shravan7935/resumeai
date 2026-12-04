// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { ProtectedRoute } from '../../src/components/common/ProtectedRoute';
import * as ToastContextModule from '../../src/components/ui/Toast';
import * as AuthContextModule from '../../src/context/AuthContext';

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

describe('Auth Routing & Toast UI Interactions', () => {
  describe('ProtectedRoute Component', () => {
    it('shows loading indicator while authentication is initializing', () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue({
        currentUser: null,
        isAuthenticated: false,
        loading: true,
      } as any);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <ProtectedRoute>
            <div>Protected Dashboard</div>
          </ProtectedRoute>
        </MemoryRouter>
      );

      expect(screen.queryByText('Protected Dashboard')).not.toBeInTheDocument();
      expect(screen.getByText(/loading session/i)).toBeInTheDocument();
    });

    it('redirects unauthenticated users to /login', () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue({
        currentUser: null,
        isAuthenticated: false,
        loading: false,
      } as any);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <div>Protected Dashboard</div>
                </ProtectedRoute>
              }
            />
            <Route path="/login" element={<div>Login Page</div>} />
          </Routes>
        </MemoryRouter>
      );

      expect(screen.queryByText('Protected Dashboard')).not.toBeInTheDocument();
      expect(screen.getByText('Login Page')).toBeInTheDocument();
    });

    it('renders protected children when user is authenticated', () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue({
        currentUser: { uid: 'user-auth-123', email: 'user@example.com' },
        isAuthenticated: true,
        loading: false,
      } as any);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <ProtectedRoute>
            <div>Protected Dashboard Content</div>
          </ProtectedRoute>
        </MemoryRouter>
      );

      expect(screen.getByText('Protected Dashboard Content')).toBeInTheDocument();
    });
  });

  describe('Toast Notifications via ToastProvider', () => {
    it('renders success toast when triggered', () => {
      const ToastTester: React.FC = () => {
        const { toast } = AuthContextModule.useAuth ? { toast: { success: () => {} } } : ({} as any);
        return (
          <div>
            <button
              onClick={() => {
                // We'll use the hook directly inside the provider
              }}
            >
              Trigger
            </button>
          </div>
        );
      };

      const TriggerButton = () => {
        const { toast } = ToastContextModule.useToast();
        return (
          <button onClick={() => toast.success('Profile Saved', 'Your changes were updated in cloud storage.')}>
            Trigger Success
          </button>
        );
      };

      render(
        <ToastContextModule.ToastProvider>
          <TriggerButton />
        </ToastContextModule.ToastProvider>
      );

      const btn = screen.getByRole('button', { name: /trigger success/i });
      fireEvent.click(btn);

      expect(screen.getByText('Profile Saved')).toBeInTheDocument();
      expect(screen.getByText('Your changes were updated in cloud storage.')).toBeInTheDocument();
    });

    it('renders error toast with alert description when triggered', () => {
      const TriggerErrorButton = () => {
        const { toast } = ToastContextModule.useToast();
        return (
          <button onClick={() => toast.error('Analysis Failed', 'Gemini AI rate limit exceeded.')}>
            Trigger Error
          </button>
        );
      };

      render(
        <ToastContextModule.ToastProvider>
          <TriggerErrorButton />
        </ToastContextModule.ToastProvider>
      );

      const btn = screen.getByRole('button', { name: /trigger error/i });
      fireEvent.click(btn);

      expect(screen.getByText('Analysis Failed')).toBeInTheDocument();
      expect(screen.getByText('Gemini AI rate limit exceeded.')).toBeInTheDocument();
    });
  });
});
