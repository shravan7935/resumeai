// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Header } from '../../src/components/common/Header';
import { Sidebar } from '../../src/components/common/Sidebar';
import { PUBLIC_NAV_LINKS, SIDEBAR_NAV_SECTIONS } from '../../src/data/navigation';
import { NotFoundPage } from '../../src/pages/NotFoundPage';
import { PlaceholderPage } from '../../src/pages/PlaceholderPage';
import { AppRoutes } from '../../src/routes/AppRoutes';
import { ScrollToHash } from '../../src/components/common/ScrollToHash';
import { RouteErrorBoundary } from '../../src/components/common/RouteErrorBoundary';
import { ToastProvider } from '../../src/components/ui/Toast';
import * as AuthContextModule from '../../src/context/AuthContext';
import * as AnalysisContextModule from '../../src/context/AnalysisContext';
import * as analysisServiceModule from '../../src/services/analysisService';
import * as jobMatchServiceModule from '../../src/services/jobMatchService';

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../src/context/AnalysisContext', () => ({
  useAnalysis: vi.fn(),
}));

vi.mock('../../src/services/analysisService', () => ({
  getUserAnalyses: vi.fn(),
}));

vi.mock('../../src/services/jobMatchService', () => ({
  getUserJobMatches: vi.fn(),
}));

const unauthenticatedAuthMock = {
  currentUser: null,
  userProfile: null,
  isAuthenticated: false,
  loading: false,
  authProviders: {
    isPasswordUser: false,
    isGoogleUser: false,
    email: null,
    linkedProviders: [],
    providerCount: 0,
  },
  getUserInitials: () => 'U',
  signOut: vi.fn(),
};

const authenticatedAuthMock = {
  currentUser: {
    uid: 'user-auth-1',
    displayName: 'Alex Tester',
    email: 'alex@example.com',
  },
  userProfile: {
    uid: 'user-auth-1',
    displayName: 'Alex Tester',
    email: 'alex@example.com',
    targetRole: 'Software Engineer',
  },
  isAuthenticated: true,
  loading: false,
  authProviders: {
    isPasswordUser: true,
    isGoogleUser: false,
    email: 'alex@example.com',
    linkedProviders: ['password'],
    providerCount: 1,
  },
  getUserInitials: () => 'AT',
  signOut: vi.fn(),
};

const defaultAnalysisContextMock = {
  currentAnalysis: null,
  analysisResult: null,
  setCurrentAnalysis: vi.fn(),
  saveAnalysisResult: vi.fn(),
  getAnalysisById: vi.fn(),
  clearAnalysis: vi.fn(),
};

