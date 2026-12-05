// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import * as firestoreModule from 'firebase/firestore';
import { ToastProvider, useToast } from '../../src/components/ui/Toast';
import { Modal } from '../../src/components/ui/Modal';
import { AnalysisProvider, useAnalysis } from '../../src/context/AnalysisContext';
import { getUserResumes, clearResumesCache } from '../../src/services/resumeService';
import { ProtectedRoute } from '../../src/components/common/ProtectedRoute';
import { DashboardPage } from '../../src/pages/DashboardPage';
import * as analysisService from '../../src/services/analysisService';
import * as jobMatchService from '../../src/services/jobMatchService';

const mockUseAuth = vi.fn();
vi.mock('../../src/context/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('../../src/lib/firebase/auth', () => ({
  auth: {
    currentUser: {
      uid: 'uid-phase11-test',
      email: 'phase11@example.test',
    },
  },
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, name) => ({ collectionName: name })),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  query: vi.fn((...args) => ({ queryArgs: args })),
  where: vi.fn((field, op, val) => ({ where: [field, op, val] })),
  limit: vi.fn((n) => ({ limit: n })),
  serverTimestamp: vi.fn(() => 'MOCK_TIMESTAMP'),
}));

vi.mock('../../src/lib/firebase/firestore', () => ({
  db: {},
}));

describe('Phase 11 — Frontend Performance, Memoization & Backlog Fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearResumesCache();
    mockUseAuth.mockReturnValue({
      isAuthenticated: false,
      loading: false,
      currentUser: null,
    });
  });

  it('renders ToastProvider and Modal cleanly using CSS transitions without motion/react', () => {
    const ToastTrigger: React.FC = () => {
      const { toast } = useToast();
      return (
        <button type="button" onClick={() => toast.success('Saved!', 'Profile updated')}>
          Trigger Toast
        </button>
      );
    };

    const onClose = vi.fn();
    render(
      <ToastProvider>
        <ToastTrigger />
        <Modal isOpen={true} onClose={onClose} title="Phase 11 Modal" description="Accessible modal">
          <p>Modal content</p>
        </Modal>
      </ToastProvider>
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Phase 11 Modal')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Toast' }));
    expect(screen.getByText('Saved!')).toBeInTheDocument();
    expect(screen.getByText('Profile updated')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('Saved!')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('memoizes AnalysisContext action callbacks across context state updates', () => {
    const observedCallbacks: Array<{
      saveAnalysisResult: unknown;
      clearAnalysis: unknown;
    }> = [];

    const Consumer: React.FC = () => {
      const { saveAnalysisResult, clearAnalysis, analysisResult } = useAnalysis();
      observedCallbacks.push({ saveAnalysisResult, clearAnalysis });
      return (
        <div>
          <span data-testid="score">{analysisResult?.overallScore ?? 'none'}</span>
          <button
            type="button"
            onClick={() =>
              saveAnalysisResult({
                id: 'an-1',
                overallScore: 88,
              } as any)
            }
          >
            Save
          </button>
        </div>
      );
    };

    render(
      <AnalysisProvider>
        <Consumer />
      </AnalysisProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByTestId('score')).toHaveTextContent('88');
    expect(observedCallbacks.length).toBeGreaterThanOrEqual(2);
    expect(observedCallbacks[0].saveAnalysisResult).toBe(observedCallbacks[1].saveAnalysisResult);
    expect(observedCallbacks[0].clearAnalysis).toBe(observedCallbacks[1].clearAnalysis);
  });

  it('bounds getUserResumes Firestore query with limit(100) by default and caps custom limitCount at 200', async () => {
    vi.mocked(firestoreModule.getDocs).mockResolvedValue({
      forEach: () => {},
    } as any);

    await getUserResumes(false, { forceRefresh: true });
    expect(firestoreModule.limit).toHaveBeenCalledWith(100);

    await getUserResumes(false, { forceRefresh: true, limitCount: 500 });
    expect(firestoreModule.limit).toHaveBeenLastCalledWith(200);
  });

  it('redirects unauthenticated users away from protected routes to /login', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/login" element={<div>Login Gate</div>} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <div>Private Dashboard</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('Login Gate')).toBeInTheDocument();
    expect(screen.queryByText('Private Dashboard')).not.toBeInTheDocument();
  });

  it('renders DashboardPage safely when job.matchingSkills contains structured {skill, importance, evidence} objects', async () => {
    mockUseAuth.mockReturnValue({
      isAuthenticated: true,
      loading: false,
      currentUser: { uid: 'uid-dash', displayName: 'Test User' },
      userProfile: { displayName: 'Test User' },
    });

    vi.spyOn(analysisService, 'getUserAnalyses').mockResolvedValueOnce([] as any);
    vi.spyOn(jobMatchService, 'getUserJobMatches').mockResolvedValueOnce([
      {
        id: 'jm-1',
        userId: 'uid-dash',
        targetRole: 'Senior Engineer',
        resumeFileName: 'Resume.pdf',
        matchScore: 92,
        matchPercentage: 92,
        matchingSkills: [
          { skill: 'TypeScript', importance: 'High', evidence: 'Used in production' },
          { skill: 'React', importance: 'High', evidence: '5+ years' },
        ],
      } as any,
    ]);

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('TypeScript')).toBeInTheDocument();
    expect(screen.getByText('React')).toBeInTheDocument();
  });
});
