import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Compass,
  BookOpen,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  ExternalLink,
  Download,
  Trash2,
  Search,
  Code,
  FileText,
  Check,
  CheckSquare,
  Square,
  RotateCcw,
  Building2,
  ChevronRight,
  Bookmark,
  Calendar,
  AlertCircle,
  HelpCircle,
  Briefcase,
  Zap,
  X,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Textarea } from '../components/ui/Textarea';
import { Modal } from '../components/ui/Modal';
import { ProgressBar } from '../components/ui/ProgressBar';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { useToast } from '../hooks/useToast';
import { sanitizeExternalUrl } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { Resume, SavedSkillRoadmap, SkillGapResult, RoadmapItem } from '../types';
import { getUserResumes, resolveResumeText } from '../services/resumeService';
import {
  generateSkillGapAnalysis,
  saveSkillRoadmap,
  getUserSkillRoadmaps,
  updateRoadmapProgress,
  deleteSkillRoadmap,
  downloadRoadmapMarkdown,
  SkillGapError,
} from '../services/skillGapService';
import { formatDate } from '../lib/utils';

const POPULAR_ROLES = [
  'Frontend Developer',
  'Backend Developer',
  'Full Stack Engineer',
  'Data Analyst',
  'DevOps Engineer',
  'Software Engineer',
  'Machine Learning Engineer',
];