describe('Frontend Navigation & Workflow Verifications', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(AnalysisContextModule.useAnalysis).mockReturnValue(
      defaultAnalysisContextMock as any
    );
    vi.mocked(analysisServiceModule.getUserAnalyses).mockResolvedValue([]);
    vi.mocked(jobMatchServiceModule.getUserJobMatches).mockResolvedValue([]);
  });

  describe('Public & Sidebar Navigation Data Consistency', () => {
    it('does not contain dangling Pricing link in PUBLIC_NAV_LINKS and keeps Knowledge Hub', () => {
      const hasPricing = PUBLIC_NAV_LINKS.some(
        (link) => link.name.toLowerCase().includes('pricing') || link.href.includes('pricing')
      );
      expect(hasPricing).toBe(false);

      const hasKnowledgeHub = PUBLIC_NAV_LINKS.some((link) => link.href === '/help');
      expect(hasKnowledgeHub).toBe(true);
    });

    it('includes all core application features in SIDEBAR_NAV_SECTIONS without duplicates', () => {
      const items = SIDEBAR_NAV_SECTIONS.flatMap((section) => section.items);
      const hrefs = items.map((item) => item.href);

      expect(new Set(hrefs).size).toBe(hrefs.length);
      expect(hrefs).toEqual(
        expect.arrayContaining([
          '/dashboard',
          '/analyze',
          '/builder',
          '/job-match',
          '/skill-gap',
          '/applications',
          '/settings',
          '/help',
        ])
      );
    });

    it('renders Sidebar navigation including Skill Gap & Roadmap and Application Tracker', () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(authenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <Sidebar />
        </MemoryRouter>
      );

      expect(screen.getByRole('link', { name: /dashboard/i })).toHaveAttribute('href', '/dashboard');
      expect(screen.getByRole('link', { name: /resume analyzer/i })).toHaveAttribute('href', '/analyze');
      expect(screen.getByRole('link', { name: /resume builder/i })).toHaveAttribute('href', '/builder');
      expect(screen.getByRole('link', { name: /job match/i })).toHaveAttribute('href', '/job-match');
      expect(screen.getByRole('link', { name: /skill gap & roadmap/i })).toHaveAttribute('href', '/skill-gap');
      expect(screen.getByRole('link', { name: /application tracker/i })).toHaveAttribute('href', '/applications');
      expect(screen.getByRole('link', { name: /^settings$/i })).toHaveAttribute('href', '/settings');
    });
  });

  describe('Public Landing Page, Demo Access & Protected Routes', () => {
    it('renders landing page for unauthenticated users with public demo and analyze CTAs', () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(unauthenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/']}>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      expect(screen.getByText(/turn your resume into more/i)).toBeInTheDocument();

      const exploreDemoBtn = screen.getByRole('link', { name: /explore demo dashboard/i });
      expect(exploreDemoBtn).toHaveAttribute('href', '/demo');

      const analyzeBtn = screen.getByRole('link', { name: /analyze resume free/i });
      expect(analyzeBtn).toHaveAttribute('href', '/demo/analysis');
    });

    it('allows unauthenticated users to explore Demo Dashboard without forcing login or touching user data', async () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(unauthenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/demo']}>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      expect(
        await screen.findByRole('heading', { name: /candidate demo dashboard/i })
      ).toBeInTheDocument();
      expect(screen.getByText(/public demo mode:/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Sample_Software_Engineer_Resume\.pdf/i).length).toBeGreaterThan(0);
      expect(analysisServiceModule.getUserAnalyses).not.toHaveBeenCalled();
      expect(jobMatchServiceModule.getUserJobMatches).not.toHaveBeenCalled();
    });

    it('navigates from LandingPage Analyze Resume CTA to sample analysis experience with login/signup flow', async () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(unauthenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/']}>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole('link', { name: /analyze resume free/i }));

      expect(
        await screen.findByRole('heading', { name: /sample resume analysis report/i })
      ).toBeInTheDocument();
      expect(
        screen.getByText(/uploading your own pdf or docx resume and running personalized ai diagnostics requires a free account/i)
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /analyze your resume free/i })).toHaveAttribute('href', '/signup');
    });

    it('navigates from PublicLayout Job Match link to sample job match preview without redirect loops', async () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(unauthenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/']}>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      const jobMatchLinks = screen.getAllByRole('link', { name: /^job match$/i });
      expect(jobMatchLinks[0]).toHaveAttribute('href', '/demo/job-match');
      fireEvent.click(jobMatchLinks[0]);

      expect(
        await screen.findByRole('heading', { name: /sample job match preview/i })
      ).toBeInTheDocument();
      expect(screen.getByText(/senior frontend engineer \(sample\) \(91%\)/i)).toBeInTheDocument();
      expect(jobMatchServiceModule.getUserJobMatches).not.toHaveBeenCalled();
    });

    it('redirects unauthenticated direct access to protected routes (/analyze, /dashboard, /job-match) to /login with contextual prompt', () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(unauthenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/analyze']}>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
      expect(
        screen.getByText(/sign in or create a free account to upload your resume/i)
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: /explore the interactive demo without signing in/i })
      ).toHaveAttribute('href', '/demo');
    });

    it('renders authenticated Dashboard and routes authenticated public CTA directly to /analyze', async () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(authenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      expect(await screen.findByText(/welcome back, alex!/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /skill gap & roadmap/i })).toHaveAttribute('href', '/skill-gap');
      expect(screen.getByRole('link', { name: /^application tracker$/i })).toHaveAttribute('href', '/applications');
    });

    it('routes authenticated LandingPage Analyze CTA directly to /analyze', () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(authenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/']}>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      expect(screen.getByRole('link', { name: /analyze resume free/i })).toHaveAttribute('href', '/analyze');
      const goToAppLink = screen.getByRole('link', { name: /go to app/i });
      expect(goToAppLink).toHaveAttribute('href', '/dashboard');
      expect(goToAppLink.className).not.toContain('xs:');
      expect(screen.getByRole('button', { name: /sign out/i })).toBeInTheDocument();
    });

    it('keeps Sign In and Explore Demo visible on desktop without non-standard xs breakpoints', () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(unauthenticatedAuthMock as any);

      render(
        <MemoryRouter initialEntries={['/']}>
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      const signInLink = screen.getByRole('link', { name: /^sign in$/i });
      const demoLink = screen.getByRole('link', { name: /^explore demo$/i });
      expect(signInLink).toHaveAttribute('href', '/login');
      expect(demoLink).toHaveAttribute('href', '/demo');
      expect(signInLink.className).not.toContain('xs:');
      expect(demoLink.className).not.toContain('xs:');
    });

    it('scrolls to #features and #how-it-works when clicked on landing page and when navigated from another route', async () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue(unauthenticatedAuthMock as any);

      const scrollMock = vi.fn();
      Element.prototype.scrollIntoView = scrollMock;

      render(
        <MemoryRouter initialEntries={['/demo']}>
          <ScrollToHash />
          <ToastProvider>
            <AppRoutes />
          </ToastProvider>
        </MemoryRouter>
      );

      // Wait for lazy /demo route to mount PublicLayout before clicking Features
      expect(
        await screen.findByRole('heading', { name: /candidate demo dashboard/i })
      ).toBeInTheDocument();

      // Navigate from /demo -> /#features
      fireEvent.click(screen.getByRole('link', { name: /^features$/i }));
      await waitFor(() => {
        const featuresSection = document.getElementById('features');
        expect(featuresSection).toBeInTheDocument();
        expect(scrollMock).toHaveBeenCalledTimes(1);
      });

      // Scroll from landing page to #how-it-works
      fireEvent.click(screen.getByRole('link', { name: /^how it works$/i }));
      await waitFor(() => {
        const howItWorksSection = document.getElementById('how-it-works');
        expect(howItWorksSection).toBeInTheDocument();
        expect(scrollMock.mock.calls.length).toBeGreaterThanOrEqual(2);
      });
    });
  });

  describe('Header Component Notifications Workflow', () => {
    it('renders empty notifications state when user has zero analyses', async () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue({
        currentUser: { uid: 'u-empty', displayName: 'New User' },
        userProfile: { displayName: 'New User' },
        getUserInitials: () => 'NU',
        signOut: vi.fn(),
      } as any);

      vi.mocked(analysisServiceModule.getUserAnalyses).mockResolvedValue([]);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <ToastProvider>
            <Header />
          </ToastProvider>
        </MemoryRouter>
      );

      const notifButton = screen.getByLabelText(/notifications/i);
      fireEvent.click(notifButton);

      expect(await screen.findByText(/no new notifications/i)).toBeInTheDocument();
      expect(screen.getByText(/0 new/i)).toBeInTheDocument();
    });

    it('renders real latest analysis notification when user has completed scans', async () => {
      vi.mocked(AuthContextModule.useAuth).mockReturnValue({
        currentUser: { uid: 'u-active', displayName: 'Jane Dev' },
        userProfile: { displayName: 'Jane Dev' },
        getUserInitials: () => 'JD',
        signOut: vi.fn(),
      } as any);

      vi.mocked(analysisServiceModule.getUserAnalyses).mockResolvedValue([
        {
          id: 'analysis-12345',
          userId: 'u-active',
          resumeFileName: 'Jane_Dev_Resume.pdf',
          targetRole: 'Senior Frontend Engineer',
          overallScore: 92,
          atsScore: 94,
          status: 'completed',
          createdAt: new Date().toISOString(),
        } as any,
      ]);

      render(
        <MemoryRouter initialEntries={['/dashboard']}>
          <ToastProvider>
            <Header />
          </ToastProvider>
        </MemoryRouter>
      );

      const notifButton = screen.getByLabelText(/notifications/i);
      fireEvent.click(notifButton);

      expect(await screen.findByText(/latest resume analysis completed/i)).toBeInTheDocument();
      expect(screen.getByText(/Jane_Dev_Resume\.pdf/i)).toBeInTheDocument();
      expect(screen.getByText(/92\/100/i)).toBeInTheDocument();
      expect(screen.getByText(/Senior Frontend Engineer/i)).toBeInTheDocument();
    });
  });

  describe('PlaceholderPage Component (Resume Builder restriction)', () => {
    it('renders placeholder for /builder without executing builder as new feature', () => {
      render(
        <MemoryRouter initialEntries={['/builder']}>
          <PlaceholderPage />
        </MemoryRouter>
      );

      expect(screen.getByRole('heading', { level: 1, name: /resume builder/i })).toBeInTheDocument();
      expect(screen.getByText(/coming in v2\.0/i)).toBeInTheDocument();
      expect(screen.getByText(/scan existing resume instead/i)).toBeInTheDocument();
    });
  });

  describe('NotFoundPage Component', () => {
    it('renders 404 message and link back to dashboard', () => {
      render(
        <MemoryRouter initialEntries={['/some-unknown-path']}>
          <NotFoundPage />
        </MemoryRouter>
      );

      expect(screen.getByText(/page not found/i)).toBeInTheDocument();
      expect(screen.getByText(/return to dashboard/i)).toBeInTheDocument();
    });
  });

  describe('RouteErrorBoundary Lazy-Load Failure Handling', () => {
    it('renders recovery fallback UI when a lazy route fails to load', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const FailingComponent = () => {
        throw new Error('ChunkLoadError: Loading chunk failed');
      };

      render(
        <RouteErrorBoundary>
          <FailingComponent />
        </RouteErrorBoundary>
      );

      expect(screen.getByText(/unable to load page/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /reload page/i })).toBeInTheDocument();
      consoleErrorSpy.mockRestore();
    });
  });
});
