import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Sparkles,
  CheckCircle2,
  Clock,
  Zap,
  AlertTriangle,
  ArrowRight,
  FileText,
  RefreshCw,
  TrendingUp,
} from 'lucide-react';
import { Analysis, RecommendationAction, RecommendationStatus } from '../types';
import {
  getLatestCompletedAnalysis,
  getRecommendationActions,
  updateRecommendationStatus,
  extractBulletsFromResume,
} from '../services/recommendationService';
import { getUserAnalyses } from '../services/analysisService';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { useToast } from '../components/ui/Toast';
import { PrioritizedChecklist } from '../components/recommendations/PrioritizedChecklist';
import { BulletRewriter } from '../components/recommendations/BulletRewriter';
import { ActionVerbSuggester } from '../components/recommendations/ActionVerbSuggester';

export const RecommendationsPage: React.FC = () => {
  const { toast } = useToast();
  const [loading, setLoading] = useState<boolean>(true);
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [selectedAnalysis, setSelectedAnalysis] = useState<Analysis | null>(null);
  const [actions, setActions] = useState<RecommendationAction[]>([]);
  const [isUpdatingActionId, setIsUpdatingActionId] = useState<string | null>(null);
  const [extractedBullets, setExtractedBullets] = useState<string[]>([]);

  // Load user's analyses and initial recommendations
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const allAnalyses = await getUserAnalyses(20);
      const completed = allAnalyses.filter((a) => a.status === 'completed');
      setAnalyses(completed);

      if (completed.length > 0) {
        const latest = completed[0];
        setSelectedAnalysis(latest);

        const initialActions = await getRecommendationActions(latest);
        setActions(initialActions);

        const bullets = extractBulletsFromResume(latest.extractedText);
        setExtractedBullets(bullets);
      } else {
        setSelectedAnalysis(null);
        setActions([]);
        setExtractedBullets([]);
      }
    } catch (err) {
      console.error('Failed to load recommendations:', err);
      toast.error('Unable to load recommendations', 'Please check your connection and refresh.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Handle switching selected analysis
  const handleSelectAnalysis = async (analysisId: string) => {
    const found = analyses.find((a) => a.id === analysisId);
    if (!found) return;

    setSelectedAnalysis(found);
    setLoading(true);
    try {
      const foundActions = await getRecommendationActions(found);
      setActions(foundActions);

      const bullets = extractBulletsFromResume(found.extractedText);
      setExtractedBullets(bullets);
    } catch (err) {
      console.error('Error switching analysis:', err);
      toast.error('Failed to switch analysis', 'Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Toggle action completion status with optimistic update and rollback
  const handleToggleStatus = async (
    actionId: string,
    currentStatus: RecommendationStatus
  ) => {
    const newStatus: RecommendationStatus =
      currentStatus === 'completed' ? 'not_started' : 'completed';

    // Optimistic update
    setActions((prev) =>
      prev.map((a) => (a.id === actionId ? { ...a, status: newStatus } : a))
    );
    setIsUpdatingActionId(actionId);

    try {
      await updateRecommendationStatus(actionId, newStatus);
      if (newStatus === 'completed') {
        toast.success('Fix completed!', 'Item checked off your action checklist.');
      }
    } catch (err) {
      console.error('Status toggle failed:', err);
      // Rollback on failure
      setActions((prev) =>
        prev.map((a) => (a.id === actionId ? { ...a, status: currentStatus } : a))
      );
      toast.error('Update failed', 'Could not save progress. Please try again.');
    } finally {
      setIsUpdatingActionId(null);
    }
  };

  // Statistics calculation
  const totalActions = actions.length;
  const completedActions = actions.filter((a) => a.status === 'completed').length;
  const highPriorityActions = actions.filter((a) => a.priority === 'High').length;
  const quickWins = actions.filter((a) => a.effort === 'Quick Win').length;
  const completionPercent =
    totalActions > 0 ? Math.round((completedActions / totalActions) * 100) : 0;

  return (
    <div id="recommendations-page" className="space-y-8 pb-12">
      {/* Page Header */}
      <PageHeader
        title="AI Recommendations & Action Center"
        description="Prioritized fix checklist, Google XYZ bullet rewriting, and role-tailored action verbs to maximize your interview callback rate."
        badge={
          selectedAnalysis ? (
            <Badge variant="primary" size="md">
              {selectedAnalysis.targetRole || 'General Resume'}
            </Badge>
          ) : undefined
        }
        actions={
          selectedAnalysis && analyses.length > 1 ? (
            <div className="flex items-center gap-2">
              <label htmlFor="select-resume-analysis" className="text-xs text-slate-500 font-medium">
                Analysis:
              </label>
              <select
                id="select-resume-analysis"
                value={selectedAnalysis.id}
                onChange={(e) => handleSelectAnalysis(e.target.value)}
                className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {analyses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.resumeFileName || 'Resume'} ({a.targetRole || 'General'})
                  </option>
                ))}
              </select>
            </div>
          ) : undefined
        }
      />

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 bg-slate-100 rounded-2xl border border-slate-200/60" />
            ))}
          </div>
          <div className="h-96 bg-slate-100 rounded-2xl border border-slate-200/60" />
          <div className="h-64 bg-slate-100 rounded-2xl border border-slate-200/60" />
        </div>
      )}

      {/* Empty State: No Completed Analysis */}
      {!loading && !selectedAnalysis && (
        <Card id="empty-recommendations-card" className="border-dashed border-2 border-slate-200 p-8 sm:p-12 text-center">
          <CardContent className="max-w-md mx-auto space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto shadow-2xs">
              <Sparkles className="w-7 h-7" />
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-900">
                No Resume Analysis Found
              </h3>
              <p className="text-sm text-slate-500 leading-relaxed">
                Run an AI scan on your resume to unlock your personalized Action Center with prioritized fixes and bullet point optimization.
              </p>
            </div>

            <div className="pt-2">
              <Link to="/analyze">
                <Button
                  id="btn-analyze-resume-empty-cta"
                  variant="primary"
                  size="md"
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Analyze My Resume
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Content when Analysis Exists */}
      {!loading && selectedAnalysis && (
        <>
          {/* Metrics Overview Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Progress Card */}
            <Card id="metric-card-progress" className="p-4 sm:p-5 border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Action Progress
                </span>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                  {completedActions}
                  <span className="text-sm font-semibold text-slate-400">/{totalActions}</span>
                </span>
                <span className="text-xs font-semibold text-emerald-600">
                  {completionPercent}% completed
                </span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-1.5 mt-3 overflow-hidden">
                <div
                  className="bg-emerald-500 h-1.5 rounded-full transition-all duration-300"
                  style={{ width: `${completionPercent}%` }}
                />
              </div>
            </Card>

            {/* High Priority Card */}
            <Card id="metric-card-high-priority" className="p-4 sm:p-5 border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  High Priority
                </span>
                <AlertTriangle className="w-4 h-4 text-rose-500" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {highPriorityActions}
              </div>
              <p className="text-xs text-slate-500 mt-2">
                Critical fixes that directly impact recruiter screening.
              </p>
            </Card>

            {/* Quick Wins Card */}
            <Card id="metric-card-quick-wins" className="p-4 sm:p-5 border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Quick Wins
                </span>
                <Zap className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {quickWins}
              </div>
              <p className="text-xs text-slate-500 mt-2">
                High-impact edits you can complete in under 5 minutes.
              </p>
            </Card>

            {/* Overall Resume Score Context Card */}
            <Card id="metric-card-score-context" className="p-4 sm:p-5 border-slate-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Current Score
                </span>
                <TrendingUp className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                  {selectedAnalysis.overallScore || 0}
                  <span className="text-sm font-semibold text-slate-400">/100</span>
                </span>
                <Badge variant={selectedAnalysis.overallScore >= 75 ? 'success' : 'warning'} size="sm">
                  {selectedAnalysis.overallScore >= 75 ? 'Strong' : 'Needs Work'}
                </Badge>
              </div>
              <div className="mt-2 text-xs text-slate-500 flex items-center justify-between">
                <span>ATS: {selectedAnalysis.atsScore || 0}%</span>
                <Link
                  to={`/results/${selectedAnalysis.id}`}
                  className="font-semibold text-indigo-600 hover:text-indigo-700 underline"
                >
                  View full report
                </Link>
              </div>
            </Card>
          </div>

          {/* SECTION 1: Prioritized Fix Checklist */}
          <section id="section-prioritized-checklist" aria-labelledby="checklist-heading">
            <PrioritizedChecklist
              actions={actions}
              onToggleStatus={handleToggleStatus}
              isUpdatingId={isUpdatingActionId}
            />
          </section>

          {/* SECTION 2: Interactive Bullet Point Rewriter */}
          <section id="section-bullet-rewriter" aria-labelledby="rewriter-heading">
            <BulletRewriter
              defaultRole={selectedAnalysis.targetRole || 'Software Engineer'}
              defaultExperienceLevel={selectedAnalysis.experienceLevel || 'Mid-level'}
              extractedBullets={extractedBullets}
              jobDescription={selectedAnalysis.jobDescription}
            />
          </section>

          {/* SECTION 3: Action Verb Suggester */}
          <section id="section-action-verbs" aria-labelledby="action-verbs-heading">
            <ActionVerbSuggester targetRole={selectedAnalysis.targetRole} />
          </section>
        </>
      )}
    </div>
  );
};

export default RecommendationsPage;
