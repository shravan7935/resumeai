import React from 'react';
import { Routes, Route } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import { AppLayout } from '../layouts/AppLayout';
import { ProtectedRoute } from '../components/common/ProtectedRoute';
import { LandingPage } from '../pages/LandingPage';
import { AuthPage } from '../pages/AuthPage';
import { DashboardPage } from '../pages/DashboardPage';
import { AnalyzePage } from '../pages/AnalyzePage';
import { AnalyzingPage } from '../pages/AnalyzingPage';
import { ResultsPage } from '../pages/ResultsPage';
import { JobMatchPage } from '../pages/JobMatchPage';
import { HistoryPage } from '../pages/HistoryPage';
import { SettingsPage } from '../pages/SettingsPage';
import { RecommendationsPage } from '../pages/RecommendationsPage';
import { ComparisonPage } from '../pages/ComparisonPage';
import { HelpPage } from '../pages/HelpPage';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { NotFoundPage } from '../pages/NotFoundPage';

export const AppRoutes: React.FC = () => {
  return (
    <Routes>
      {/* Authentication Pages */}
      <Route path="/login" element={<AuthPage initialMode="signin" />} />
      <Route path="/signup" element={<AuthPage initialMode="signup" />} />
      <Route path="/auth" element={<AuthPage />} />

      {/* Public Routes with Top Navbar and Footer */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<LandingPage />} />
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
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/builder" element={<PlaceholderPage />} />
        <Route path="/recommendations" element={<RecommendationsPage />} />
        <Route path="/help" element={<HelpPage />} />
      </Route>

      {/* Fallback 404 Route */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
};

export default AppRoutes;