export const SkillGapPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { toast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  // Tab State: 'analyze' | 'saved'
  const [activeTab, setActiveTab] = useState<'analyze' | 'saved'>('analyze');

  // Input Configuration State
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [loadingResumes, setLoadingResumes] = useState<boolean>(true);
  const [selectedResumeId, setSelectedResumeId] = useState<string>('');
  const [targetRole, setTargetRole] = useState<string>('');
  const [jobDescription, setJobDescription] = useState<string>('');
  const [showJobDescription, setShowJobDescription] = useState<boolean>(false);

  // Analysis Execution & Result State
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [activeResult, setActiveResult] = useState<SkillGapResult | null>(null);
  const [savedRoadmapId, setSavedRoadmapId] = useState<string | null>(null);
  const [isSavingRoadmap, setIsSavingRoadmap] = useState<boolean>(false);
  const [isSaved, setIsSaved] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Progress Tracking State (set of completed item IDs)
  const [completedItemIds, setCompletedItemIds] = useState<string[]>([]);

  // Skill category filter in result view: 'all' | 'matched' | 'partial' | 'missing'
  const [skillFilter, setSkillFilter] = useState<'all' | 'matched' | 'partial' | 'missing'>('all');

  // Saved Roadmaps Library State
  const [savedRoadmaps, setSavedRoadmaps] = useState<SavedSkillRoadmap[]>([]);
  const [loadingSaved, setLoadingSaved] = useState<boolean>(false);
  const [savedSearchTerm, setSavedSearchTerm] = useState<string>('');
  const [roadmapToDelete, setRoadmapToDelete] = useState<SavedSkillRoadmap | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Load User Resumes
  useEffect(() => {
    async function loadResumes() {
      setLoadingResumes(true);
      try {
        const loaded = await getUserResumes(false);
        setResumes(loaded);
        if (loaded.length > 0 && !selectedResumeId) {
          setSelectedResumeId(loaded[0].id);
          if (loaded[0].targetRole && !targetRole) {
            setTargetRole(loaded[0].targetRole);
          }
        }
      } catch (err) {
        console.error('Failed to load user resumes:', err);
      } finally {
        setLoadingResumes(false);
      }
    }
    loadResumes();
  }, [currentUser]);

  // Load Saved Roadmaps on mount / user change and when switching to library tab
  useEffect(() => {
    fetchSavedRoadmaps();
  }, [currentUser]);

  useEffect(() => {
    if (activeTab === 'saved') {
      fetchSavedRoadmaps();
    }
  }, [activeTab]);

  const fetchSavedRoadmaps = async () => {
    setLoadingSaved(true);
    try {
      const list = await getUserSkillRoadmaps(50);
      setSavedRoadmaps(list);
    } catch (err) {
      console.error('Failed to fetch saved roadmaps:', err);
    } finally {
      setLoadingSaved(false);
    }
  };

  // Helper to extract candidate resume text
  const getResumeContent = async (resume: Resume): Promise<string> => {
    return resolveResumeText(resume);
  };

  // Execute Skill Gap Analysis
  const handleAnalyze = async () => {
    setAnalysisError(null);

    const activeResume = resumes.find((r) => r.id === selectedResumeId);
    if (!activeResume) {
      setAnalysisError('Please select a resume to analyze.');
      return;
    }

    if (!targetRole.trim()) {
      setAnalysisError('Please enter or select a target job role.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const resumeText = await getResumeContent(activeResume);

      const result = await generateSkillGapAnalysis({
        resumeId: activeResume.id,
        resumeFileName: activeResume.fileName,
        targetRole: targetRole.trim(),
        jobDescription: jobDescription.trim() || undefined,
        resumeText,
      });

      setActiveResult(result);
      setSavedRoadmapId(null);
      setIsSaved(false);
      setCompletedItemIds([]);
      toast.success('Skill gap analysis and roadmap generated!');
    } catch (err: unknown) {
      const msg =
        err instanceof SkillGapError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Unable to analyze skill gaps right now. Please try again.';
      setAnalysisError(msg);
      toast.error(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Toggle item progress
  const handleToggleItemProgress = async (itemId: string) => {
    const isCompleted = completedItemIds.includes(itemId);
    const updated = isCompleted
      ? completedItemIds.filter((id) => id !== itemId)
      : [...completedItemIds, itemId];

    setCompletedItemIds(updated);

    // If roadmap is already saved to backend, persist progress in-place
    if (savedRoadmapId) {
      try {
        await updateRoadmapProgress(savedRoadmapId, updated);
      } catch (err) {
        console.warn('Progress sync to backend deferred:', err);
      }
    }
  };

  // Save Roadmap to Library
  const handleSaveRoadmap = async () => {
    if (!activeResult) return;
    setIsSavingRoadmap(true);
    try {
      const saved = await saveSkillRoadmap({
        resumeId: activeResult.resumeId,
        resumeFileName: activeResult.resumeFileName,
        targetRole: activeResult.targetRole,
        jobDescription: activeResult.jobDescription,
        jobDescriptionProvided: activeResult.jobDescriptionProvided,
        readiness: activeResult.readiness,
        matchedSkills: activeResult.matchedSkills,
        partiallyMatchedSkills: activeResult.partiallyMatchedSkills,
        missingSkills: activeResult.missingSkills,
        roadmapStages: activeResult.roadmapStages,
        completedItemIds,
        progressPercentage: calculateProgress(activeResult, completedItemIds),
      });

      setSavedRoadmapId(saved.id || null);
      setIsSaved(true);
      setSavedRoadmaps((prev) => [saved, ...prev.filter((r) => r.id !== saved.id)]);
      toast.success('Learning roadmap saved to your library!');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to save roadmap to library.';
      toast.error(msg);
    } finally {
      setIsSavingRoadmap(false);
    }
  };

  // Open a saved roadmap from library
  const handleOpenSavedRoadmap = (roadmap: SavedSkillRoadmap) => {
    setActiveResult({
      resumeId: roadmap.resumeId,
      resumeFileName: roadmap.resumeFileName,
      targetRole: roadmap.targetRole,
      jobDescriptionProvided: roadmap.jobDescriptionProvided,
      jobDescription: roadmap.jobDescription,
      readiness: roadmap.readiness,
      matchedSkills: roadmap.matchedSkills,
      partiallyMatchedSkills: roadmap.partiallyMatchedSkills,
      missingSkills: roadmap.missingSkills,
      roadmapStages: roadmap.roadmapStages,
    });
    setSavedRoadmapId(roadmap.id || null);
    setIsSaved(true);
    setCompletedItemIds(roadmap.completedItemIds || []);
    setTargetRole(roadmap.targetRole);
    if (roadmap.resumeId) setSelectedResumeId(roadmap.resumeId);
    setActiveTab('analyze');
    toast.success(`Loaded roadmap for ${roadmap.targetRole}`);
  };

  // Confirm delete saved roadmap
  const handleConfirmDelete = async () => {
    if (!roadmapToDelete?.id) return;
    setIsDeleting(true);
    try {
      await deleteSkillRoadmap(roadmapToDelete.id);
      setSavedRoadmaps((prev) => prev.filter((r) => r.id !== roadmapToDelete.id));
      if (savedRoadmapId === roadmapToDelete.id) {
        setSavedRoadmapId(null);
        setIsSaved(false);
      }
      toast.success('Roadmap removed.');
      setRoadmapToDelete(null);
    } catch {
      toast.error('Failed to delete roadmap.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Progress Calculation Helper
  const calculateProgress = (result: SkillGapResult | null, completed: string[]): number => {
    if (!result) return 0;
    const total = (result.roadmapStages || []).reduce((acc, s) => acc + (s.items || []).length, 0);
    return total > 0 ? Math.round((completed.length / total) * 100) : 0;
  };

  const totalRoadmapItems = activeResult
    ? (activeResult.roadmapStages || []).reduce((acc, s) => acc + (s.items || []).length, 0)
    : 0;
  const currentProgressPercent = calculateProgress(activeResult, completedItemIds);

  const filteredSkills = activeResult
    ? skillFilter === 'matched'
      ? activeResult.matchedSkills || []
      : skillFilter === 'partial'
      ? activeResult.partiallyMatchedSkills || []
      : skillFilter === 'missing'
      ? activeResult.missingSkills || []
      : [
          ...(activeResult.matchedSkills || []),
          ...(activeResult.partiallyMatchedSkills || []),
          ...(activeResult.missingSkills || []),
        ]
    : [];

  const filteredSavedRoadmaps = savedRoadmaps.filter((r) => {
    const term = savedSearchTerm.toLowerCase();
    return (
      r.targetRole.toLowerCase().includes(term) ||
      (r.resumeFileName && r.resumeFileName.toLowerCase().includes(term))
    );
  });

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Header */}
      <PageHeader
        title="Skill Gap Analysis & Learning Roadmap"
        subtitle="Benchmark your resume against target roles, identify missing competencies, and follow a personalized step-by-step career development plan."
      />

      {/* Primary Tab Switcher */}
      <div className="flex items-center gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setActiveTab('analyze')}
          className={`flex items-center gap-2 pb-3 px-3 text-sm font-semibold transition-all relative ${
            activeTab === 'analyze'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>Analyze & Roadmap</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('saved')}
          className={`flex items-center gap-2 pb-3 px-3 text-sm font-semibold transition-all relative ${
            activeTab === 'saved'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>Saved Roadmaps</span>
          {savedRoadmaps.length > 0 && (
            <Badge variant="neutral" size="sm" className="ml-1">
              {savedRoadmaps.length}
            </Badge>
          )}
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: ANALYZE NEW ROLE & INTERACTIVE ROADMAP */}
      {/* ========================================================================= */}
      {activeTab === 'analyze' && (
        <div className="space-y-6">
          {/* Analysis Form Card */}
          <Card className="p-5 sm:p-6 border-slate-200/90 shadow-2xs">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Configure Skill Benchmark</h3>
                  <p className="text-xs text-slate-500">
                    Select a verified resume and specify the career role you are targeting.
                  </p>
                </div>
                {activeResult && (
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                    onClick={() => {
                      setActiveResult(null);
                      setSavedRoadmapId(null);
                      setIsSaved(false);
                      setCompletedItemIds([]);
                    }}
                  >
                    Reset Analysis
                  </Button>
                )}
              </div>

              {/* Error Message */}
              {analysisError && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2.5 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="flex-1">{analysisError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. Resume Selector */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    1. Select Resume
                  </label>
                  {loadingResumes ? (
                    <div className="py-2 text-xs text-slate-400">Loading resumes...</div>
                  ) : resumes.length === 0 ? (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 flex items-center justify-between gap-2">
                      <span>No uploaded resumes found.</span>
                      <Button
                        size="xs"
                        variant="primary"
                        onClick={() => navigate('/analyze')}
                      >
                        Upload Resume
                      </Button>
                    </div>
                  ) : (
                    <select
                      value={selectedResumeId}
                      onChange={(e) => setSelectedResumeId(e.target.value)}
                      disabled={isAnalyzing}
                      className="w-full text-xs h-10 px-3 bg-white border border-slate-300 rounded-lg focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none text-slate-800"
                    >
                      {resumes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.fileName} {r.targetRole ? `(${r.targetRole})` : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* 2. Target Job Role */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    2. Target Job Role
                  </label>
                  <Input
                    placeholder="e.g. Senior Frontend Developer or Data Scientist"
                    value={targetRole}
                    onChange={(e) => setTargetRole(e.target.value)}
                    disabled={isAnalyzing}
                    className="text-xs h-10"
                  />
                </div>
              </div>

              {/* Popular Role Quick-Select Pills */}
              <div>
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-2">
                  Popular Roles:
                </span>
                <div className="inline-flex flex-wrap gap-1.5 mt-1 sm:mt-0">
                  {POPULAR_ROLES.map((role) => (
                    <button
                      key={role}
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => setTargetRole(role)}
                      className={`text-[11px] px-2.5 py-1 rounded-md transition-all border ${
                        targetRole.toLowerCase() === role.toLowerCase()
                          ? 'bg-indigo-600 text-white border-indigo-600 font-semibold shadow-2xs'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200/80'
                      }`}
                    >
                      {role}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Job Description Accordion */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowJobDescription((prev) => !prev)}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
                >
                  <ChevronRight
                    className={`w-3.5 h-3.5 transition-transform ${
                      showJobDescription ? 'rotate-90' : ''
                    }`}
                  />
                  <span>
                    {showJobDescription
                      ? 'Hide Specific Job Description'
                      : '+ Add Specific Job Description (Optional)'}
                  </span>
                </button>

                {showJobDescription && (
                  <div className="mt-2.5 space-y-1.5">
                    <Textarea
                      placeholder="Paste the target job description here for a tailored company-specific gap analysis..."
                      value={jobDescription}
                      onChange={(e) => setJobDescription(e.target.value)}
                      disabled={isAnalyzing}
                      rows={4}
                      className="text-xs"
                    />
                    <p className="text-[11px] text-slate-400">
                      When omitted, ResumeAI evaluates your skills against standard industry benchmarks for {targetRole || 'this role'}.
                    </p>
                  </div>
                )}
              </div>

              {/* Generate Action Button */}
              <div className="flex justify-end pt-2 border-t border-slate-100">
                <Button
                  variant="primary"
                  size="md"
                  leftIcon={
                    isAnalyzing ? (
                      <RotateCcw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )
                  }
                  disabled={isAnalyzing || !selectedResumeId || !targetRole.trim()}
                  onClick={handleAnalyze}
                >
                  {isAnalyzing
                    ? 'Auditing Skill Gaps & Generating Roadmap...'
                    : activeResult
                    ? 'Re-Analyze Skill Readiness'
                    : 'Analyze Skill Gaps & Generate Roadmap'}
                </Button>
              </div>
            </div>
          </Card>

          {/* Loading Indicator */}
          {isAnalyzing && (
            <div className="py-16 text-center space-y-3 bg-white border border-slate-200 rounded-xl shadow-2xs">
              <LoadingIndicator size="md" text="Benchmarking resume competencies against target role requirements..." />
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                ResumeAI is classifying verified matched strengths, identifying missing skills, and structuring a personalized 4-stage learning plan with free resources.
              </p>
            </div>
          )}

          {/* ========================================================================= */}
          {/* ANALYSIS RESULTS & ROADMAP VIEW */}
          {/* ========================================================================= */}
          {!isAnalyzing && activeResult && (
            <div className="space-y-6">
              {/* Results Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-white border border-slate-200 rounded-xl shadow-2xs">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {activeResult.targetRole}
                  </h3>
                  <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    <span>Analyzed from {activeResult.resumeFileName || 'Resume'}</span>
                    <span className="text-slate-300">•</span>
                    <Badge variant="indigo" size="sm">
                      {activeResult.jobDescriptionProvided
                        ? 'Job Description Matched'
                        : 'Industry Benchmark Alignment'}
                    </Badge>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Download className="w-3.5 h-3.5" />}
                    onClick={() => downloadRoadmapMarkdown(activeResult)}
                  >
                    Export (.md)
                  </Button>
                  <Button
                    variant={isSaved ? 'outline' : 'primary'}
                    size="sm"
                    leftIcon={
                      isSavingRoadmap ? (
                        <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                      ) : isSaved ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Bookmark className="w-3.5 h-3.5" />
                      )
                    }
                    disabled={isSavingRoadmap || isSaved}
                    onClick={handleSaveRoadmap}
                  >
                    {isSavingRoadmap
                      ? 'Saving...'
                      : isSaved
                      ? 'Saved to Library'
                      : 'Save Roadmap to Library'}
                  </Button>
                </div>
              </div>

              {/* 1. Skill Readiness Metric & Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Readiness Score Card */}
                <Card className="p-6 flex flex-col justify-between border-slate-200/90 bg-white">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Target Role Readiness
                      </span>
                      <Badge
                        variant={
                          activeResult.readiness.readinessScore >= 80
                            ? 'success'
                            : activeResult.readiness.readinessScore >= 60
                            ? 'indigo'
                            : activeResult.readiness.readinessScore >= 40
                            ? 'warning'
                            : 'error'
                        }
                        size="sm"
                      >
                        {activeResult.readiness.readinessLevel}
                      </Badge>
                    </div>

                    <div className="flex items-baseline gap-2">
                      <span className="text-4xl font-extrabold text-slate-900 tracking-tight">
                        {activeResult.readiness.readinessScore}%
                      </span>
                      <span className="text-xs text-slate-500">skill alignment</span>
                    </div>

                    <ProgressBar
                      value={activeResult.readiness.readinessScore}
                      color={
                        activeResult.readiness.readinessScore >= 80
                          ? 'emerald'
                          : activeResult.readiness.readinessScore >= 60
                          ? 'indigo'
                          : activeResult.readiness.readinessScore >= 40
                          ? 'amber'
                          : 'rose'
                      }
                      size="md"
                    />

                    <p className="text-xs text-slate-600 leading-relaxed pt-1">
                      {activeResult.readiness.summaryText}
                    </p>
                  </div>

                  {/* Documented Formula Notice */}
                  <div className="pt-4 mt-3 border-t border-slate-100 text-[11px] text-slate-400 space-y-1">
                    <p className="font-semibold text-slate-500 flex items-center gap-1">
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>Calculation Methodology</span>
                    </p>
                    <p className="leading-tight">
                      {activeResult.readiness.calculationFormula}. This is an indicative benchmark of skill alignment, not a hiring prediction.
                    </p>
                  </div>
                </Card>

                {/* Skill Counts & High Priority Gaps Card */}
                <Card className="lg:col-span-2 p-6 flex flex-col justify-between border-slate-200/90 shadow-2xs">
                  <div className="space-y-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Skill Alignment Distribution
                    </h4>

                    {/* Stat Badges Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80">
                        <span className="text-[11px] font-semibold text-slate-500 block">Total Evaluated</span>
                        <span className="text-xl font-bold text-slate-900">
                          {activeResult.readiness.totalIdentifiedSkills}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80">
                        <span className="text-[11px] font-semibold text-emerald-700 block">Matched</span>
                        <span className="text-xl font-bold text-emerald-800">
                          {activeResult.readiness.matchedSkillsCount}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200/80">
                        <span className="text-[11px] font-semibold text-amber-700 block">Partially Matched</span>
                        <span className="text-xl font-bold text-amber-800">
                          {activeResult.readiness.partialSkillsCount}
                        </span>
                      </div>
                      <div className="p-3 rounded-xl bg-rose-50/60 border border-rose-200/80">
                        <span className="text-[11px] font-semibold text-rose-700 block">Not Found in Resume</span>
                        <span className="text-xl font-bold text-rose-800">
                          {activeResult.readiness.missingSkillsCount}
                        </span>
                      </div>
                    </div>

                    {/* High Priority Gaps Callout */}
                    {(activeResult.readiness?.highPriorityGaps || []).length > 0 && (
                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/90 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                          <AlertTriangle className="w-4 h-4 text-amber-600" />
                          <span>Highest Priority Gaps to Address</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(activeResult.readiness?.highPriorityGaps || []).map((gap, i) => (
                            <span
                              key={i}
                              className="text-xs bg-white text-amber-900 border border-amber-300 font-semibold px-2.5 py-0.5 rounded-md shadow-2xs"
                            >
                              {gap}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Filter Pills */}
                  <div className="flex items-center gap-1.5 pt-4 border-t border-slate-100">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider mr-1">
                      Filter Skills:
                    </span>
                    <button
                      type="button"
                      onClick={() => setSkillFilter('all')}
                      className={`text-xs px-2.5 py-1 rounded-md transition-all font-medium ${
                        skillFilter === 'all'
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      All ({activeResult.readiness.totalIdentifiedSkills})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSkillFilter('matched')}
                      className={`text-xs px-2.5 py-1 rounded-md transition-all font-medium ${
                        skillFilter === 'matched'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      Matched ({activeResult.readiness.matchedSkillsCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSkillFilter('partial')}
                      className={`text-xs px-2.5 py-1 rounded-md transition-all font-medium ${
                        skillFilter === 'partial'
                          ? 'bg-amber-600 text-white'
                          : 'bg-amber-50 text-amber-700 hover:bg-amber-100'
                      }`}
                    >
                      Partial ({activeResult.readiness.partialSkillsCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSkillFilter('missing')}
                      className={`text-xs px-2.5 py-1 rounded-md transition-all font-medium ${
                        skillFilter === 'missing'
                          ? 'bg-rose-600 text-white'
                          : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                      }`}
                    >
                      Missing ({activeResult.readiness.missingSkillsCount})
                    </button>
                  </div>
                </Card>
              </div>

              {/* 2. Detailed Skills Comparison Cards */}
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <span>Detailed Skill Breakdown</span>
                  <Badge variant="neutral" size="sm">
                    {filteredSkills.length} skills shown
                  </Badge>
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {filteredSkills.map((item, idx) => {
                    const isMatched = item.status === 'matched';
                    const isPartial = item.status === 'partially_matched';

                    return (
                      <Card
                        key={idx}
                        className={`p-4 border transition-all ${
                          isMatched
                            ? 'border-emerald-200 bg-white hover:border-emerald-300'
                            : isPartial
                            ? 'border-amber-200 bg-white hover:border-amber-300'
                            : 'border-rose-200 bg-white hover:border-rose-300'
                        }`}
                      >
                        <div className="space-y-2.5">
                          {/* Card Header: Skill Name & Badges */}
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h5 className="text-sm font-bold text-slate-900">{item.skill}</h5>
                              {item.category && (
                                <span className="text-[11px] text-slate-400 font-medium">
                                  {item.category}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <Badge
                                variant={
                                  isMatched
                                    ? 'success'
                                    : isPartial
                                    ? 'warning'
                                    : 'error'
                                }
                                size="sm"
                              >
                                {isMatched
                                  ? 'Matched'
                                  : isPartial
                                  ? 'Partially Matched'
                                  : 'Not Found in Resume'}
                              </Badge>
                              <Badge variant="neutral" size="sm">
                                {item.importance} Priority
                              </Badge>
                            </div>
                          </div>

                          {/* Why It Matters */}
                          <p className="text-xs text-slate-600 leading-relaxed">
                            <span className="font-semibold text-slate-800">Why it matters: </span>
                            {item.whyItMatters}
                          </p>

                          {/* Evidence (for Matched or Partial) */}
                          {item.resumeEvidence && (
                            <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px] text-slate-700 italic">
                              <span className="font-semibold not-italic text-slate-900 mr-1">
                                {isMatched ? 'Resume Evidence:' : 'Foundational Evidence:'}
                              </span>
                              {item.resumeEvidence}
                            </div>
                          )}

                          {/* Suggested Action */}
                          {item.suggestedAction && (
                            <div className="pt-2 border-t border-slate-100 flex items-start gap-1.5 text-xs text-indigo-700 font-medium">
                              <span className="font-semibold text-slate-800 shrink-0">Action:</span>
                              <span>{item.suggestedAction}</span>
                            </div>
                          )}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </div>

              {/* 3. Personalized 4-Stage Learning Roadmap */}
              <div className="space-y-4 pt-4 border-t border-slate-200">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Personalized Learning Roadmap
                    </h3>
                    <p className="text-xs text-slate-500">
                      Sequential curriculum designed to close your specific gaps. Check off tasks as you complete them to track progress.
                    </p>
                  </div>

                  {/* Progress Tracker Bar */}
                  <div className="flex items-center gap-3 bg-white p-2.5 px-4 rounded-xl border border-slate-200 shadow-2xs">
                    <span className="text-xs font-semibold text-slate-700">
                      {completedItemIds.length} of {totalRoadmapItems} tasks completed ({currentProgressPercent}%)
                    </span>
                    <div className="w-24">
                      <ProgressBar value={currentProgressPercent} color="indigo" size="sm" />
                    </div>
                  </div>
                </div>

                {/* Stages List */}
                <div className="space-y-5">
                  {activeResult.roadmapStages.map((stage) => {
                    return (
                      <Card
                        key={stage.stageNumber}
                        className="p-5 sm:p-6 border-slate-200/90 shadow-2xs space-y-4"
                      >
                        {/* Stage Header */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 font-bold flex items-center justify-center shrink-0">
                              {stage.stageNumber}
                            </div>
                            <div>
                              <h4 className="text-sm font-bold text-slate-900">{stage.title}</h4>
                              <p className="text-xs text-slate-500">{stage.description}</p>
                            </div>
                          </div>
                          <span className="text-xs text-slate-500 flex items-center gap-1 shrink-0">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            <span>Estimated Duration: {stage.estimatedDuration}</span>
                          </span>
                        </div>

                        {/* Stage Items */}
                        <div className="space-y-3.5">
                          {stage.items.map((item) => {
                            const isDone = completedItemIds.includes(item.id);

                            return (
                              <div
                                key={item.id}
                                className={`p-4 rounded-xl border transition-all ${
                                  isDone
                                    ? 'bg-emerald-50/30 border-emerald-200'
                                    : 'bg-white border-slate-200 hover:border-slate-300'
                                }`}
                              >
                                <div className="space-y-3">
                                  {/* Item Title & Checkbox */}
                                  <div className="flex items-start justify-between gap-3">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleItemProgress(item.id)}
                                      className="flex items-start gap-2.5 text-left group"
                                    >
                                      {isDone ? (
                                        <CheckSquare className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                                      ) : (
                                        <Square className="w-5 h-5 text-slate-400 group-hover:text-slate-600 shrink-0 mt-0.5" />
                                      )}
                                      <div>
                                        <h5
                                          className={`text-sm font-bold ${
                                            isDone ? 'line-through text-slate-500' : 'text-slate-900'
                                          }`}
                                        >
                                          {item.skill}
                                        </h5>
                                        <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                                          <span>Est: {item.estimatedDuration}</span>
                                          <span>•</span>
                                          <Badge
                                            variant={
                                              item.priority === 'High'
                                                ? 'error'
                                                : item.priority === 'Medium'
                                                ? 'warning'
                                                : 'neutral'
                                            }
                                            size="sm"
                                          >
                                            {item.priority} Priority
                                          </Badge>
                                        </div>
                                      </div>
                                    </button>
                                  </div>

                                  {/* Key Objectives */}
                                  {item.keyObjectives && item.keyObjectives.length > 0 && (
                                    <div className="space-y-1">
                                      <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                        Learning Objectives:
                                      </span>
                                      <ul className="list-disc list-inside text-xs text-slate-600 space-y-0.5">
                                        {item.keyObjectives.map((obj, i) => (
                                          <li key={i}>{obj}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}

                                  {/* Practical Exercises */}
                                  {item.practicalExercises && item.practicalExercises.length > 0 && (
                                    <div className="space-y-1">
                                      <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                                        Practical Exercises:
                                      </span>
                                      <ul className="list-disc list-inside text-xs text-slate-600 space-y-0.5">
                                        {item.practicalExercises.map((ex, i) => (
                                          <li key={i}>{ex}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}

                                  {/* Project Task Banner */}
                                  {item.projectTask && (
                                    <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-100 flex items-start gap-2.5">
                                      <Code className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                                      <div className="text-xs">
                                        <span className="font-bold text-indigo-950 mr-1">
                                          Portfolio Project:
                                        </span>
                                        <span className="text-indigo-900">{item.projectTask}</span>
                                      </div>
                                    </div>
                                  )}

                                  {/* Completion Criteria */}
                                  {item.completionCriteria && (
                                    <p className="text-xs text-slate-500">
                                      <span className="font-semibold text-slate-700">Completion Criterion: </span>
                                      {item.completionCriteria}
                                    </p>
                                  )}

                                  {/* Free Authoritative Resources */}
                                  {item.resources && item.resources.length > 0 && (
                                    <div className="pt-2 border-t border-slate-100 space-y-1.5">
                                      <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                        Free Authoritative Resources:
                                      </span>
                                      <div className="flex flex-wrap gap-2">
                                        {item.resources.map((res, i) => {
                                          const safeResourceUrl = sanitizeExternalUrl(res.url);
                                          if (!safeResourceUrl) {
                                            return (
                                              <span
                                                key={i}
                                                className="inline-flex items-center gap-1.5 text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md"
                                              >
                                                <span className="font-semibold">{res.title}</span>
                                                <span className="text-[10px] text-slate-500 font-normal">
                                                  ({res.type})
                                                </span>
                                              </span>
                                            );
                                          }
                                          return (
                                            <a
                                              key={i}
                                              href={safeResourceUrl}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="inline-flex items-center gap-1.5 text-xs bg-slate-100 hover:bg-slate-200 text-slate-800 px-2.5 py-1 rounded-md transition-colors"
                                            >
                                              <span className="font-semibold">{res.title}</span>
                                              <span className="text-[10px] text-slate-500 font-normal">
                                                ({res.type})
                                              </span>
                                              <ExternalLink className="w-3 h-3 text-slate-400" />
                                            </a>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </Card>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: SAVED ROADMAPS LIBRARY */}
      {/* ========================================================================= */}
      {activeTab === 'saved' && (
        <div className="space-y-4">
          {/* Search Header */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                placeholder="Search saved roadmaps by role or resume..."
                value={savedSearchTerm}
                onChange={(e) => setSavedSearchTerm(e.target.value)}
                className="pl-9 text-xs h-9"
              />
            </div>
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Compass className="w-3.5 h-3.5" />}
              onClick={() => setActiveTab('analyze')}
            >
              Create New Roadmap
            </Button>
          </div>

          {/* Roadmaps Grid */}
          {loadingSaved ? (
            <div className="py-12 text-center">
              <LoadingIndicator size="sm" text="Loading saved roadmaps..." />
            </div>
          ) : filteredSavedRoadmaps.length === 0 ? (
            <div className="p-10 border-2 border-dashed border-slate-200 rounded-xl text-center space-y-3 bg-slate-50/50">
              <div className="w-10 h-10 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                <BookOpen className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-800">No roadmaps saved yet</h4>
                <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                  Run a skill gap analysis for any target role and click &quot;Save Roadmap to Library&quot; to track your progress here.
                </p>
              </div>
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Compass className="w-3.5 h-3.5" />}
                onClick={() => setActiveTab('analyze')}
              >
                Analyze First Role
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredSavedRoadmaps.map((roadmap) => {
                const totalItems = (roadmap.roadmapStages || []).reduce(
                  (acc, s) => acc + (s.items || []).length,
                  0
                );
                const completedCount = (roadmap.completedItemIds || []).length;
                const progressPct = totalItems > 0 ? Math.round((completedCount / totalItems) * 100) : 0;

                return (
                  <Card
                    key={roadmap.id}
                    className="p-5 flex flex-col justify-between hover:border-slate-300 transition-all space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-base font-bold text-slate-900">{roadmap.targetRole}</h4>
                          <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                            <FileText className="w-3.5 h-3.5 text-slate-400" />
                            <span>{roadmap.resumeFileName || 'Resume'}</span>
                          </p>
                        </div>
                        <Badge
                          variant={
                            roadmap.readiness.readinessScore >= 80
                              ? 'success'
                              : roadmap.readiness.readinessScore >= 60
                              ? 'indigo'
                              : 'warning'
                          }
                          size="sm"
                        >
                          {roadmap.readiness.readinessScore}% Match
                        </Badge>
                      </div>

                      {/* Distribution Mini Pills */}
                      <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <Check className="w-3 h-3 shrink-0" />
                          {roadmap.readiness.matchedSkillsCount} Matched
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <Zap className="w-3 h-3 shrink-0" />
                          {roadmap.readiness.partialSkillsCount} Partial
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                          <X className="w-3 h-3 shrink-0" />
                          {roadmap.readiness.missingSkillsCount} Gaps
                        </span>
                      </div>

                      {/* Progress Bar */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>Roadmap Progress</span>
                          <span className="font-semibold text-slate-800">
                            {completedCount} / {totalItems} completed ({progressPct}%)
                          </span>
                        </div>
                        <ProgressBar value={progressPct} color="indigo" size="sm" />
                      </div>

                      <div className="flex items-center text-[11px] text-slate-400 gap-1 pt-1">
                        <Calendar className="w-3 h-3 shrink-0" />
                        <span>Saved {formatDate(roadmap.createdAt)}</span>
                      </div>
                    </div>

                    {/* Card Actions */}
                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100">
                      <Button
                        variant="primary"
                        size="xs"
                        leftIcon={<Compass className="w-3.5 h-3.5" />}
                        onClick={() => handleOpenSavedRoadmap(roadmap)}
                      >
                        Open & Track
                      </Button>

                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="xs"
                          leftIcon={<Download className="w-3.5 h-3.5" />}
                          onClick={() => downloadRoadmapMarkdown(roadmap)}
                        >
                          Export (.md)
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                          leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                          onClick={() => setRoadmapToDelete(roadmap)}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {/* Delete Confirmation Modal */}
          {roadmapToDelete && (
            <Modal
              isOpen={!!roadmapToDelete}
              onClose={() => setRoadmapToDelete(null)}
              title="Delete Saved Roadmap?"
              description="Are you sure you want to delete this learning roadmap? Your saved task progress will be removed."
              footer={
                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRoadmapToDelete(null)}
                    disabled={isDeleting}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    className="bg-rose-600 hover:bg-rose-700 text-white"
                    onClick={handleConfirmDelete}
                    disabled={isDeleting}
                  >
                    {isDeleting ? 'Deleting...' : 'Delete Roadmap'}
                  </Button>
                </div>
              }
            >
              <div className="p-3 bg-slate-50 rounded-lg text-xs text-slate-700">
                <p className="font-semibold text-slate-900">{roadmapToDelete.targetRole}</p>
                <p className="text-slate-500">Based on {roadmapToDelete.resumeFileName}</p>
              </div>
            </Modal>
          )}
        </div>
      )}
    </div>
  );
};

export default SkillGapPage;
