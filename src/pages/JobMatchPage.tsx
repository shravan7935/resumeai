import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Briefcase,
  Search,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Plus,
  ArrowLeft,
  Trash2,
  FileText,
  Check,
  TrendingUp,
  Target,
  Award,
  BookOpen,
  ListChecks,
  AlertTriangle,
  UploadCloud,
  Mail,
  RotateCcw,
  Lightbulb,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { Textarea } from '../components/ui/Textarea';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { useToast } from '../hooks/useToast';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../lib/utils';
import { Resume, JobMatchResult, SavedCoverLetter } from '../types';
import {
  getUserResumes,
  resolveResumeText,
  deleteResume,
  ResumeAccessError,
} from '../services/resumeService';
import {
  matchJobWithGemini,
  createJobMatch,
  getUserJobMatches,
  getJobMatch,
  deleteJobMatch,
  JobMatchError,
} from '../services/jobMatchService';
import { getLocalJobMatches } from '../lib/storage/localStore';
import { CoverLetterGeneratorModal } from '../components/coverLetter/CoverLetterGeneratorModal';
import { SavedCoverLettersList } from '../components/coverLetter/SavedCoverLettersList';

export const JobMatchPage: React.FC = () => {
  const { id: urlMatchId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const { currentUser, loading: isAuthLoading } = useAuth();
  const { toast } = useToast();

  // State: Resumes and Past Matches
  const [resumes, setResumes] = useState<Resume[]>([]);
  const [savedMatches, setSavedMatches] = useState<JobMatchResult[]>([]);
  const [resumeLoadStatus, setResumeLoadStatus] = useState<'loading' | 'success' | 'empty' | 'error'>('loading');
  const [resumeFetchError, setResumeFetchError] = useState<string | null>(null);
  const [isRetryingResumes, setIsRetryingResumes] = useState<boolean>(false);
  const [isLoadingMatches, setIsLoadingMatches] = useState<boolean>(true);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);

  // State: Form Inputs
  const [selectedResumeId, setSelectedResumeId] = useState<string>('');
  const [jobTitle, setJobTitle] = useState<string>('');
  const [jobDescription, setJobDescription] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  // State: Execution & Active Match
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [activeMatch, setActiveMatch] = useState<JobMatchResult | null>(null);
  const [matchToDelete, setMatchToDelete] = useState<JobMatchResult | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [resumeToDelete, setResumeToDelete] = useState<Resume | null>(null);
  const [isDeletingResume, setIsDeletingResume] = useState<boolean>(false);

  // State: Search Filter for Saved Matches
  const [searchTerm, setSearchTerm] = useState<string>('');

  // State: Custom Match Modal
  const [isCustomMatchOpen, setIsCustomMatchOpen] = useState<boolean>(false);
  const [modalResumeId, setModalResumeId] = useState<string>('');
  const [modalJobTitle, setModalJobTitle] = useState<string>('');
  const [modalJobDesc, setModalJobDesc] = useState<string>('');

  // State: Tailored Cover Letter Generator & Saved Letters Tab
  const [isCoverLetterModalOpen, setIsCoverLetterModalOpen] = useState<boolean>(false);
  const [coverLetterContext, setCoverLetterContext] = useState<{
    resumeId?: string;
    jobMatchId?: string;
    targetRole?: string;
    jobDescription?: string;
    companyName?: string;
  }>({});
  const [activeTab, setActiveTab] = useState<'matches' | 'coverLetters'>('matches');
  const [coverLetterRefreshKey, setCoverLetterRefreshKey] = useState<number>(0);

  const currentUid = currentUser?.uid;

  // 1. Decoupled Data Loader with Timeout & Resilient Recovery
  const loadData = useCallback(
    async (forceRefresh = false) => {
      // If Firebase Auth is still resolving, hold loading state
      if (isAuthLoading) {
        setResumeLoadStatus('loading');
        setIsLoadingData(true);
        setIsLoadingMatches(true);
        return;
      }

      // If user is not authenticated, gracefully transition to empty
      if (!currentUid) {
        setResumes([]);
        setSavedMatches([]);
        setSelectedResumeId('');
        setModalResumeId('');
        setResumeLoadStatus('empty');
        setResumeFetchError(null);
        setIsLoadingData(false);
        setIsLoadingMatches(false);
        return;
      }

      setResumeLoadStatus('loading');
      setIsLoadingData(true);
      setIsLoadingMatches(true);
      setResumeFetchError(null);

      try {
        // Fetch candidate resumes and optional past matches in parallel without letting
        // match query failure block resume selection cards
        const [resumesResult, matchesResult] = await Promise.allSettled([
          getUserResumes(false, {
            userId: currentUid,
            timeoutMs: 3500,
            forceRefresh,
            throwOnError: true,
          }),
          getUserJobMatches(20, { timeoutMs: 3500 }),
        ]);

        // Process required candidate resumes
        if (resumesResult.status === 'fulfilled') {
          const fetchedResumes = resumesResult.value;
          setResumes(fetchedResumes);
          setResumeFetchError(null);

          if (fetchedResumes.length > 0) {
            setResumeLoadStatus('success');
            setSelectedResumeId((prev) =>
              fetchedResumes.some((r) => r.id === prev) ? prev : fetchedResumes[0].id
            );
            setModalResumeId((prev) =>
              fetchedResumes.some((r) => r.id === prev) ? prev : fetchedResumes[0].id
            );
            setJobTitle((prev) => prev || fetchedResumes[0].targetRole || '');
          } else {
            setResumeLoadStatus('empty');
            setSelectedResumeId('');
            setModalResumeId('');
          }
        } else {
          const errMsg =
            resumesResult.reason instanceof Error
              ? resumesResult.reason.message
              : 'Failed to load stored resumes. Please check your connection and retry.';
          setResumeFetchError(errMsg);
          setResumeLoadStatus('error');
        }

        // Process optional saved matches
        if (matchesResult.status === 'fulfilled') {
          const fetchedMatches = matchesResult.value;
          setSavedMatches(fetchedMatches);

          // If URL contains a match ID, load that specific match
          if (urlMatchId) {
            const matchFromList = fetchedMatches.find((m) => m.id === urlMatchId);
            if (matchFromList) {
              setActiveMatch(matchFromList);
            } else {
              try {
                const specificMatch = await getJobMatch(urlMatchId);
                if (specificMatch) {
                  setActiveMatch(specificMatch);
                }
              } catch (matchErr) {
                console.warn('Could not load specific URL match:', matchErr);
              }
            }
          }
        } else {
          console.warn('Past job matches fetch failed (optional data source):', matchesResult.reason);
          setSavedMatches(getLocalJobMatches(currentUid));
        }
      } catch (err) {
        console.error('Unexpected error in loadData:', err);
        setResumeFetchError(
          err instanceof Error ? err.message : 'An unexpected error occurred while loading resumes.'
        );
        setResumeLoadStatus('error');
      } finally {
        setIsLoadingData(false);
        setIsLoadingMatches(false);
        setIsRetryingResumes(false);
      }
    },
    [currentUid, isAuthLoading, urlMatchId]
  );

  // Trigger initial fetch when auth settles or active user changes
  useEffect(() => {
    // When switching accounts, clear state of prior user
    setSelectedResumeId('');
    setModalResumeId('');
    setActiveMatch(null);

    loadData();
  }, [currentUid, isAuthLoading, urlMatchId, loadData]);

  // Actionable retry handler preventing overlapping requests
  const handleRetryResumes = async () => {
    if (isRetryingResumes) return;
    setIsRetryingResumes(true);
    await loadData(true);
  };

  // Handle selected resume change
  const handleResumeSelect = (resumeId: string) => {
    setSelectedResumeId(resumeId);
    setValidationError(null);
    const resume = resumes.find((r) => r.id === resumeId);
    if (resume && resume.targetRole && !jobTitle) {
      setJobTitle(resume.targetRole);
    }
  };

  // Run AI Job Match Analysis
  const handleRunMatch = async (
    targetResumeId: string,
    targetRoleText: string,
    jdText: string
  ) => {
    setValidationError(null);

    if (!currentUser) {
      toast.error('Authentication Required', 'Please sign in to analyze job matches.');
      return;
    }

    if (!targetResumeId) {
      setValidationError('Please select a resume to compare against.');
      toast.error('Missing Resume', 'Please select a resume.');
      return;
    }

    const trimmedJd = jdText.trim();
    if (!trimmedJd) {
      setValidationError('Please enter a job description.');
      toast.error('Missing Input', 'Please enter a job description.');
      return;
    }

    if (trimmedJd.length > 10000) {
      setValidationError('Job description is too long. Maximum allowed is 10,000 characters.');
      toast.error('Input Too Large', 'Job description is too long. Please shorten it.');
      return;
    }

    const selectedResume = resumes.find((r) => r.id === targetResumeId);
    if (!selectedResume) {
      setValidationError('Unable to find selected resume. Please select a valid resume.');
      return;
    }

    setIsAnalyzing(true);

    try {
      // 1. Retrieve genuine resume text
      const resumeText = await resolveResumeText(selectedResume);

      if (!resumeText || resumeText.length < 20) {
        throw new ResumeAccessError(
          'The resume does not contain enough readable text (minimum 20 characters required).',
          'INSUFFICIENT_TEXT'
        );
      }

      // 2. Call server-side Gemini endpoint
      const matchResult = await matchJobWithGemini({
        resumeId: targetResumeId,
        resumeFileName: selectedResume.fileName,
        targetRole: targetRoleText || selectedResume.targetRole || 'Target Role',
        jobDescription: trimmedJd,
        resumeText,
      });

      // 3. Persist to Firestore
      const savedResult = await createJobMatch({
        resumeId: matchResult.resumeId,
        resumeFileName: matchResult.resumeFileName,
        targetRole: matchResult.targetRole,
        jobDescription: matchResult.jobDescription,
        matchScore: matchResult.matchScore,
        summary: matchResult.summary,
        matchingSkills: matchResult.matchingSkills,
        missingSkills: matchResult.missingSkills,
        keywordMatch: matchResult.keywordMatch,
        experienceMatch: matchResult.experienceMatch,
        responsibilityMatch: matchResult.responsibilityMatch,
        educationMatch: matchResult.educationMatch,
        recommendations: matchResult.recommendations,
        readinessLevel: matchResult.readinessLevel,
        readinessSummary: matchResult.readinessSummary,
      });

      // 4. Update UI State
      setActiveMatch(savedResult);
      setSavedMatches((prev) => [savedResult, ...prev]);
      setIsCustomMatchOpen(false);
      setModalJobTitle('');
      setModalJobDesc('');

      toast.success(
        'Match Completed',
        `Evaluated ${matchResult.matchScore}% compatibility score.`
      );
    } catch (err: unknown) {
      console.error('Job match execution error:', err);
      let errorMessage = 'Unable to analyze this job right now. Please try again.';
      if (err instanceof ResumeAccessError) {
        errorMessage = err.message;
      } else if (err instanceof JobMatchError) {
        errorMessage = err.message;
      } else if (err instanceof Error) {
        errorMessage = err.message;
      }
      setValidationError(errorMessage);
      toast.error('Analysis Failed', errorMessage);
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Delete Job Match Record
  const handleConfirmDelete = async () => {
    if (!matchToDelete || !matchToDelete.id) return;

    setIsDeleting(true);
    try {
      await deleteJobMatch(matchToDelete.id);
      setSavedMatches((prev) => prev.filter((m) => m.id !== matchToDelete.id));

      if (activeMatch?.id === matchToDelete.id) {
        setActiveMatch(null);
        navigate('/job-match');
      }

      toast.success('Deleted', 'Job match record has been removed.');
    } catch (err) {
      console.error('Failed to delete job match:', err);
      toast.error('Error', 'Failed to delete job match record.');
    } finally {
      setIsDeleting(false);
      setMatchToDelete(null);
    }
  };

  // Delete Saved Resume Record
  const handleConfirmDeleteResume = async () => {
    if (!resumeToDelete || !resumeToDelete.id) return;
    const targetResume = resumeToDelete;
    const previousResumes = resumes;
    const remaining = resumes.filter((r) => r.id !== targetResume.id);

    // Optimistically update library UI immediately for snappy UX
    setIsDeletingResume(true);
    setResumes(remaining);
    if (selectedResumeId === targetResume.id) {
      setSelectedResumeId(remaining.length > 0 ? remaining[0].id : '');
    }
    if (modalResumeId === targetResume.id) {
      setModalResumeId(remaining.length > 0 ? remaining[0].id : '');
    }
    setResumeToDelete(null);

    try {
      await deleteResume(targetResume.id);
      toast.success('Resume removed', `${targetResume.fileName} has been deleted from your saved resumes.`);
    } catch (err) {
      setResumes(previousResumes);
      const msg = err instanceof Error ? err.message : 'Could not remove resume.';
      toast.error('Delete Failed', msg);
    } finally {
      setIsDeletingResume(false);
    }
  };

  // Filter saved job matches by search query
  const filteredSavedMatches = savedMatches.filter((match) => {
    if (!searchTerm.trim()) return true;
    const query = searchTerm.toLowerCase();
    return (
      (match.targetRole || '').toLowerCase().includes(query) ||
      match.resumeFileName.toLowerCase().includes(query) ||
      match.summary.toLowerCase().includes(query) ||
      match.matchingSkills.some((s) => s.skill.toLowerCase().includes(query))
    );
  });

  const getScoreBadgeVariant = (score: number) => {
    if (score >= 85) return 'success';
    if (score >= 70) return 'primary';
    if (score >= 50) return 'warning';
    return 'danger';
  };

  const getReadinessVariant = (level: string) => {
    const l = (level || '').toLowerCase();
    if (l.includes('strong')) return 'success';
    if (l.includes('good')) return 'primary';
    if (l.includes('partial')) return 'warning';
    return 'danger';
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title="Job Match Engine"
        description="Compare your resume against any job description to see matching skills and gaps."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeMatch && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<ArrowLeft className="w-4 h-4" />}
                onClick={() => {
                  setActiveMatch(null);
                  navigate('/job-match');
                }}
              >
                Back to Engine
              </Button>
            )}
            <Button
              onClick={() => setIsCustomMatchOpen(true)}
              leftIcon={<Plus className="w-4 h-4" />}
              disabled={isAnalyzing || resumes.length === 0}
            >
              Match Custom Job Post
            </Button>
          </div>
        }
      />

      {/* Loading Overlay State during Active Analysis */}
      {isAnalyzing && (
        <Card className="p-10 border-indigo-100 bg-indigo-50/30">
          <div className="flex flex-col items-center justify-center text-center space-y-4 py-8 max-w-lg mx-auto">
            <LoadingIndicator size="xl" />
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-slate-900">
                Analyzing Job Compatibility...
              </h3>
              <p className="text-sm text-slate-600">
                Gemini is cross-referencing your resume credentials, skills, and
                experience against the target job requirements.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium text-indigo-700 bg-indigo-100/60 px-3 py-1.5 rounded-full">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Verifying keyword density and responsibility matches</span>
            </div>
          </div>
        </Card>
      )}

      {/* ========================================================================= */}
      {/* ACTIVE MATCH REPORT VIEW */}
      {/* ========================================================================= */}
      {!isAnalyzing && activeMatch && (
        <div className="space-y-6">
          {/* Top Score Banner Card */}
          <Card className="p-6 border-slate-200">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Match Assessment
                  </span>
                  <Badge variant={getReadinessVariant(activeMatch.readinessLevel)} size="sm">
                    {activeMatch.readinessLevel}
                  </Badge>
                  <span className="text-xs text-slate-400">•</span>
                  <span className="text-xs text-slate-600 font-medium flex items-center gap-1">
                    <FileText className="w-3.5 h-3.5 text-slate-400" />
                    {activeMatch.resumeFileName}
                  </span>
                </div>
                <h2 className="text-2xl font-bold text-slate-900 leading-tight">
                  {activeMatch.targetRole || 'Target Position'}
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  {activeMatch.readinessSummary || activeMatch.summary}
                </p>
              </div>

              {/* Match Score Display */}
              <div className="flex items-center gap-4 shrink-0 bg-slate-50 border border-slate-100 p-4 rounded-xl">
                <div className="text-center">
                  <div className="flex items-baseline justify-center">
                    <span className="text-4xl font-extrabold text-indigo-600">
                      {activeMatch.matchScore}
                    </span>
                    <span className="text-lg font-bold text-slate-400">%</span>
                  </div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Match Score
                  </span>
                </div>
                <div className="h-10 w-px bg-slate-200" />
                <div className="text-center">
                  <Badge variant={getScoreBadgeVariant(activeMatch.matchScore)} size="md">
                    {activeMatch.matchScore >= 80 ? 'High Fit' : activeMatch.matchScore >= 60 ? 'Moderate Fit' : 'Skill Gap'}
                  </Badge>
                </div>
              </div>
            </div>

            {/* Quick Actions Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-5 mt-5 border-t border-slate-100">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  Evaluated{' '}
                  {activeMatch.createdAt
                    ? formatDate(
                        typeof activeMatch.createdAt === 'object' && 'toMillis' in activeMatch.createdAt
                          ? (activeMatch.createdAt as { toMillis: () => number }).toMillis()
                          : String(activeMatch.createdAt)
                      )
                    : 'Recently'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Mail className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setCoverLetterContext({
                      resumeId: activeMatch.resumeId,
                      jobMatchId: activeMatch.id,
                      targetRole: activeMatch.targetRole || '',
                      jobDescription: activeMatch.jobDescription,
                    });
                    setIsCoverLetterModalOpen(true);
                  }}
                >
                  Generate Cover Letter
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                  onClick={() => {
                    setActiveMatch(null);
                    setJobDescription(activeMatch.jobDescription);
                    setJobTitle(activeMatch.targetRole || '');
                    setSelectedResumeId(activeMatch.resumeId);
                  }}
                >
                  Edit & Re-match
                </Button>
                {activeMatch.id && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                    leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                    onClick={() => setMatchToDelete(activeMatch)}
                  >
                    Delete Report
                  </Button>
                )}
              </div>
            </div>
          </Card>

          {/* Tailored Cover Letter Callout Card */}
          <div className="p-4 rounded-xl border border-slate-200/90 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-sky-50 text-sky-600 border border-sky-200/70 shrink-0">
                <Mail className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Generate Tailored Cover Letter
                </h4>
                <p className="text-xs text-slate-600 mt-0.5 max-w-xl">
                  Transform this {activeMatch.matchScore}% job match into an executive single-page cover letter connecting your verified resume achievements with zero robotic clichés.
                </p>
              </div>
            </div>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<FileText className="w-3.5 h-3.5" />}
              onClick={() => {
                setCoverLetterContext({
                  resumeId: activeMatch.resumeId,
                  jobMatchId: activeMatch.id,
                  targetRole: activeMatch.targetRole || '',
                  jobDescription: activeMatch.jobDescription,
                });
                setIsCoverLetterModalOpen(true);
              }}
              className="shrink-0"
            >
              Generate Letter
            </Button>
          </div>

          {/* Executive Summary Card */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                <Target className="w-4 h-4 text-indigo-600" />
                AI Match Synthesis
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-slate-700 leading-relaxed">
                {activeMatch.summary}
              </p>
            </CardContent>
          </Card>

          {/* Matching Skills & Missing Skills Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Matching Skills */}
            <Card className="flex flex-col">
              <CardHeader className="pb-3 border-b border-slate-100">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base flex items-center gap-2 text-emerald-800">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Matching Skills ({activeMatch.matchingSkills.length})
                  </CardTitle>
                  <Badge variant="success" size="sm">
                    Verified from Resume
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-4 flex-1 space-y-3">
                {activeMatch.matchingSkills.length === 0 ? (
                  <p className="text-xs text-slate-500 italic">
                    No exact matching skills detected from the job description.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {activeMatch.matchingSkills.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg border border-emerald-100 bg-emerald-50/40 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            {item.skill}
                          </span>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 bg-emerald-100/70 px-1.5 py-0.5 rounded">
                            {item.importance} Priority
                          </span>
                        </div>
                        {item.evidence && (
                          <p className="text-xs text-emerald-800/90 pl-5">
                            "{item.evidence}"
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Missing Skills */}
            <Card className="flex flex-col">
              <CardHeader className="pb-3 border-b border-slate-100">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base flex items-center gap-2 text-rose-800">
                    <AlertCircle className="w-4 h-4 text-rose-600" />
                    Missing or Unverified Skills ({activeMatch.missingSkills.length})
                  </CardTitle>
                  <Badge variant="danger" size="sm">
                    Job Requirements Gap
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="pt-4 flex-1 space-y-3">
                {activeMatch.missingSkills.length === 0 ? (
                  <p className="text-xs text-emerald-600 font-medium">
                    Outstanding! Your resume covers all core required skills.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {activeMatch.missingSkills.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg border border-rose-100 bg-rose-50/40 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                            {item.skill}
                          </span>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-rose-700 bg-rose-100/70 px-1.5 py-0.5 rounded">
                            {item.importance} Priority
                          </span>
                        </div>
                        {item.reason && (
                          <p className="text-xs text-rose-800/90 pl-5">
                            {item.reason}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Keyword Match & Experience Breakdown Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Keyword Density Analysis */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                  <ListChecks className="w-4 h-4 text-indigo-600" />
                  Target Keyword Density
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <p className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Matched Keywords (
                    {activeMatch.keywordMatch?.matchedKeywords?.length || 0})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {activeMatch.keywordMatch?.matchedKeywords?.map((kw, i) => (
                      <span
                        key={i}
                        className="text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200/60 px-2.5 py-1 rounded-md flex items-center gap-1"
                      >
                        <Check className="w-3 h-3 text-indigo-600" />
                        {kw.keyword}
                      </span>
                    ))}
                  </div>
                </div>

                {activeMatch.keywordMatch?.missingKeywords &&
                  activeMatch.keywordMatch.missingKeywords.length > 0 && (
                    <div className="pt-3 border-t border-slate-100">
                      <p className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                        Missing ATS Keywords (
                        {activeMatch.keywordMatch.missingKeywords.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {activeMatch.keywordMatch.missingKeywords.map((kw, i) => (
                          <span
                            key={i}
                            className="text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200/60 px-2.5 py-1 rounded-md flex items-center gap-1"
                          >
                            <AlertCircle className="w-3 h-3 text-amber-600" />
                            {kw.keyword}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
              </CardContent>
            </Card>

            {/* Experience Alignment & Assessment */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                  <TrendingUp className="w-4 h-4 text-indigo-600" />
                  Experience Alignment
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase text-slate-500">
                    Seniority & Scope Fit
                  </span>
                  <span className="text-sm font-bold text-indigo-600">
                    {activeMatch.experienceMatch?.score || activeMatch.matchScore}%
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 rounded-full transition-all duration-500"
                    style={{
                      width: `${activeMatch.experienceMatch?.score || activeMatch.matchScore}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100">
                  {activeMatch.experienceMatch?.assessment ||
                    'Candidate experience evaluated against requirements.'}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Responsibility Alignment & Education Alignment */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Responsibilities */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                  <Award className="w-4 h-4 text-indigo-600" />
                  Responsibility Alignment
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {activeMatch.responsibilityMatch?.matched?.map((r, i) => (
                  <div key={i} className="text-xs space-y-0.5">
                    <p className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      {r.responsibility}
                    </p>
                    <p className="text-slate-600 pl-5">{r.assessment}</p>
                  </div>
                ))}
                {activeMatch.responsibilityMatch?.gaps?.map((r, i) => (
                  <div key={i} className="text-xs space-y-0.5 pt-1">
                    <p className="font-semibold text-rose-800 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      {r.responsibility}
                    </p>
                    <p className="text-slate-600 pl-5">{r.assessment}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            {/* Education & Qualifications */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                  <BookOpen className="w-4 h-4 text-indigo-600" />
                  Education & Background
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-slate-700 leading-relaxed">
                  {activeMatch.educationMatch?.assessment ||
                    'Academic credentials align with standard role expectations.'}
                </p>
                {activeMatch.educationMatch?.gaps &&
                  activeMatch.educationMatch.gaps.length > 0 && (
                    <div className="pt-2 border-t border-slate-100">
                      <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                        Notes & Gaps
                      </p>
                      <ul className="list-disc list-inside text-xs text-slate-600 space-y-0.5">
                        {activeMatch.educationMatch.gaps.map((g, idx) => (
                          <li key={idx}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  )}
              </CardContent>
            </Card>
          </div>

          {/* Actionable Recommendations */}
          {activeMatch.recommendations && activeMatch.recommendations.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2 text-slate-900">
                  <Sparkles className="w-4 h-4 text-indigo-600" />
                  Targeted Resume Tailoring Recommendations
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {activeMatch.recommendations.map((rec, i) => (
                    <div
                      key={i}
                      className="p-4 rounded-xl border border-slate-200/80 bg-slate-50/50 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-xs font-bold text-slate-900">
                          {rec.title}
                        </h4>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-semibold text-slate-600 bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                            {rec.category}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              rec.impact.toLowerCase() === 'high'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-indigo-100 text-indigo-700'
                            }`}
                          >
                            {rec.impact} Impact
                          </span>
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {rec.description}
                      </p>
                      {rec.suggestedAction && (
                        <div className="pt-2 border-t border-slate-200/60">
                          <p className="text-[11px] font-medium text-indigo-700 flex items-start gap-1.5">
                            <Lightbulb className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
                            <span>Action: {rec.suggestedAction}</span>
                          </p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Bottom Back Button */}
          <div className="flex justify-center pt-4">
            <Button
              variant="outline"
              onClick={() => {
                setActiveMatch(null);
                navigate('/job-match');
              }}
              leftIcon={<ArrowLeft className="w-4 h-4" />}
            >
              Analyze Another Job Posting
            </Button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MATCH GENERATOR FORM & SAVED MATCHES DIRECTORY */}
      {/* ========================================================================= */}
      {!isAnalyzing && !activeMatch && (
        <div className="space-y-8">
          {/* Main Job Match Generator Card */}
          <Card className="p-6 border-slate-200 shadow-sm">
            <div className="space-y-5">
              <div className="border-b border-slate-100 pb-4">
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Briefcase className="w-5 h-5 text-indigo-600" />
                  Evaluate Resume vs. Target Job Posting
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Select one of your uploaded resumes and paste the target job description to compute a full AI compatibility audit.
                </p>
              </div>

              {/* Validation Alert */}
              {validationError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-center gap-2.5 text-xs text-rose-700">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{validationError}</span>
                </div>
              )}

              {/* 1. Resume Selector */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  1. Select Candidate Resume
                </label>
                {resumeLoadStatus === 'loading' ? (
                  <LoadingIndicator size="sm" text="Loading stored resumes..." />
                ) : resumeLoadStatus === 'error' ? (
                  <div className="p-4 border border-rose-200 bg-rose-50/70 rounded-xl space-y-3">
                    <div className="flex items-start gap-2.5 text-xs text-rose-700">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-semibold text-rose-800">Unable to load stored resumes</p>
                        <p className="text-slate-600 leading-relaxed">
                          {resumeFetchError || 'A network error occurred while retrieving your resumes.'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={handleRetryResumes}
                        disabled={isRetryingResumes}
                        className="text-xs border-rose-300 hover:bg-rose-100 text-rose-800"
                      >
                        <RotateCcw className={`w-3.5 h-3.5 mr-1.5 ${isRetryingResumes ? 'animate-spin' : ''}`} />
                        {isRetryingResumes ? 'Retrying...' : 'Retry'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => navigate('/analyze')}
                        className="text-xs text-slate-600 hover:text-slate-900"
                      >
                        <UploadCloud className="w-3.5 h-3.5 mr-1.5" />
                        Upload New Resume
                      </Button>
                    </div>
                  </div>
                ) : resumes.length === 0 ? (
                  <div className="p-4 border-2 border-dashed border-slate-200 rounded-xl text-center space-y-2 bg-slate-50/50">
                    <p className="text-xs text-slate-600">
                      No uploaded resumes found. Please upload a resume first to run job matching.
                    </p>
                    <Button
                      size="sm"
                      leftIcon={<UploadCloud className="w-4 h-4" />}
                      onClick={() => navigate('/analyze')}
                    >
                      Upload & Analyze Resume
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {resumes.map((resume) => {
                      const isSelected = resume.id === selectedResumeId;
                      const isLocalOnly = resume.id.startsWith('local-') || !resume.storageKey;
                      return (
                        <div
                          key={resume.id}
                          onClick={() => handleResumeSelect(resume.id)}
                          className={`cursor-pointer p-3 rounded-lg border transition-colors ${
                            isSelected
                              ? 'border-sky-600 bg-sky-50/40 ring-1 ring-sky-600/30'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText
                                className={`w-4 h-4 shrink-0 ${
                                  isSelected ? 'text-sky-600' : 'text-slate-400'
                                }`}
                              />
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {resume.fileName}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {isSelected && (
                                <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0" />
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setResumeToDelete(resume);
                                }}
                                className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                title="Remove this resume"
                                aria-label={`Delete ${resume.fileName}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="mt-2 text-[11px] text-slate-500 flex items-center justify-between gap-2">
                            <span className="truncate">{resume.targetRole || 'General Resume'}</span>
                            <span className="text-slate-400 shrink-0">
                              {formatDate(resume.createdAt)}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-400">
                            <span>{isLocalOnly ? 'Local Session' : 'Saved Upload'}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. Target Job Title (Optional) */}
              <div className="space-y-1">
                <Input
                  label="2. Target Job Title (Optional)"
                  placeholder="e.g. Senior Full-Stack Engineer, Lead Product Designer"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                />
              </div>

              {/* 3. Job Description Textarea */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                    3. Target Job Description / Requirements
                  </label>
                  <span
                    className={`text-[11px] font-medium ${
                      jobDescription.length > 10000
                        ? 'text-rose-600 font-bold'
                        : 'text-slate-400'
                    }`}
                  >
                    {jobDescription.length.toLocaleString()} / 10,000 chars
                  </span>
                </div>
                <Textarea
                  placeholder="Paste the full job posting requirements, key responsibilities, and qualifications text here..."
                  rows={6}
                  value={jobDescription}
                  onChange={(e) => {
                    setJobDescription(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  className="font-mono text-xs leading-relaxed"
                  required
                />
              </div>

              {/* Action Button */}
              <div className="pt-2 flex justify-end">
                <Button
                  size="lg"
                  rightIcon={<Sparkles className="w-4 h-4" />}
                  onClick={() => handleRunMatch(selectedResumeId, jobTitle, jobDescription)}
                  isLoading={isAnalyzing}
                  disabled={
                    isAnalyzing ||
                    resumeLoadStatus !== 'success' ||
                    resumes.length === 0 ||
                    !selectedResumeId ||
                    !jobDescription.trim() ||
                    jobDescription.length > 10000
                  }
                >
                  {isAnalyzing ? 'Analyzing Job Compatibility...' : 'Run Compatibility Diagnostics'}
                </Button>
              </div>
            </div>
          </Card>

          {/* Saved Job Matches & Cover Letters Directory */}
          <div className="space-y-4">
            {/* Tab Navigation */}
            <div className="flex items-center gap-4 sm:gap-6 border-b border-slate-200 overflow-x-auto scrollbar-none whitespace-nowrap pb-0.5">
              <button
                type="button"
                onClick={() => setActiveTab('matches')}
                className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
                  activeTab === 'matches'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Briefcase className="w-4 h-4" />
                <span>Evaluated Job Matches ({savedMatches.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('coverLetters')}
                className={`pb-3 text-sm font-bold border-b-2 transition-all flex items-center gap-2 shrink-0 ${
                  activeTab === 'coverLetters'
                    ? 'border-indigo-600 text-indigo-600'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Mail className="w-4 h-4" />
                <span>Saved Cover Letters</span>
              </button>
            </div>

            {/* If Saved Cover Letters Tab is active */}
            {activeTab === 'coverLetters' && (
              <SavedCoverLettersList
                onOpenGenerator={() => {
                  setCoverLetterContext({
                    resumeId: selectedResumeId || (resumes.length > 0 ? resumes[0].id : ''),
                    targetRole: jobTitle || '',
                    jobDescription: jobDescription || '',
                  });
                  setIsCoverLetterModalOpen(true);
                }}
                refreshKey={coverLetterRefreshKey}
              />
            )}

            {/* If Job Matches Tab is active */}
            {activeTab === 'matches' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Evaluated Job Matches ({savedMatches.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Previously computed compatibility reports and keyword audits
                    </p>
                  </div>

                  <div className="w-full sm:w-72">
                    <Input
                      placeholder="Search matching roles or technologies..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      leftIcon={<Search className="w-4 h-4" />}
                    />
                  </div>
                </div>

            {/* List / Grid of Saved Job Matches */}
            {isLoadingMatches ? (
              <div className="py-12 text-center">
                <LoadingIndicator size="md" text="Loading match reports..." />
              </div>
            ) : filteredSavedMatches.length === 0 ? (
              <Card className="p-8 text-center bg-slate-50/50 border-dashed border-slate-200">
                <p className="text-xs text-slate-500">
                  {searchTerm.trim()
                    ? 'No evaluated job matches matching your search.'
                    : 'No job matches evaluated yet. Paste a job description above to generate your first match report.'}
                </p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredSavedMatches.map((job) => (
                  <Card
                    key={job.id}
                    hoverEffect
                    className="p-5 flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-base font-bold text-slate-900 leading-snug">
                            {job.targetRole || 'Target Role'}
                          </h3>
                          <p className="text-xs font-medium text-slate-600 mt-0.5 flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5 text-slate-400" />
                            {job.resumeFileName}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <Badge
                            variant={getScoreBadgeVariant(job.matchScore)}
                            size="lg"
                          >
                            {job.matchScore}% Match
                          </Badge>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-y-1 gap-x-4 text-xs text-slate-500">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {job.createdAt
                            ? formatDate(
                                typeof job.createdAt === 'object' && 'toMillis' in job.createdAt
                                  ? (job.createdAt as { toMillis: () => number }).toMillis()
                                  : String(job.createdAt)
                              )
                            : 'Recently'}
                        </span>
                        <Badge variant={getReadinessVariant(job.readinessLevel)} size="sm">
                          {job.readinessLevel}
                        </Badge>
                      </div>

                      {/* Matching Skills Snippets */}
                      <div className="space-y-2 pt-2 border-t border-slate-100">
                        {job.matchingSkills && job.matchingSkills.length > 0 && (
                          <div>
                            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                              Matched Skills
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {job.matchingSkills.slice(0, 4).map((skillObj, i) => (
                                <span
                                  key={i}
                                  className="text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/60 px-2 py-0.5 rounded-md flex items-center gap-1"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  {skillObj.skill}
                                </span>
                              ))}
                              {job.matchingSkills.length > 4 && (
                                <span className="text-[11px] text-slate-400 self-center">
                                  +{job.matchingSkills.length - 4} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        {job.missingSkills && job.missingSkills.length > 0 && (
                          <div>
                            <p className="text-[11px] font-bold text-rose-500 uppercase tracking-wider mb-1">
                              Skill Gaps
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {job.missingSkills.slice(0, 3).map((skillObj, i) => (
                                <span
                                  key={i}
                                  className="text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200/60 px-2 py-0.5 rounded-md flex items-center gap-1"
                                >
                                  <AlertCircle className="w-3 h-3" />
                                  {skillObj.skill}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                        leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                        onClick={() => setMatchToDelete(job)}
                      >
                        Delete
                      </Button>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Mail className="w-3.5 h-3.5 text-indigo-600" />}
                          onClick={() => {
                            setCoverLetterContext({
                              resumeId: job.resumeId,
                              jobMatchId: job.id,
                              targetRole: job.targetRole,
                              jobDescription: job.jobDescription,
                            });
                            setIsCoverLetterModalOpen(true);
                          }}
                        >
                          Cover Letter
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setActiveMatch(job);
                            if (job.id) {
                              navigate(`/job-match/${job.id}`);
                            }
                          }}
                        >
                          View Match Report
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* CUSTOM MATCH MODAL */}
      {/* ========================================================================= */}
      <Modal
        isOpen={isCustomMatchOpen}
        onClose={() => setIsCustomMatchOpen(false)}
        title="Analyze Match for Custom Job Posting"
        description="Select a resume and paste any job posting to compute an instant Gemini AI compatibility score."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setIsCustomMatchOpen(false)}
              disabled={isAnalyzing}
            >
              Cancel
            </Button>
            <Button
              onClick={() =>
                handleRunMatch(modalResumeId, modalJobTitle, modalJobDesc)
              }
              isLoading={isAnalyzing}
              disabled={
                isAnalyzing ||
                !modalResumeId ||
                !modalJobDesc.trim() ||
                modalJobDesc.length > 10000
              }
              rightIcon={<Sparkles className="w-4 h-4" />}
            >
              {isAnalyzing ? 'Analyzing...' : 'Run Match Diagnostics'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {/* Resume Selection */}
          <div className="space-y-1">
            <label className="block text-xs font-semibold text-slate-700">
              Select Resume
            </label>
            {resumeLoadStatus === 'loading' ? (
              <p className="text-xs text-slate-500 py-2">Loading stored resumes...</p>
            ) : resumeLoadStatus === 'error' ? (
              <p className="text-xs text-rose-600 py-1 flex items-center justify-between">
                <span>Failed to load stored resumes.</span>
                <button
                  type="button"
                  onClick={handleRetryResumes}
                  className="font-bold underline text-indigo-600 hover:text-indigo-800"
                >
                  Retry
                </button>
              </p>
            ) : resumes.length === 0 ? (
              <p className="text-xs text-rose-600 py-1">
                No resumes uploaded yet. Please upload a resume first.
              </p>
            ) : (
              <select
                className="w-full text-xs rounded-lg border border-slate-300 p-2 text-slate-800 focus:border-indigo-500 focus:outline-none"
                value={modalResumeId}
                onChange={(e) => setModalResumeId(e.target.value)}
              >
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.fileName} ({r.targetRole || 'General'})
                  </option>
                ))}
              </select>
            )}
          </div>

          <Input
            label="Job Title (Optional)"
            placeholder="e.g. Senior Frontend Engineer"
            value={modalJobTitle}
            onChange={(e) => setModalJobTitle(e.target.value)}
          />

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                Job Description / Requirements
              </label>
              <span
                className={`text-[10px] ${
                  modalJobDesc.length > 10000 ? 'text-rose-600 font-bold' : 'text-slate-400'
                }`}
              >
                {modalJobDesc.length.toLocaleString()} / 10,000
              </span>
            </div>
            <Textarea
              placeholder="Paste the full job posting requirements text..."
              rows={6}
              value={modalJobDesc}
              onChange={(e) => setModalJobDesc(e.target.value)}
              required
            />
          </div>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* DELETE CONFIRMATION MODAL */}
      {/* ========================================================================= */}
      <Modal
        isOpen={!!matchToDelete}
        onClose={() => setMatchToDelete(null)}
        title="Delete Job Match Record?"
        description="Are you sure you want to delete this job match evaluation? This action will not affect your uploaded resume."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setMatchToDelete(null)}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
            >
              {isDeleting ? 'Deleting...' : 'Delete Record'}
            </Button>
          </>
        }
      >
        <p className="text-xs text-slate-600">
          This will permanently delete the compatibility score and keyword breakdown for{' '}
          <strong>{matchToDelete?.targetRole || 'this position'}</strong>.
        </p>
      </Modal>

      {/* ========================================================================= */}
      {/* DELETE RESUME CONFIRMATION MODAL */}
      {/* ========================================================================= */}
      <Modal
        isOpen={!!resumeToDelete}
        onClose={() => !isDeletingResume && setResumeToDelete(null)}
        title="Remove Saved Resume?"
        description="Remove this uploaded resume from your active library."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => setResumeToDelete(null)}
              disabled={isDeletingResume}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={handleConfirmDeleteResume}
              isLoading={isDeletingResume}
              disabled={isDeletingResume}
            >
              {isDeletingResume ? 'Removing...' : 'Remove Resume'}
            </Button>
          </>
        }
      >
        <p className="text-xs text-slate-600 leading-relaxed">
          Are you sure you want to remove <strong>{resumeToDelete?.fileName}</strong>
          {resumeToDelete?.targetRole ? ` (${resumeToDelete.targetRole})` : ''}? Past analysis reports will remain in your History.
        </p>
      </Modal>

      {/* ========================================================================= */}
      {/* TAILORED COVER LETTER MODAL */}
      {/* ========================================================================= */}
      <CoverLetterGeneratorModal
        isOpen={isCoverLetterModalOpen}
        onClose={() => setIsCoverLetterModalOpen(false)}
        resumes={resumes}
        initialResumeId={coverLetterContext.resumeId}
        initialJobMatchId={coverLetterContext.jobMatchId}
        initialTargetRole={coverLetterContext.targetRole}
        initialJobDescription={coverLetterContext.jobDescription}
        initialCompanyName={coverLetterContext.companyName}
        onLetterSaved={() => {
          setCoverLetterRefreshKey((k) => k + 1);
        }}
      />
    </div>
  );
};

export default JobMatchPage;
