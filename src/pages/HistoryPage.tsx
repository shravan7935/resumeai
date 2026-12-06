import React, { useState, useEffect, useMemo, useCallback, useDeferredValue, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  History,
  Search,
  FileText,
  Trash2,
  Eye,
  Download,
  Calendar,
  UploadCloud,
  RefreshCw,
  Filter,
  X,
  AlertCircle,
  ArrowLeftRight,
  Check,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { formatDate } from '../lib/utils';
import { useToast } from '../hooks/useToast';
import { useAuth } from '../context/AuthContext';
import { useAnalysis } from '../context/AnalysisContext';
import {
  getUserAnalyses,
  getCachedAnalyses,
  deleteAnalysis,
  downloadAnalysisReport,
} from '../services/analysisService';
import { Analysis, AnalysisStatus } from '../types';

export const HistoryPage: React.FC = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const { setCurrentAnalysis, analysisResult, setAnalysisResult } = useAnalysis();

  // Instant mount with synchronous cache if available
  const initialAnalyses = useMemo(() => {
    if (!currentUser?.uid) return [];
    return getCachedAnalyses(currentUser.uid) || [];
  }, [currentUser?.uid]);

  const [analyses, setAnalyses] = useState<Analysis[]>(initialAnalyses);
  const [loading, setLoading] = useState<boolean>(() => initialAnalyses.length === 0);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const analysesRef = useRef<Analysis[]>(analyses);
  analysesRef.current = analyses;

  // Filter & Search states
  const [searchTerm, setSearchTerm] = useState('');
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const [selectedRole, setSelectedRole] = useState<string>('ALL');
  const [selectedScoreRange, setSelectedScoreRange] = useState<string>('ALL');
  const [selectedTimeRange, setSelectedTimeRange] = useState<string>('ALL');

  // Incremental display limit (10 items per chunk)
  const [visibleLimit, setVisibleLimit] = useState<number>(10);

  // Deletion state
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Resume comparison selection state (max 2 items)
  const [selectedForCompare, setSelectedForCompare] = useState<string[]>([]);

  // Reset pagination when search or filters change
  useEffect(() => {
    setVisibleLimit(10);
  }, [deferredSearchTerm, selectedRole, selectedScoreRange, selectedTimeRange]);

  // Toggle selection for comparison
  const toggleCompareSelection = (item: Analysis) => {
    if (item.status !== 'completed') {
      toast.warning(
        'Incomplete Analysis',
        'Only completed analyses can be selected for version comparison.'
      );
      return;
    }

    setSelectedForCompare((prev) => {
      if (prev.includes(item.id)) {
        return prev.filter((id) => id !== item.id);
      }
      if (prev.length < 2) {
        return [...prev, item.id];
      }
      // If already 2 selected, replace the first one with the new selection
      toast.info(
        'Selection Updated',
        `Replaced earlier selection with ${item.resumeFileName}.`
      );
      return [prev[1], item.id];
    });
  };

  const handleLaunchCompare = () => {
    if (selectedForCompare.length === 2) {
      navigate(`/compare?before=${selectedForCompare[0]}&after=${selectedForCompare[1]}`);
    } else if (selectedForCompare.length === 1) {
      toast.info('Select 1 More', 'Please select a second completed resume to compare.');
    } else {
      navigate('/compare');
    }
  };

  const clearCompareSelection = () => {
    setSelectedForCompare([]);
  };

  // Fetch analyses for authenticated user (fast background revalidation if cached)
  const fetchAnalyses = useCallback(
    async (options?: { forceRefresh?: boolean }) => {
      if (!currentUser) {
        setAnalyses([]);
        setLoading(false);
        return;
      }

      const hasCachedData = analysesRef.current.length > 0;
      if (!hasCachedData) {
        setLoading(true);
      } else {
        setIsRefreshing(true);
      }
      setError(null);

      try {
        const data = await getUserAnalyses(50, { forceRefresh: options?.forceRefresh });
        setAnalyses(data);
      } catch (err: unknown) {
        console.error('Failed to load user analyses:', err);
        if (analysesRef.current.length === 0) {
          setError('Unable to load your analysis history.');
        }
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [currentUser]
  );

  useEffect(() => {
    fetchAnalyses();
  }, [fetchAnalyses]);

  // Extract unique roles from user's analyses for the role filter
  const availableRoles = useMemo(() => {
    const rolesSet = new Set<string>();
    analyses.forEach((item) => {
      if (item.targetRole && item.targetRole.trim()) {
        rolesSet.add(item.targetRole.trim());
      }
    });
    return Array.from(rolesSet).sort();
  }, [analyses]);

  // Helper to check date range filter
  const isDateWithinRange = (dateVal: unknown, range: string): boolean => {
    if (range === 'ALL') return true;

    let itemTime: number;
    if (
      typeof dateVal === 'object' &&
      dateVal !== null &&
      'toDate' in dateVal &&
      typeof (dateVal as { toDate: () => Date }).toDate === 'function'
    ) {
      itemTime = (dateVal as { toDate: () => Date }).toDate().getTime();
    } else if (typeof dateVal === 'string' || typeof dateVal === 'number') {
      itemTime = new Date(dateVal).getTime();
    } else {
      return true;
    }

    if (isNaN(itemTime)) return true;

    const now = Date.now();
    const diffMs = now - itemTime;
    const oneDayMs = 24 * 60 * 60 * 1000;

    switch (range) {
      case '7_DAYS':
        return diffMs <= 7 * oneDayMs;
      case '30_DAYS':
        return diffMs <= 30 * oneDayMs;
      case '3_MONTHS':
        return diffMs <= 90 * oneDayMs;
      default:
        return true;
    }
  };

  // Helper to check score range filter
  const isScoreWithinRange = (score: number, range: string): boolean => {
    switch (range) {
      case '90_100':
        return score >= 90 && score <= 100;
      case '80_89':
        return score >= 80 && score < 90;
      case '70_79':
        return score >= 70 && score < 80;
      case '60_69':
        return score >= 60 && score < 70;
      case 'BELOW_60':
        return score < 60;
      default:
        return true;
    }
  };

  // Combined filtering using deferred search value for responsive typing
  const filteredAnalyses = useMemo(() => {
    const normalizedSearch = deferredSearchTerm.trim().toLowerCase();
    const normalizedRole = selectedRole.trim().toLowerCase();

    return analyses.filter((item) => {
      // 1. Search term match (filename or target role)
      if (normalizedSearch) {
        const nameMatch = (item.resumeFileName || '').toLowerCase().includes(normalizedSearch);
        const roleMatch = (item.targetRole || '').toLowerCase().includes(normalizedSearch);
        if (!nameMatch && !roleMatch) return false;
      }

      // 2. Role filter match
      if (selectedRole !== 'ALL' && (item.targetRole || '').trim().toLowerCase() !== normalizedRole) {
        return false;
      }

      // 3. Score filter match
      if (!isScoreWithinRange(item.overallScore, selectedScoreRange)) {
        return false;
      }

      // 4. Time range filter match
      if (!isDateWithinRange(item.createdAt, selectedTimeRange)) {
        return false;
      }

      return true;
    });
  }, [analyses, deferredSearchTerm, selectedRole, selectedScoreRange, selectedTimeRange]);

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    selectedRole !== 'ALL' ||
    selectedScoreRange !== 'ALL' ||
    selectedTimeRange !== 'ALL';

  const clearFilters = () => {
    setSearchTerm('');
    setSelectedRole('ALL');
    setSelectedScoreRange('ALL');
    setSelectedTimeRange('ALL');
  };

  // Delete handler with robust asynchronous state management
  const confirmDelete = async () => {
    if (!deleteTargetId || isDeleting) return;

    setIsDeleting(true);
    const targetId = deleteTargetId;

    try {
      await deleteAnalysis(targetId);

      // Remove deleted record from visible history list
      setAnalyses((prev) => prev.filter((item) => item.id !== targetId));

      // Remove from comparison selection if this record was selected
      setSelectedForCompare((prev) => prev.filter((id) => id !== targetId));

      if (analysisResult?.id === targetId) {
        setAnalysisResult(null);
        setCurrentAnalysis(null);
      }

      toast.success('Analysis deleted successfully.');
      setDeleteTargetId(null);
    } catch (err: unknown) {
      console.error('Error deleting analysis:', err);
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Unable to delete this analysis. Please try again.';
      toast.error('Deletion Failed', msg);
      // Keep modal open so the user can inspect the error and retry
    } finally {
      setIsDeleting(false);
    }
  };

  // Re-analyze action handler
  const handleReanalyze = (item: Analysis) => {
    setCurrentAnalysis({
      resumeFileName: item.resumeFileName,
      resumeFileType: item.resumeFileType || 'application/pdf',
      resumeFileSize: item.resumeFileSize || '250 KB',
      targetRole: item.targetRole,
      experienceLevel: item.experienceLevel,
      jobDescription: item.jobDescription || '',
      extractedText: item.extractedText || '',
      resumeId: item.resumeId,
      previousAnalysisId: item.id,
    });
    navigate('/analyze');
  };

  // Download report action handler
  const handleDownload = async (item: Analysis) => {
    try {
      await downloadAnalysisReport(item.id);
      toast.info(
        'Downloading Report',
        `Preparing report export for ${item.resumeFileName}...`
      );
    } catch {
      toast.error('Export Failed', 'Unable to generate report at this time.');
    }
  };

  // Status badge helper
  const getStatusBadge = (status: AnalysisStatus) => {
    switch (status) {
      case 'completed':
        return (
          <Badge variant="success" size="sm" dot>
            Complete
          </Badge>
        );
      case 'processing':
        return (
          <Badge variant="primary" size="sm" dot>
            Processing
          </Badge>
        );
      case 'pending':
        return (
          <Badge variant="warning" size="sm" dot>
            Pending
          </Badge>
        );
      case 'failed':
        return (
          <Badge variant="danger" size="sm" dot>
            Failed
          </Badge>
        );
      default:
        return (
          <Badge variant="default" size="sm">
            Complete
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Analysis History"
        description="View past resume diagnostic runs, compare score progress, and review previous ATS reports."
        badge={
          isRefreshing ? (
            <Badge variant="primary" size="sm" dot>
              Refreshing...
            </Badge>
          ) : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={handleLaunchCompare}
              leftIcon={<ArrowLeftRight className="w-4 h-4" />}
            >
              Compare Versions
              {selectedForCompare.length > 0 && ` (${selectedForCompare.length})`}
            </Button>
            <Button
              onClick={() => navigate('/analyze')}
              leftIcon={<UploadCloud className="w-4 h-4" />}
            >
              New Resume Scan
            </Button>
          </div>
        }
      />

      {/* Filter and Search Bar */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row items-center gap-3">
          {/* Search Box */}
          <div className="flex-1 w-full">
            <Input
              placeholder="Search by file name or targeted job title..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              leftIcon={<Search className="w-4 h-4" />}
              aria-label="Search analyses"
            />
          </div>

          {/* Role Filter */}
          <div className="w-full md:w-48">
            <select
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
              className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-slate-700 font-medium"
              aria-label="Filter by role"
            >
              <option value="ALL">All Roles</option>
              {availableRoles.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </div>

          {/* Score Range Filter */}
          <div className="w-full md:w-40">
            <select
              value={selectedScoreRange}
              onChange={(e) => setSelectedScoreRange(e.target.value)}
              className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-slate-700 font-medium"
              aria-label="Filter by score"
            >
              <option value="ALL">All Scores</option>
              <option value="90_100">90–100</option>
              <option value="80_89">80–89</option>
              <option value="70_79">70–79</option>
              <option value="60_69">60–69</option>
              <option value="BELOW_60">Below 60</option>
            </select>
          </div>

          {/* Time Range Filter */}
          <div className="w-full md:w-40">
            <select
              value={selectedTimeRange}
              onChange={(e) => setSelectedTimeRange(e.target.value)}
              className="w-full h-10 px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 text-slate-700 font-medium"
              aria-label="Filter by date"
            >
              <option value="ALL">All Time</option>
              <option value="7_DAYS">Last 7 Days</option>
              <option value="30_DAYS">Last 30 Days</option>
              <option value="3_MONTHS">Last 3 Months</option>
            </select>
          </div>

          {/* Clear Filters button if filters are active */}
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              leftIcon={<X className="w-3.5 h-3.5" />}
              className="shrink-0 text-slate-500 hover:text-slate-700"
            >
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {loading && analyses.length === 0 ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading your analysis history...">
          {[1, 2, 3].map((n) => (
            <Card key={n} className="p-5 animate-pulse border-slate-200/80">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="w-5 h-5 rounded-md bg-slate-200 shrink-0 mt-1" />
                  <div className="w-11 h-11 rounded-xl bg-slate-200 shrink-0" />
                  <div className="space-y-2">
                    <div className="h-4 w-48 sm:w-64 bg-slate-200 rounded" />
                    <div className="h-3 w-32 bg-slate-100 rounded" />
                  </div>
                </div>
                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <div className="h-9 w-14 bg-slate-100 rounded-lg" />
                  <div className="h-9 w-14 bg-slate-100 rounded-lg" />
                  <div className="h-8 w-20 bg-slate-200 rounded-lg" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : error ? (
        <Card className="p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-800">
              Unable to load your analysis history.
            </h3>
            <p className="text-xs text-slate-500">Please try again.</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => fetchAnalyses({ forceRefresh: true })}>
            Retry
          </Button>
        </Card>
      ) : analyses.length === 0 ? (
        /* Empty State: 0 total analyses */
        <Card className="p-14 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto border border-indigo-100">
            <History className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-sm mx-auto">
            <h3 className="text-lg font-bold text-slate-800">
              Your analysis history is empty
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Analyze your first resume to start tracking your progress.
            </p>
          </div>
          <Button
            onClick={() => navigate('/analyze')}
            leftIcon={<UploadCloud className="w-4 h-4" />}
          >
            Analyze My Resume
          </Button>
        </Card>
      ) : filteredAnalyses.length === 0 ? (
        /* Filtered Empty State: analyses exist but filters matched 0 */
        <Card className="p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-50 text-slate-400 flex items-center justify-center mx-auto border border-slate-100">
            <Filter className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-800">No analyses found</h3>
            <p className="text-xs text-slate-500">
              Try changing your search or filters.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={clearFilters}>
            Clear Filters
          </Button>
        </Card>
      ) : (
        /* Analyses List */
        <div className="space-y-3">
          {filteredAnalyses.slice(0, visibleLimit).map((item) => {
            const isSelected = selectedForCompare.includes(item.id);
            const isCompleted = item.status === 'completed';

            return (
              <Card
                key={item.id}
                hoverEffect
                className={`p-5 transition-all ${
                  isSelected
                    ? 'border-indigo-400 ring-2 ring-indigo-200/70 bg-indigo-50/15'
                    : ''
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  {/* Selection Checkbox & File Details */}
                  <div className="flex items-start gap-3.5">
                    {/* Checkbox for Version Comparison */}
                    <div className="pt-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleCompareSelection(item)}
                        disabled={!isCompleted}
                        className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all ${
                          isSelected
                            ? 'bg-indigo-600 border-indigo-600 text-white shadow-2xs'
                            : isCompleted
                            ? 'border-slate-300 hover:border-indigo-400 bg-white'
                            : 'border-slate-200 bg-slate-100 opacity-40 cursor-not-allowed'
                        }`}
                        title={
                          isCompleted
                            ? isSelected
                              ? 'Deselect from comparison'
                              : 'Select to compare versions'
                            : 'Only completed analyses can be compared'
                        }
                        aria-label={`Select ${item.resumeFileName} for comparison`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </button>
                    </div>

                    <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold shrink-0 border border-indigo-100">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                          {item.resumeFileName}
                        </h3>
                        {getStatusBadge(item.status)}
                        {isSelected && (
                          <Badge variant="primary" size="sm">
                            Selected for Compare
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-1">
                        <span>
                          Target: <strong>{item.targetRole}</strong>
                        </span>
                        {item.experienceLevel && (
                          <>
                            <span>•</span>
                            <span>{item.experienceLevel}</span>
                          </>
                        )}
                        <span>•</span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {formatDate(item.createdAt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Metrics & Actions */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
                    <div className="flex items-center gap-2">
                      <div className="text-center px-3 py-1 bg-slate-50 rounded-lg border border-slate-100">
                        <p className="text-[10px] uppercase font-bold text-slate-400">
                          Score
                        </p>
                        <p className="text-sm font-black text-indigo-600">
                          {item.overallScore}/100
                        </p>
                      </div>
                      <div className="text-center px-3 py-1 bg-slate-50 rounded-lg border border-slate-100">
                        <p className="text-[10px] uppercase font-bold text-slate-400">
                          ATS
                        </p>
                        <p className="text-sm font-black text-emerald-600">
                          {item.atsScore}%
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Compare toggle button on card */}
                      {isCompleted && (
                        <Button
                          variant={isSelected ? 'primary' : 'ghost'}
                          size="sm"
                          leftIcon={<ArrowLeftRight className="w-3.5 h-3.5" />}
                          onClick={() => toggleCompareSelection(item)}
                          title={
                            isSelected
                              ? 'Remove from comparison'
                              : 'Select this resume to compare'
                          }
                        >
                          {isSelected ? 'Selected' : 'Compare'}
                        </Button>
                      )}

                      {/* View Report */}
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<Eye className="w-3.5 h-3.5" />}
                        onClick={() => navigate(`/results/${item.id}`)}
                      >
                        Report
                      </Button>

                      {/* Re-analyze */}
                      <Button
                        variant="ghost"
                        size="sm"
                        leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                        onClick={() => handleReanalyze(item)}
                        title="Re-analyze resume with saved role"
                      >
                        Re-analyze
                      </Button>

                      {/* Download */}
                      <button
                        type="button"
                        onClick={() => handleDownload(item)}
                        className="p-2 text-slate-400 hover:text-indigo-600 rounded-lg hover:bg-indigo-50 transition-colors"
                        aria-label="Download analysis report"
                        title="Download report"
                      >
                        <Download className="w-4 h-4" />
                      </button>

                      {/* Delete */}
                      <button
                        type="button"
                        onClick={() => setDeleteTargetId(item.id)}
                        className="p-2 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors"
                        aria-label="Delete analysis"
                        title="Delete analysis"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}

          {/* Incremental Pagination Button */}
          {filteredAnalyses.length > visibleLimit && (
            <div className="pt-3 pb-2 flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleLimit((prev) => prev + 10)}
              >
                Load More ({filteredAnalyses.length - visibleLimit} remaining)
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Sticky Bottom Comparison Floating Dock */}
      {selectedForCompare.length > 0 && (
        <div className="fixed bottom-6 inset-x-0 z-40 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-800 px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 max-w-xl w-full animate-in fade-in slide-in-from-bottom-4 duration-200">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black shrink-0">
                <ArrowLeftRight className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs sm:text-sm font-bold text-white leading-snug">
                  {selectedForCompare.length === 2
                    ? '2 Resumes Selected for Comparison'
                    : '1 Resume Selected'}
                </p>
                <p className="text-[11px] text-slate-400">
                  {selectedForCompare.length === 2
                    ? 'Ready to generate side-by-side diff'
                    : 'Select 1 more completed resume to compare'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={clearCompareSelection}
                className="text-slate-400 hover:text-white hover:bg-slate-800 text-xs"
              >
                Clear
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={selectedForCompare.length < 2}
                onClick={handleLaunchCompare}
                leftIcon={<ArrowLeftRight className="w-3.5 h-3.5" />}
                className="shadow-sm shadow-indigo-500/50"
              >
                Compare Now {selectedForCompare.length === 2 ? '(2)' : ''}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTargetId)}
        onClose={() => {
          if (!isDeleting) {
            setDeleteTargetId(null);
          }
        }}
        title="Delete this analysis?"
        description="Are you sure you want to delete this resume analysis? This action cannot be undone."
        footer={
          <div className="flex items-center justify-end gap-3 w-full">
            <Button
              variant="ghost"
              onClick={() => setDeleteTargetId(null)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              id="btn-confirm-delete-analysis"
              data-testid="btn-modal-confirm-delete"
              variant="danger"
              onClick={confirmDelete}
              isLoading={isDeleting}
              disabled={isDeleting}
            >
              Delete Analysis
            </Button>
          </div>
        }
      >
        <p className="text-xs text-slate-600">
          This will permanently delete this analysis record and diagnostic report from your account.
        </p>
      </Modal>
    </div>
  );
};

export default HistoryPage;
