import React, { Suspense, lazy, ComponentType } from 'react';
import { Routes, Route } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import { AppLayout } from '../layouts/AppLayout';
import { ProtectedRoute } from '../components/common/ProtectedRoute';
import {
  RouteErrorBoundary,
  RouteLoadingFallback,
} from '../components/common/RouteErrorBoundary';
import { useAuth } from '../context/AuthContext';
import { LandingPage } from '../pages/LandingPage';
import { AuthPage } from '../pages/AuthPage';

const CHUNK_RELOAD_STORAGE_KEY = 'resumeai_chunk_reload_at';

function lazyWithRetry<T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    const delays = [250, 750];
    let lastError: unknown;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const mod = await importer();
        if (typeof window !== 'undefined') {
          try {
            window.sessionStorage.removeItem(CHUNK_RELOAD_STORAGE_KEY);
          } catch {
            // Ignore sessionStorage errors
          }
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        }
      }
    }

    // If a stale chunk or dev-server restart persisted across retries, trigger a single guarded reload
    if (typeof window !== 'undefined') {
      try {
        const lastReloadRaw = window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY);
        const lastReloadAt = lastReloadRaw ? Number(lastReloadRaw) : 0;
        if (!lastReloadAt || Date.now() - lastReloadAt > 15_000) {
          window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(Date.now()));
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // Ignore sessionStorage errors and let RouteErrorBoundary render fallback
      }
    }

    throw lastError;
  });
}

// Lazy-loaded public demo & knowledge routes
const DemoDashboardPage = lazyWithRetry(() => import('../pages/DemoDashboardPage'));
const DemoAnalysisPage = lazyWithRetry(() => import('../pages/DemoAnalysisPage'));
const DemoJobMatchPage = lazyWithRetry(() => import('../pages/DemoJobMatchPage'));
const HelpPage = lazyWithRetry(() => import('../pages/HelpPage'));
const ResumeGuidesPage = lazyWithRetry(() => import('../pages/ResumeGuidesPage'));
const AtsCheckPage = lazyWithRetry(() => import('../pages/AtsCheckPage'));
const AuthActionPage = lazyWithRetry(() => import('../pages/AuthActionPage'));
const ForgotPasswordPage = lazyWithRetry(() => import('../pages/ForgotPasswordPage'));

// Lazy-loaded authenticated application routes
const DashboardPage = lazyWithRetry(() => import('../pages/DashboardPage'));
const AnalyzePage = lazyWithRetry(() => import('../pages/AnalyzePage'));
const AnalyzingPage = lazyWithRetry(() => import('../pages/AnalyzingPage'));
const ResultsPage = lazyWithRetry(() => import('../pages/ResultsPage'));
const JobMatchPage = lazyWithRetry(() => import('../pages/JobMatchPage'));
const HistoryPage = lazyWithRetry(() => import('../pages/HistoryPage'));
const SettingsPage = lazyWithRetry(() => import('../pages/SettingsPage'));
const RecommendationsPage = lazyWithRetry(() => import('../pages/RecommendationsPage'));
const ComparisonPage = lazyWithRetry(() => import('../pages/ComparisonPage'));
const SkillGapPage = lazyWithRetry(() => import('../pages/SkillGapPage'));
const JobTrackerPage = lazyWithRetry(() => import('../pages/JobTrackerPage'));
const NotFoundPage = lazyWithRetry(() => import('../pages/NotFoundPage'));

const HelpRouteLayout: React.FC = () => {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <AppLayout /> : <PublicLayout />;
};

const PublicOrAppContainer: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) {
    return <>{children}</>;
  }
  return <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">{children}</div>;
};

export const AppRoutes: React.FC = () => {
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          {/* Authentication Pages */}
          <Route path="/login" element={<AuthPage initialMode="signin" />} />
          <Route path="/signup" element={<AuthPage initialMode="signup" />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/auth/action" element={<AuthActionPage />} />

          {/* Public Routes with Top Navbar and Footer */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<LandingPage />} />
            <Route path="/demo" element={<DemoDashboardPage />} />
            <Route path="/demo/dashboard" element={<DemoDashboardPage />} />
            <Route path="/demo/analysis" element={<DemoAnalysisPage />} />
            <Route path="/demo/job-match" element={<DemoJobMatchPage />} />
          </Route>

          {/* Publicly Readable Guides, ATS Text Preview & Help (uses AppLayout when signed in, PublicLayout otherwise) */}
          <Route element={<HelpRouteLayout />}>
            <Route
              path="/help"
              element={
                <PublicOrAppContainer>
                  <HelpPage />
                </PublicOrAppContainer>
              }
            />
            <Route
              path="/guides"
              element={
                <PublicOrAppContainer>
                  <ResumeGuidesPage />
                </PublicOrAppContainer>
              }
            />
            <Route
              path="/ats-check"
              element={
                <PublicOrAppContainer>
                  <AtsCheckPage />
                </PublicOrAppContainer>
              }
            />
          </Route>

          {/* Authenticated Application Routes with AppLayout (Sidebar + Header) */}
          <Route
            element={
              <ProtectedRoute>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/analyze" element={<AnalyzePage />} />
            <Route path="/analyzing" element={<AnalyzingPage />} />
            <Route path="/results/:id" element={<ResultsPage />} />
            <Route path="/job-match" element={<JobMatchPage />} />
            <Route path="/job-match/:id" element={<JobMatchPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/compare" element={<ComparisonPage />} />
            <Route path="/compare/:beforeId/:afterId" element={<ComparisonPage />} />
            <Route path="/skill-gap" element={<SkillGapPage />} />
            <Route path="/skill-gap/:id" element={<SkillGapPage />} />
            <Route path="/applications" element={<JobTrackerPage />} />
            <Route path="/tracker" element={<JobTrackerPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/recommendations" element={<RecommendationsPage />} />
          </Route>

          {/* Fallback 404 Route */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
};

export default AppRoutes;
