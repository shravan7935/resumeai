import React, { Suspense, lazy } from 'react';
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

// Lazy-loaded public demo & knowledge routes
const DemoDashboardPage = lazy(() => import('../pages/DemoDashboardPage'));
const DemoAnalysisPage = lazy(() => import('../pages/DemoAnalysisPage'));
const DemoJobMatchPage = lazy(() => import('../pages/DemoJobMatchPage'));
const HelpPage = lazy(() => import('../pages/HelpPage'));

// Lazy-loaded authenticated application routes
const DashboardPage = lazy(() => import('../pages/DashboardPage'));
const AnalyzePage = lazy(() => import('../pages/AnalyzePage'));
const AnalyzingPage = lazy(() => import('../pages/AnalyzingPage'));
const ResultsPage = lazy(() => import('../pages/ResultsPage'));
const JobMatchPage = lazy(() => import('../pages/JobMatchPage'));
const HistoryPage = lazy(() => import('../pages/HistoryPage'));
const SettingsPage = lazy(() => import('../pages/SettingsPage'));
const RecommendationsPage = lazy(() => import('../pages/RecommendationsPage'));
const ComparisonPage = lazy(() => import('../pages/ComparisonPage'));
const SkillGapPage = lazy(() => import('../pages/SkillGapPage'));
const JobTrackerPage = lazy(() => import('../pages/JobTrackerPage'));
const PlaceholderPage = lazy(() => import('../pages/PlaceholderPage'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage'));

const HelpRouteLayout: React.FC = () => {
  const { isAuthenticated } = useAuth();
  return isAuthenticated ? <AppLayout /> : <PublicLayout />;
};

const HelpPageWrapper: React.FC = () => {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) {
    return <HelpPage />;
  }
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      <HelpPage />
    </div>
  );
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

          {/* Public Routes with Top Navbar and Footer */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<LandingPage />} />
            <Route path="/demo" element={<DemoDashboardPage />} />
            <Route path="/demo/dashboard" element={<DemoDashboardPage />} />
            <Route path="/demo/analysis" element={<DemoAnalysisPage />} />
            <Route path="/demo/job-match" element={<DemoJobMatchPage />} />
          </Route>

          {/* Publicly Readable Knowledge Hub (uses AppLayout when signed in, PublicLayout otherwise) */}
          <Route element={<HelpRouteLayout />}>
            <Route path="/help" element={<HelpPageWrapper />} />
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
            <Route path="/builder" element={<PlaceholderPage />} />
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
