import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  useNavigate,
  useSearchParams,
  useParams,
  Link,
} from 'react-router-dom';
import {
  ArrowLeft,
  ArrowLeftRight,
  TrendingUp,
  TrendingDown,
  Minus,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Calendar,
  Award,
  Sparkles,
  ExternalLink,
  Printer,
  ChevronRight,
  AlertCircle,
  Clock,
  ShieldCheck,
  Zap,
  Target,
  FileCheck,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/ProgressBar';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { formatDate } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';
import {
  getUserAnalyses,
} from '../services/analysisService';
import {
  loadAndCompareAnalyses,
  calculateComparison,
  ComparisonResult,
  ScoreDelta,
  SubscoreDelta,
} from '../services/analysisComparisonService';
import { Analysis } from '../types';

export const ComparisonPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeParams = useParams<{ beforeId?: string; afterId?: string }>();
  const { toast } = useToast();
  const { currentUser } = useAuth();

  // Read initial IDs from either route parameters or query parameters
  const paramBeforeId = routeParams.beforeId || searchParams.get('before') || '';
  const paramAfterId = routeParams.afterId || searchParams.get('after') || '';

  const [selectedBeforeId, setSelectedBeforeId] = useState<string>(paramBeforeId);
  const [selectedAfterId, setSelectedAfterId] = useState<string>(paramAfterId);
  const [isSwapped, setIsSwapped] = useState<boolean>(false);

  const [completedAnalyses, setCompletedAnalyses] = useState<Analysis[]>([]);
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isComparing, setIsComparing] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<
    'all' | 'scores' | 'skills' | 'keywords' | 'strengths'
  >('all');

  // Load user's completed analyses list for selectors and verification
  useEffect(() => {
    let isMounted = true;
    async function loadAnalysesList() {
      if (!currentUser) return;
      try {
        const list = await getUserAnalyses(50);
        if (isMounted) {
          const completed = list.filter((a) => a.status === 'completed');
          setCompletedAnalyses(completed);

          // If no IDs were specified in URL, auto-select top 2 if available
          if (!paramBeforeId && !paramAfterId && completed.length >= 2) {
            // completed[0] is newest, completed[1] is older
            setSelectedBeforeId(completed[1].id);
            setSelectedAfterId(completed[0].id);
          } else if (paramBeforeId && !paramAfterId && completed.length >= 2) {
            const other = completed.find((a) => a.id !== paramBeforeId);
            if (other) setSelectedAfterId(other.id);
          }
        }
      } catch (err) {
        console.error('Failed to load user analyses for comparison:', err);
      }
    }

    loadAnalysesList();
    return () => {
      isMounted = false;
    };
  }, [currentUser, paramBeforeId, paramAfterId]);

  // Execute comparison calculation whenever selected IDs or swap state change
  const runComparison = useCallback(async () => {
    if (!selectedBeforeId || !selectedAfterId) {
      setIsLoading(false);
      setComparison(null);
      return;
    }

    if (selectedBeforeId === selectedAfterId) {
      setErrorMessage('Please select two distinct resume analyses to compare.');
      setComparison(null);
      setIsLoading(false);
      return;
    }

    setIsComparing(true);
    setErrorMessage(null);

    try {
      const result = await loadAndCompareAnalyses(
        selectedBeforeId,
        selectedAfterId,
        isSwapped // If user manually swapped, preserve the chosen orientation
      );
      setComparison(result);

      // Keep query parameters synced
      setSearchParams(
        { before: result.before.id, after: result.after.id },
        { replace: true }
      );
    } catch (err) {
      console.error('Comparison error:', err);
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to compare the selected resume versions. Please try again.';
      setErrorMessage(msg);
      setComparison(null);
    } finally {
      setIsLoading(false);
      setIsComparing(false);
    }
  }, [selectedBeforeId, selectedAfterId, isSwapped, setSearchParams]);

  useEffect(() => {
    if (selectedBeforeId && selectedAfterId) {
      runComparison();
    } else {
      setIsLoading(false);
    }
  }, [selectedBeforeId, selectedAfterId, isSwapped, runComparison]);

  // Swap handler
  const handleSwap = () => {
    if (!comparison) return;
    setIsSwapped((prev) => !prev);
    setSelectedBeforeId(comparison.after.id);
    setSelectedAfterId(comparison.before.id);
  };

  // Helper for rendering delta badges
  const renderDeltaBadge = (delta: ScoreDelta, unit: string = 'pts') => {
    if (delta.direction === 'improved') {
      return (
        <Badge variant="success" size="sm" className="font-bold">
          <TrendingUp className="w-3 h-3 mr-0.5" />
          +{delta.delta} {unit}
        </Badge>
      );
    }
    if (delta.direction === 'declined') {
      return (
        <Badge variant="danger" size="sm" className="font-bold">
          <TrendingDown className="w-3 h-3 mr-0.5" />
          {delta.delta} {unit}
        </Badge>
      );
    }
    return (
      <Badge variant="default" size="sm" className="text-slate-600 font-medium">
        <Minus className="w-3 h-3 mr-0.5 text-slate-400" />
        No change
      </Badge>
    );
  };

  // Helper for subscore delta pill
  const renderSubscorePill = (sub: SubscoreDelta) => {
    if (sub.direction === 'improved') {
      return (
        <span className="inline-flex items-center text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-100">
          +{sub.delta} pts
        </span>
      );
    }
    if (sub.direction === 'declined') {
      return (
        <span className="inline-flex items-center text-xs font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-md border border-rose-100">
          {sub.delta} pts
        </span>
      );
    }
    return (
      <span className="inline-flex items-center text-xs font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
        0
      </span>
    );
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Breadcrumb & PageHeader */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/history')}
            leftIcon={<ArrowLeft className="w-4 h-4" />}
            className="text-slate-600 hover:text-slate-900"
          >
            Back to History
          </Button>
        </div>

        <PageHeader
          title="Resume Version Comparison"
          description="Side-by-side diagnostic diff tracking score growth, ATS improvements, keyword alignment, and resolved skill gaps."
          actions={
            <div className="flex items-center gap-2">
              {comparison && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleSwap}
                    leftIcon={<ArrowLeftRight className="w-4 h-4" />}
                    title="Swap baseline and revision orientation"
                  >
                    Swap Before / After
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => window.print()}
                    leftIcon={<Printer className="w-4 h-4" />}
                    className="hidden sm:inline-flex"
                  >
                    Print Diff
                  </Button>
                </>
              )}
              <Button
                variant="primary"
                size="sm"
                onClick={() => navigate('/analyze')}
                leftIcon={<Sparkles className="w-4 h-4" />}
              >
                New Scan
              </Button>
            </div>
          }
        />
      </div>

      {/* Version Selector Bar */}
      <Card className="p-4 sm:p-5 bg-gradient-to-r from-slate-50 via-white to-indigo-50/20 border-slate-200/90">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Baseline (Before) Selector */}
          <div className="lg:col-span-5 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-slate-400" />
                Baseline (Before)
              </label>
              {comparison && (
                <span className="text-[11px] text-slate-500">
                  {formatDate(comparison.before.createdAt)}
                </span>
              )}
            </div>
            <select
              value={selectedBeforeId}
              onChange={(e) => setSelectedBeforeId(e.target.value)}
              className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-slate-800 font-medium truncate"
              aria-label="Select baseline resume"
            >
              <option value="">Select a baseline resume...</option>
              {completedAnalyses.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.resumeFileName} ({item.overallScore} pts —{' '}
                  {item.targetRole})
                </option>
              ))}
            </select>
          </div>

          {/* Center Swap / Divider */}
          <div className="lg:col-span-2 flex items-center justify-center">
            <button
              type="button"
              onClick={handleSwap}
              disabled={!comparison || isComparing}
              className="p-2.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-indigo-600 hover:border-indigo-200 hover:bg-indigo-50/50 transition-all shadow-xs disabled:opacity-40"
              title="Swap Before and After versions"
              aria-label="Swap versions"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>
          </div>

          {/* Revision (After) Selector */}
          <div className="lg:col-span-5 space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-indigo-600 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-indigo-600" />
                Revision (After)
              </label>
              {comparison && (
                <span className="text-[11px] text-indigo-600 font-medium">
                  {formatDate(comparison.after.createdAt)}
                </span>
              )}
            </div>
            <select
              value={selectedAfterId}
              onChange={(e) => setSelectedAfterId(e.target.value)}
              className="w-full h-10 px-3 py-2 text-sm bg-white border border-indigo-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-slate-800 font-medium truncate"
              aria-label="Select revised resume"
            >
              <option value="">Select a revised resume...</option>
              {completedAnalyses.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.resumeFileName} ({item.overallScore} pts —{' '}
                  {item.targetRole})
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {/* Main Content Rendering */}
      {isLoading || isComparing ? (
        <Card className="p-16 text-center">
          <LoadingIndicator
            size="lg"
            text="Calculating side-by-side resume comparison diff..."
          />
        </Card>
      ) : errorMessage ? (
        <Card className="p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base font-bold text-slate-800">
              Unable to Compare Resumes
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              {errorMessage}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/history')}
            >
              Return to History
            </Button>
            <Button variant="primary" size="sm" onClick={runComparison}>
              Try Again
            </Button>
          </div>
        </Card>
      ) : !comparison ? (
        /* Empty / Insufficient analyses state */
        <Card className="p-14 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto border border-indigo-100">
            <ArrowLeftRight className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-lg font-bold text-slate-800">
              Select Two Resumes to Compare
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Choose an original baseline scan and a revised scan above to inspect
              score changes, resolved skill gaps, and ATS keyword progress.
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/history')}
            >
              Choose from History
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate('/analyze')}
              leftIcon={<Sparkles className="w-4 h-4" />}
            >
              Scan New Resume
            </Button>
          </div>
        </Card>
      ) : (
        /* Full Comparison Report */
        <div className="space-y-6">
          {/* Executive Progress Verdict Banner */}
          <Card className="p-5 sm:p-6 bg-white border-slate-200/90 shadow-sm relative overflow-hidden">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <div className="flex items-center gap-2">
                  <Badge variant="primary" size="sm">
                    Executive Diff Summary
                  </Badge>
                  {comparison.timeBetweenDays > 0 && (
                    <span className="text-xs text-slate-500 flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                      {comparison.timeBetweenDays} day
                      {comparison.timeBetweenDays > 1 ? 's' : ''} between revisions
                    </span>
                  )}
                </div>
                <h3 className="text-lg sm:text-xl font-black text-slate-900 leading-tight">
                  {comparison.summaryVerdict}
                </h3>
                <ul className="space-y-1.5 pt-1">
                  {comparison.keyHighlights.map((highlight, idx) => (
                    <li
                      key={idx}
                      className="text-xs sm:text-sm text-slate-600 flex items-start gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Side-by-side Hero Metric Highlights */}
              <div className="grid grid-cols-2 sm:grid-cols-2 gap-3 lg:w-80 shrink-0">
                {/* Overall Score Box */}
                <div className="bg-slate-50/80 rounded-xl p-3.5 border border-slate-200/70 text-center space-y-1">
                  <p className="text-[11px] font-bold uppercase text-slate-500">
                    Overall Score
                  </p>
                  <div className="flex items-baseline justify-center gap-1.5">
                    <span className="text-xl font-extrabold text-slate-400">
                      {comparison.overallScoreDelta.before}
                    </span>
                    <span className="text-xs text-slate-400">→</span>
                    <span className="text-2xl font-black text-indigo-600">
                      {comparison.overallScoreDelta.after}
                    </span>
                  </div>
                  <div>{renderDeltaBadge(comparison.overallScoreDelta, 'pts')}</div>
                </div>

                {/* ATS Score Box */}
                <div className="bg-slate-50/80 rounded-xl p-3.5 border border-slate-200/70 text-center space-y-1">
                  <p className="text-[11px] font-bold uppercase text-slate-500">
                    ATS Match
                  </p>
                  <div className="flex items-baseline justify-center gap-1.5">
                    <span className="text-xl font-extrabold text-slate-400">
                      {comparison.atsScoreDelta.before}%
                    </span>
                    <span className="text-xs text-slate-400">→</span>
                    <span className="text-2xl font-black text-emerald-600">
                      {comparison.atsScoreDelta.after}%
                    </span>
                  </div>
                  <div>{renderDeltaBadge(comparison.atsScoreDelta, '%')}</div>
                </div>
              </div>
            </div>
          </Card>

          {/* Side-by-side Resume Snapshot Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Before Card */}
            <Card className="p-5 border-slate-200 space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center font-bold shrink-0 border border-slate-200">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <Badge variant="default" size="sm" className="mb-1">
                      Baseline Version
                    </Badge>
                    <h4 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                      {comparison.before.resumeFileName}
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Target: <strong>{comparison.before.targetRole}</strong> •{' '}
                      {formatDate(comparison.before.createdAt)}
                    </p>
                  </div>
                </div>
                <Link
                  to={`/results/${comparison.before.id}`}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 shrink-0 p-1"
                  title="View original diagnostic report"
                >
                  Report <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                  <p className="text-[10px] uppercase font-bold text-slate-400">
                    Overall
                  </p>
                  <p className="text-lg font-black text-slate-700">
                    {comparison.before.overallScore}
                  </p>
                </div>
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                  <p className="text-[10px] uppercase font-bold text-slate-400">
                    ATS Match
                  </p>
                  <p className="text-lg font-black text-slate-700">
                    {comparison.before.atsScore}%
                  </p>
                </div>
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-100">
                  <p className="text-[10px] uppercase font-bold text-slate-400">
                    Readiness
                  </p>
                  <p className="text-xs font-bold text-slate-700 truncate mt-1">
                    {comparison.before.jobReadiness?.level || 'N/A'}
                  </p>
                </div>
              </div>
            </Card>

            {/* After Card */}
            <Card className="p-5 border-indigo-200 shadow-sm space-y-4 bg-indigo-50/10">
              <div className="flex items-start justify-between gap-3 border-b border-indigo-100 pb-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0 border border-indigo-100">
                    <FileCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <Badge variant="primary" size="sm" className="mb-1">
                      Revised Version
                    </Badge>
                    <h4 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                      {comparison.after.resumeFileName}
                    </h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Target: <strong>{comparison.after.targetRole}</strong> •{' '}
                      {formatDate(comparison.after.createdAt)}
                    </p>
                  </div>
                </div>
                <Link
                  to={`/results/${comparison.after.id}`}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 shrink-0 p-1"
                  title="View revised diagnostic report"
                >
                  Report <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 bg-white rounded-xl border border-indigo-100 shadow-xs">
                  <p className="text-[10px] uppercase font-bold text-indigo-400">
                    Overall
                  </p>
                  <p className="text-lg font-black text-indigo-600">
                    {comparison.after.overallScore}
                  </p>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-indigo-100 shadow-xs">
                  <p className="text-[10px] uppercase font-bold text-emerald-400">
                    ATS Match
                  </p>
                  <p className="text-lg font-black text-emerald-600">
                    {comparison.after.atsScore}%
                  </p>
                </div>
                <div className="p-2.5 bg-white rounded-xl border border-indigo-100 shadow-xs">
                  <p className="text-[10px] uppercase font-bold text-indigo-400">
                    Readiness
                  </p>
                  <p className="text-xs font-bold text-emerald-600 truncate mt-1">
                    {comparison.after.jobReadiness?.level || 'N/A'}
                  </p>
                </div>
              </div>
            </Card>
          </div>

          {/* Section Category Tabs */}
          <div className="flex border-b border-slate-200 overflow-x-auto scrollbar-none whitespace-nowrap gap-2 pb-0.5">
            {[
              { id: 'all', label: 'All Insights' },
              { id: 'scores', label: 'Subscores Breakdown' },
              { id: 'skills', label: 'Skills Evolution' },
              { id: 'keywords', label: 'Keywords Diff' },
              { id: 'strengths', label: 'Strengths & Weaknesses' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`py-2.5 px-4 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors shrink-0 ${
                  activeTab === tab.id
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Detailed Subscores Breakdown */}
          {(activeTab === 'all' || activeTab === 'scores') && (
            <Card className="p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <CardTitle className="text-base sm:text-lg">
                    Diagnostic Category Subscores
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Direct comparison across the 6 core pillars of resume ATS and recruiter evaluation.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {comparison.subscoreDeltas.map((sub) => (
                  <div
                    key={sub.key}
                    className="p-4 bg-slate-50/70 rounded-xl border border-slate-100 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-800">
                          {sub.label}
                        </span>
                        {renderSubscorePill(sub)}
                      </div>
                      <div className="flex items-center gap-3 text-xs">
                        <span className="text-slate-500">
                          Before:{' '}
                          <strong className="text-slate-700">{sub.before}</strong>
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="text-indigo-600 font-semibold">
                          After:{' '}
                          <strong className="text-indigo-700">{sub.after}</strong>
                        </span>
                      </div>
                    </div>

                    {/* Comparative Dual Progress Bars */}
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-3 text-[11px] text-slate-500">
                        <span className="w-16 shrink-0">Baseline:</span>
                        <div className="flex-1 bg-slate-200 h-2 rounded-full overflow-hidden">
                          <div
                            className="bg-slate-400 h-full rounded-full transition-all duration-500"
                            style={{ width: `${Math.min(100, sub.before)}%` }}
                          />
                        </div>
                        <span className="w-8 text-right font-medium">
                          {sub.before}%
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] text-indigo-600 font-medium">
                        <span className="w-16 shrink-0">Revision:</span>
                        <div className="flex-1 bg-slate-200 h-2 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              sub.delta >= 0 ? 'bg-indigo-600' : 'bg-rose-500'
                            }`}
                            style={{ width: `${Math.min(100, sub.after)}%` }}
                          />
                        </div>
                        <span className="w-8 text-right font-bold">
                          {sub.after}%
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Skills Evolution Diff */}
          {(activeTab === 'all' || activeTab === 'skills') && (
            <Card className="p-5 sm:p-6 space-y-6">
              <div className="border-b border-slate-100 pb-3">
                <CardTitle className="text-base sm:text-lg flex items-center gap-2">
                  <Target className="w-5 h-5 text-indigo-600" />
                  Skills Evolution & Gap Resolution
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Identifies which skill gaps from your baseline scan have been resolved, and which remain to be added.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* 1. Resolved Skills (Green) */}
                <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Resolved Skill Gaps ({comparison.skillsDiff.resolvedSkills.length})
                    </h5>
                    <Badge variant="success" size="sm">
                      Fixed
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">
                    Skills previously flagged as missing in your baseline scan that are now successfully addressed.
                  </p>
                  {comparison.skillsDiff.resolvedSkills.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {comparison.skillsDiff.resolvedSkills.map((skill, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-emerald-200 rounded-lg text-xs font-bold text-emerald-700 shadow-2xs"
                        >
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          {skill}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic pt-1">
                      No previously missing skills were resolved in this revision.
                    </p>
                  )}
                </div>

                {/* 2. Newly Matched Skills (Indigo) */}
                <div className="p-4 bg-indigo-50/40 rounded-xl border border-indigo-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-indigo-800 flex items-center gap-1.5">
                      <Zap className="w-4 h-4 text-indigo-600" />
                      Newly Matched Skills ({comparison.skillsDiff.newlyMatchedSkills.length})
                    </h5>
                    <Badge variant="primary" size="sm">
                      New Matches
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">
                    Additional qualified competencies detected in your revised resume.
                  </p>
                  {comparison.skillsDiff.newlyMatchedSkills.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {comparison.skillsDiff.newlyMatchedSkills.map((skill, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-indigo-200 rounded-lg text-xs font-semibold text-indigo-700 shadow-2xs"
                        >
                          {skill}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic pt-1">
                      No new skills matched beyond baseline.
                    </p>
                  )}
                </div>

                {/* 3. Persistent Missing Skills (Amber) */}
                <div className="p-4 bg-amber-50/40 rounded-xl border border-amber-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      Still Missing ({comparison.skillsDiff.persistentMissingSkills.length})
                    </h5>
                    <Badge variant="warning" size="sm">
                      Action Required
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">
                    Core skills that were missing in the baseline and remain unaddressed.
                  </p>
                  {comparison.skillsDiff.persistentMissingSkills.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {comparison.skillsDiff.persistentMissingSkills.map((item, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-amber-200 rounded-lg text-xs font-medium text-amber-900 shadow-2xs"
                          title={item.reason}
                        >
                          {item.skill}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic pt-1">
                      Great job! No persistent skill gaps detected.
                    </p>
                  )}
                </div>

                {/* 4. Newly Missing Skills (Rose) */}
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-rose-500" />
                      New Gaps in Revision ({comparison.skillsDiff.newlyMissingSkills.length})
                    </h5>
                    <Badge variant="default" size="sm">
                      Audit
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">
                    Skills that were not flagged as missing previously, but are missing in the revision (e.g. if content was trimmed).
                  </p>
                  {comparison.skillsDiff.newlyMissingSkills.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {comparison.skillsDiff.newlyMissingSkills.map((item, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-rose-200 rounded-lg text-xs font-medium text-rose-800 shadow-2xs"
                        >
                          {item.skill}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic pt-1">
                      No new skill gaps were introduced.
                    </p>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* Keywords Diff */}
          {(activeTab === 'all' || activeTab === 'keywords') && (
            <Card className="p-5 sm:p-6 space-y-5">
              <div className="border-b border-slate-100 pb-3">
                <CardTitle className="text-base sm:text-lg">
                  ATS Keywords Diff
                </CardTitle>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tracks exact keyword additions and remaining terminology needed for ATS screening filters.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Resolved Keywords */}
                <div className="p-4 bg-emerald-50/40 rounded-xl border border-emerald-100 space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      Keywords Incorporated ({comparison.keywordsDiff.resolvedKeywords.length})
                    </h5>
                    <Badge variant="success" size="sm">
                      Integrated
                    </Badge>
                  </div>
                  {comparison.keywordsDiff.resolvedKeywords.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {comparison.keywordsDiff.resolvedKeywords.map((kw, idx) => (
                        <span
                          key={idx}
                          className="px-2.5 py-1 bg-white border border-emerald-200 rounded-lg text-xs font-bold text-emerald-700 shadow-2xs"
                        >
                          + {kw}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">
                      No missing keywords from baseline were resolved in revision.
                    </p>
                  )}
                </div>

                {/* Remaining Keywords */}
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-amber-500" />
                      Remaining Missing Keywords ({comparison.keywordsDiff.persistentMissingKeywords.length})
                    </h5>
                    <Badge variant="warning" size="sm">
                      Unresolved
                    </Badge>
                  </div>
                  {comparison.keywordsDiff.persistentMissingKeywords.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {comparison.keywordsDiff.persistentMissingKeywords.map(
                        (kwObj, idx) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 shadow-2xs"
                            title={kwObj.reason}
                          >
                            {kwObj.keyword}
                          </span>
                        )
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400 italic">
                      All targeted keywords are present!
                    </p>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* Strengths & Weaknesses Comparison */}
          {(activeTab === 'all' || activeTab === 'strengths') && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left: Baseline Strengths & Weaknesses */}
              <Card className="p-5 sm:p-6 space-y-5 border-slate-200">
                <div className="border-b border-slate-100 pb-3">
                  <Badge variant="default" size="sm" className="mb-1">
                    Baseline Scan
                  </Badge>
                  <CardTitle className="text-base sm:text-lg">
                    Original Diagnostics
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Strengths and weaknesses identified in your original scan.
                  </p>
                </div>

                <div className="space-y-4">
                  {/* Strengths */}
                  <div className="space-y-2">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Strengths ({comparison.before.strengths?.length || 0})
                    </h5>
                    <div className="space-y-2">
                      {(comparison.before.strengths || []).map((s, idx) => (
                        <div
                          key={idx}
                          className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-xs space-y-1"
                        >
                          <p className="font-bold text-slate-800">{s.title}</p>
                          <p className="text-slate-600">{s.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Weaknesses */}
                  <div className="space-y-2 pt-2">
                    <h5 className="text-xs font-bold uppercase tracking-wider text-rose-700">
                      Weaknesses ({comparison.before.weaknesses?.length || 0})
                    </h5>
                    <div className="space-y-2">
                      {(comparison.before.weaknesses || []).map((w, idx) => (
                        <div
                          key={idx}
                          className="p-3 bg-rose-50/40 rounded-xl border border-rose-100 text-xs space-y-1"
                        >
                          <p className="font-bold text-rose-900">{w.title}</p>
                          <p className="text-slate-600">{w.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>

              {/* Right: Revision Strengths & Weaknesses */}
              <Card className="p-5 sm:p-6 space-y-5 border-indigo-200 bg-indigo-50/10">
                <div className="border-b border-indigo-100 pb-3">
                  <Badge variant="primary" size="sm" className="mb-1">
                    Revision Scan
                  </Badge>
                  <CardTitle className="text-base sm:text-lg">
                    Revised Diagnostics
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Newly detected advantages and resolved items in your revision.
                  </p>
                </div>

                <div className="space-y-4">
                  {/* New / Retained Strengths */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                        Revised Strengths ({comparison.after.strengths?.length || 0})
                      </h5>
                      {comparison.strengthsWeaknessesDiff.newStrengths.length > 0 && (
                        <Badge variant="success" size="sm">
                          +{comparison.strengthsWeaknessesDiff.newStrengths.length} New
                        </Badge>
                      )}
                    </div>
                    <div className="space-y-2">
                      {(comparison.after.strengths || []).map((s, idx) => {
                        const isNew = comparison.strengthsWeaknessesDiff.newStrengths.some(
                          (ns) => ns.title.toLowerCase() === s.title.toLowerCase()
                        );
                        return (
                          <div
                            key={idx}
                            className={`p-3 rounded-xl border text-xs space-y-1 ${
                              isNew
                                ? 'bg-emerald-50/60 border-emerald-200'
                                : 'bg-white border-indigo-100'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <p
                                className={`font-bold ${
                                  isNew ? 'text-emerald-800' : 'text-slate-800'
                                }`}
                              >
                                {s.title}
                              </p>
                              {isNew && (
                                <Badge variant="success" size="sm">
                                  New Strength
                                </Badge>
                              )}
                            </div>
                            <p className="text-slate-600">{s.description}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Resolved / Remaining Weaknesses */}
                  <div className="space-y-2 pt-2">
                    <div className="flex items-center justify-between">
                      <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        Remaining Weaknesses ({comparison.after.weaknesses?.length || 0})
                      </h5>
                      {comparison.strengthsWeaknessesDiff.resolvedWeaknesses.length > 0 && (
                        <Badge variant="success" size="sm">
                          {comparison.strengthsWeaknessesDiff.resolvedWeaknesses.length} Resolved
                        </Badge>
                      )}
                    </div>
                    <div className="space-y-2">
                      {(comparison.after.weaknesses || []).map((w, idx) => (
                        <div
                          key={idx}
                          className="p-3 bg-white rounded-xl border border-slate-200 text-xs space-y-1 shadow-2xs"
                        >
                          <p className="font-bold text-slate-800">{w.title}</p>
                          <p className="text-slate-600">{w.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          )}

          {/* Action Recommendations Evolution */}
          <Card className="p-5 sm:p-6 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <CardTitle className="text-base sm:text-lg">
                Recommended Next Steps for Version {comparison.after.resumeFileName}
              </CardTitle>
              <p className="text-xs text-slate-500 mt-0.5">
                Current high-priority actions to push your revised resume past 90+ ATS readiness.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(comparison.after.recommendations || []).slice(0, 6).map((rec, idx) => (
                <div
                  key={idx}
                  className="p-4 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-2 hover:border-indigo-200 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <Badge variant="primary" size="sm">
                      {rec.category || 'Optimization'}
                    </Badge>
                    <span className="text-[10px] font-bold uppercase text-slate-400">
                      Impact: {rec.impact || 'High'}
                    </span>
                  </div>
                  <h6 className="text-sm font-bold text-slate-900 leading-snug">
                    {rec.title}
                  </h6>
                  <p className="text-xs text-slate-600 line-clamp-3">
                    {rec.description}
                  </p>
                </div>
              ))}
            </div>

            <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                Want to polish bullet points for this revision?
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/recommendations')}
                rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
              >
                Open AI Action Center
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};

export default ComparisonPage;
