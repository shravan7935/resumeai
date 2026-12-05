import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  CheckCircle2,
  Loader2,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card';
import { ProgressBar } from '../components/ui/ProgressBar';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { useAnalysis } from '../context/AnalysisContext';
import { useAuth } from '../context/AuthContext';
import { AnalysisInput, ResumeAnalysis, Analysis } from '../types';
import {
  AnalysisJobStage,
  AnalysisJobState,
  pollAnalysisJob,
  startAnalysisJob,
} from '../services/geminiService';
import { createAnalysis, updateAnalysis } from '../services/analysisService';
import { getResume, resolveResumeText } from '../services/resumeService';
import { saveLocalAnalysis } from '../lib/storage/localStore';
import { useToast } from '../hooks/useToast';

interface Step {
  id: number;
  label: string;
  desc: string;
  status: 'waiting' | 'in_progress' | 'completed';
}

interface StoredAnalysisSession {
  jobId?: string;
  resumeId?: string;
  previousAnalysisId?: string;
  resumeFileName: string;
  resumeFileType?: string;
  resumeFileSize?: string;
  targetRole: string;
  experienceLevel: string;
  jobDescription?: string;
  extractedText?: string;
  savedAnalysisId?: string;
}

const ACTIVE_JOB_STORAGE_KEY = 'resumeai_active_analysis_job';

function readStoredAnalysisSession(): StoredAnalysisSession | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_JOB_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAnalysisSession;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredAnalysisSession(session: StoredAnalysisSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
      return;
    }
    // Keep sessionStorage safely under quota by bounding stored text preview to 60KB
    const trimmedText =
      session.extractedText && session.extractedText.length > 60000
        ? session.extractedText.slice(0, 60000)
        : session.extractedText;
    sessionStorage.setItem(
      ACTIVE_JOB_STORAGE_KEY,
      JSON.stringify({ ...session, extractedText: trimmedText })
    );
  } catch {
    // Ignore storage quota or private-browsing failures
  }
}

function mapStageToStepIndex(stage: AnalysisJobStage): number {
  switch (stage) {
    case 'upload_validated':
    case 'extracting_text':
      return 0;
    case 'preprocessing':
      return 1;
    case 'ai_analysis':
      return 2;
    case 'validating_response':
      return 3;
    case 'saving_results':
    case 'completed':
      return 4;
    default:
      return 0;
  }
}

export const AnalyzingPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const { currentAnalysis, saveAnalysisResult } = useAnalysis();

  const locationState = location.state as AnalysisInput | null;
  const searchParams = new URLSearchParams(location.search);
  const urlJobId = searchParams.get('jobId')?.trim() || undefined;
  const storedSession = readStoredAnalysisSession();

  const initialFileName =
    locationState?.resumeFileName ||
    currentAnalysis?.resumeFileName ||
    storedSession?.resumeFileName ||
    'Uploaded Resume';

  const initialTargetRole =
    locationState?.targetRole ||
    currentAnalysis?.targetRole ||
    storedSession?.targetRole ||
    'Software Engineer';

  const initialExperienceLevel =
    locationState?.experienceLevel ||
    currentAnalysis?.experienceLevel ||
    storedSession?.experienceLevel ||
    'Fresher';

  const initialJobDescription =
    locationState?.jobDescription ??
    currentAnalysis?.jobDescription ??
    storedSession?.jobDescription ??
    '';

  const initialExtractedText =
    locationState?.extractedText ||
    currentAnalysis?.extractedText ||
    storedSession?.extractedText ||
    '';

  const [displayMeta, setDisplayMeta] = useState({
    fileName: initialFileName,
    targetRole: initialTargetRole,
    experienceLevel: initialExperienceLevel,
    hasJobDescription: Boolean(initialJobDescription && initialJobDescription.trim().length > 0),
  });

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [progress, setProgress] = useState(8);
  const [stageLabel, setStageLabel] = useState<string>('Preparing resume analysis pipeline...');
  const [isCompleted, setIsCompleted] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [completedAnalysis, setCompletedAnalysis] = useState<ResumeAnalysis | null>(null);

  const isMountedRef = useRef(true);
  const analysisAttemptedRef = useRef(false);
  const inFlightRef = useRef(false);
  const attemptCountRef = useRef(1);
  const pollAbortRef = useRef<AbortController | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [recoveredResumeId, setRecoveredResumeId] = useState<string | undefined>(
    storedSession?.resumeId
  );

  const canRetry = Boolean(
    initialExtractedText.trim().length >= 20 ||
      locationState?.resumeFile ||
      currentAnalysis?.resumeFile ||
      locationState?.resumeId ||
      currentAnalysis?.resumeId ||
      recoveredResumeId
  );

  const steps: Step[] = [
    {
      id: 1,
      label: 'Document Parsing & ATS OCR Scan',
      desc: 'Extracted text layout, headers, bullet structures, and contact sections.',
      status:
        currentStepIndex > 0
          ? 'completed'
          : currentStepIndex === 0
          ? 'in_progress'
          : 'waiting',
    },
    {
      id: 2,
      label: 'Keyword & Skill Matrix Extraction',
      desc: 'Identifying programming languages, frameworks, developer tools, and domain keywords...',
      status:
        currentStepIndex > 1
          ? 'completed'
          : currentStepIndex === 1
          ? 'in_progress'
          : 'waiting',
    },
    {
      id: 3,
      label: 'Job Match Benchmarking',
      desc: `Evaluating relevance score for target role: "${displayMeta.targetRole}" (${displayMeta.experienceLevel})...`,
      status:
        currentStepIndex > 2
          ? 'completed'
          : currentStepIndex === 2
          ? 'in_progress'
          : 'waiting',
    },
    {
      id: 4,
      label: 'Impact & Quantifiable Result Diagnostics',
      desc: 'Evaluating action verb potency and metric-driven bullet points...',
      status:
        currentStepIndex > 3
          ? 'completed'
          : currentStepIndex === 3
          ? 'in_progress'
          : 'waiting',
    },
    {
      id: 5,
      label: 'Synthesis & AI Recommendation Engine',
      desc: 'Generating structured scoring, ATS compliance breakdown, and career guidance...',
      status:
        currentStepIndex >= 4 && isCompleted
          ? 'completed'
          : currentStepIndex >= 4
          ? 'in_progress'
          : 'waiting',
    },
  ];

  const applyJobProgress = (job: AnalysisJobState) => {
    if (!isMountedRef.current) return;

    setDisplayMeta((prev) => ({
      fileName: job.fileName || prev.fileName,
      targetRole: job.targetRole || prev.targetRole,
      experienceLevel: job.experienceLevel || prev.experienceLevel,
      hasJobDescription:
        typeof job.jobDescriptionProvided === 'boolean'
          ? job.jobDescriptionProvided
          : prev.hasJobDescription,
    }));

    if (job.resumeId) {
      setRecoveredResumeId(job.resumeId);
    }

    const latestStored = readStoredAnalysisSession();
    writeStoredAnalysisSession({
      ...(latestStored || {}),
      jobId: job.jobId,
      resumeId: job.resumeId || latestStored?.resumeId,
      resumeFileName: job.fileName || latestStored?.resumeFileName || 'Uploaded Resume',
      targetRole: job.targetRole || latestStored?.targetRole || 'Software Engineer',
      experienceLevel: job.experienceLevel || latestStored?.experienceLevel || 'Fresher',
    });

    if (job.status === 'failed') {
      return;
    }

    const mappedStep = mapStageToStepIndex(job.stage);
    setCurrentStepIndex(mappedStep);
    setStageLabel(job.stageLabel || 'Analyzing resume...');

    // Reserve 100% strictly for post-persistence completion
    const boundedProgress =
      job.status === 'completed' ? 95 : Math.max(8, Math.min(95, job.progress || 10));
    setProgress(boundedProgress);
  };

  const persistCompletedAnalysis = async (
    result: ResumeAnalysis,
    meta: {
      resumeId?: string;
      previousAnalysisId?: string;
      fileName: string;
      resumeFileType: string;
      resumeFileSize: string;
      targetRole: string;
      experienceLevel: string;
      jobDescription: string;
      extractedText: string;
    },
    pendingDocId: string | null,
    jobId?: string
  ): Promise<ResumeAnalysis> => {
    let finalResult = result;

    if (pendingDocId && currentUser?.uid) {
      try {
        await updateAnalysis(pendingDocId, {
          overallScore: result.overallScore,
          atsScore: result.atsScore,
          contentScore: result.contentScore,
          skillsScore: result.skillsScore,
          experienceScore: result.experienceScore,
          formattingScore: result.formattingScore,
          keywordScore: result.keywordScore,
          roleMatchScore: result.roleMatchScore,
          summary: result.summary,
          strengths: result.strengths,
          weaknesses: result.weaknesses,
          missingSkills: result.missingSkills,
          missingKeywords: result.missingKeywords,
          recommendations: result.recommendations,
          jobReadiness: result.jobReadiness,
          matchedSkills: result.matchedSkills,
          topStrengths: result.strengths.slice(0, 3).map((s) => s.title),
          topImprovements: result.weaknesses.slice(0, 2).map((w) => w.title),
          status: 'completed',
        });

        finalResult = {
          ...result,
          id: pendingDocId,
        };
      } catch (dbErr) {
        console.warn('[AnalyzingPage] Firestore updateAnalysis deferred to localStore:', dbErr);
      }
    } else if (currentUser?.uid) {
      try {
        const savedDoc = await createAnalysis({
          userId: currentUser.uid,
          resumeId: meta.resumeId,
          previousAnalysisId: meta.previousAnalysisId,
          resumeFileName: meta.fileName,
          resumeFileType: meta.resumeFileType,
          resumeFileSize: meta.resumeFileSize,
          targetRole: meta.targetRole,
          experienceLevel: meta.experienceLevel,
          jobDescription: meta.jobDescription,
          extractedText: meta.extractedText,
          overallScore: result.overallScore,
          atsScore: result.atsScore,
          contentScore: result.contentScore,
          skillsScore: result.skillsScore,
          experienceScore: result.experienceScore,
          formattingScore: result.formattingScore,
          keywordScore: result.keywordScore,
          roleMatchScore: result.roleMatchScore,
          summary: result.summary,
          strengths: result.strengths,
          weaknesses: result.weaknesses,
          missingSkills: result.missingSkills,
          missingKeywords: result.missingKeywords,
          recommendations: result.recommendations,
          jobReadiness: result.jobReadiness,
          matchedSkills: result.matchedSkills,
          topStrengths: result.strengths.slice(0, 3).map((s) => s.title),
          topImprovements: result.weaknesses.slice(0, 2).map((w) => w.title),
          status: 'completed',
        });

        finalResult = {
          ...result,
          id: savedDoc.id,
        };
      } catch (dbErr) {
        console.warn('[AnalyzingPage] Firestore saveAnalysis fallback to localStore:', dbErr);
      }
    }

    if (!finalResult.id) {
      finalResult = {
        ...finalResult,
        id: `analysis-${Date.now()}`,
      };
    }

    if (currentUser?.uid) {
      try {
        saveLocalAnalysis(currentUser.uid, {
          ...finalResult,
          userId: currentUser.uid,
          resumeFileName: meta.fileName || 'Resume.pdf',
          resumeFileType: meta.resumeFileType,
          resumeFileSize: meta.resumeFileSize,
          targetRole: meta.targetRole,
          experienceLevel: meta.experienceLevel,
          jobDescription: meta.jobDescription,
          extractedText: meta.extractedText,
          status: 'completed',
        } as Analysis);
      } catch {
        // ignore localStore error
      }
    }

    if (jobId) {
      const latestStored = readStoredAnalysisSession();
      writeStoredAnalysisSession({
        ...(latestStored || {
          resumeFileName: meta.fileName,
          targetRole: meta.targetRole,
          experienceLevel: meta.experienceLevel,
        }),
        jobId,
        savedAnalysisId: finalResult.id,
      });
    }

    return finalResult;
  };

  const performAnalysis = async (options?: { forceRetry?: boolean }) => {
    if (inFlightRef.current) return;

    const latestStored = readStoredAnalysisSession();
    const effectiveFileName =
      locationState?.resumeFileName ||
      currentAnalysis?.resumeFileName ||
      latestStored?.resumeFileName ||
      'Uploaded Resume';
    const effectiveTargetRole =
      locationState?.targetRole ||
      currentAnalysis?.targetRole ||
      latestStored?.targetRole ||
      'Software Engineer';
    const effectiveExperienceLevel =
      locationState?.experienceLevel ||
      currentAnalysis?.experienceLevel ||
      latestStored?.experienceLevel ||
      'Fresher';
    const effectiveJobDescription =
      locationState?.jobDescription ??
      currentAnalysis?.jobDescription ??
      latestStored?.jobDescription ??
      '';
    const effectiveResumeId =
      locationState?.resumeId || currentAnalysis?.resumeId || latestStored?.resumeId;
    const effectivePreviousAnalysisId =
      locationState?.previousAnalysisId ||
      currentAnalysis?.previousAnalysisId ||
      latestStored?.previousAnalysisId;
    const effectiveFileType =
      locationState?.resumeFileType ||
      currentAnalysis?.resumeFileType ||
      latestStored?.resumeFileType ||
      'PDF Document';
    const effectiveFileSize =
      locationState?.resumeFileSize ||
      currentAnalysis?.resumeFileSize ||
      latestStored?.resumeFileSize ||
      '';

    let effectiveExtractedText =
      locationState?.extractedText ||
      currentAnalysis?.extractedText ||
      latestStored?.extractedText ||
      '';
    const effectiveResumeFile = locationState?.resumeFile || currentAnalysis?.resumeFile || null;

    // Check if refreshing a job that was already persisted in this session
    if (
      !options?.forceRetry &&
      urlJobId &&
      latestStored?.jobId === urlJobId &&
      latestStored.savedAnalysisId
    ) {
      navigate(`/results/${latestStored.savedAnalysisId}`, { replace: true });
      return;
    }

    const resumeActiveJobId = !options?.forceRetry
      ? urlJobId || (!locationState && latestStored?.jobId ? latestStored.jobId : undefined)
      : undefined;

    if (
      !resumeActiveJobId &&
      !effectiveResumeFile &&
      effectiveExtractedText.trim().length < 20
    ) {
      if (effectiveResumeId && currentUser?.uid) {
        try {
          const savedResume = await getResume(effectiveResumeId);
          if (savedResume) {
            effectiveExtractedText = await resolveResumeText(savedResume);
          }
        } catch {
          // Fall through to explicit session-missing error below
        }
      }
    }

    if (
      !resumeActiveJobId &&
      !effectiveResumeFile &&
      effectiveExtractedText.trim().length < 20
    ) {
      setErrorMessage(
        'Analysis session expired or resume content is missing. Please return to the upload page and select your resume again.'
      );
      setIsAnalyzing(false);
      return;
    }

    inFlightRef.current = true;
    pollAbortRef.current?.abort();
    const controller = new AbortController();
    pollAbortRef.current = controller;

    setErrorMessage(null);
    setIsCompleted(false);
    setIsAnalyzing(true);
    setCurrentStepIndex(0);
    setProgress(8);
    setStageLabel(
      resumeActiveJobId
        ? 'Reconnecting to active resume analysis...'
        : 'Submitting resume for AI analysis...'
    );

    const inputData: AnalysisInput = {
      resumeId: effectiveResumeId,
      previousAnalysisId: effectivePreviousAnalysisId,
      resumeFile: effectiveResumeFile,
      resumeFileName: effectiveFileName,
      resumeFileType: effectiveFileType,
      resumeFileSize: effectiveFileSize,
      targetRole: effectiveTargetRole,
      experienceLevel: effectiveExperienceLevel,
      jobDescription: effectiveJobDescription,
      extractedText: effectiveExtractedText,
    };

    let pendingDocId: string | null = null;
    let activeJobId = resumeActiveJobId;

    // Persist session metadata so refreshes before/during job completion preserve context
    writeStoredAnalysisSession({
      jobId: activeJobId,
      resumeId: effectiveResumeId,
      previousAnalysisId: effectivePreviousAnalysisId,
      resumeFileName: effectiveFileName,
      resumeFileType: effectiveFileType,
      resumeFileSize: effectiveFileSize,
      targetRole: effectiveTargetRole,
      experienceLevel: effectiveExperienceLevel,
      jobDescription: effectiveJobDescription,
      extractedText: effectiveExtractedText,
    });

    try {
      if (!activeJobId) {
        // Start async backend job first (deduplicates accidental rapid double submits)
        const initialJob = await startAnalysisJob(inputData, {
          attemptNumber: attemptCountRef.current,
          forceRetry: Boolean(options?.forceRetry),
        });

        if (!isMountedRef.current || controller.signal.aborted) return;

        activeJobId = initialJob.jobId;
        applyJobProgress(initialJob);

        writeStoredAnalysisSession({
          jobId: activeJobId,
          resumeId: effectiveResumeId,
          previousAnalysisId: effectivePreviousAnalysisId,
          resumeFileName: effectiveFileName,
          resumeFileType: effectiveFileType,
          resumeFileSize: effectiveFileSize,
          targetRole: effectiveTargetRole,
          experienceLevel: effectiveExperienceLevel,
          jobDescription: effectiveJobDescription,
          extractedText: effectiveExtractedText,
        });

        // Attach ?jobId= to URL without losing navigation state so refresh resumes this job
        if (searchParams.get('jobId') !== activeJobId) {
          navigate(`/analyzing?jobId=${encodeURIComponent(activeJobId)}`, {
            replace: true,
            state: locationState,
          });
        }
      }

      // Create initial processing record in Firestore (non-blocking bounded timeout)
      if (currentUser?.uid && !resumeActiveJobId) {
        try {
          const createWithTimeout = async () => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const timeout = new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error('createAnalysis timed out')), 5000);
            });
            try {
              return await Promise.race([
                createAnalysis({
                  userId: currentUser.uid,
                  resumeId: inputData.resumeId,
                  previousAnalysisId: inputData.previousAnalysisId,
                  resumeFileName: effectiveFileName,
                  resumeFileType: inputData.resumeFileType,
                  resumeFileSize: inputData.resumeFileSize,
                  targetRole: effectiveTargetRole,
                  experienceLevel: effectiveExperienceLevel,
                  jobDescription: effectiveJobDescription,
                  extractedText: effectiveExtractedText,
                  overallScore: 0,
                  atsScore: 0,
                  contentScore: 0,
                  skillsScore: 0,
                  experienceScore: 0,
                  formattingScore: 0,
                  keywordScore: 0,
                  roleMatchScore: 0,
                  summary: '',
                  strengths: [],
                  weaknesses: [],
                  missingSkills: [],
                  missingKeywords: [],
                  recommendations: [],
                  jobReadiness: {
                    level: 'Good',
                    summary: 'Analysis in progress...',
                  },
                  matchedSkills: [],
                  status: 'processing',
                }),
                timeout,
              ]);
            } finally {
              if (timer) clearTimeout(timer);
            }
          };

          const initialDoc = await createWithTimeout();
          pendingDocId = initialDoc.id;
        } catch (dbErr) {
          console.warn('[AnalyzingPage] Cloud processing record deferred to localStore:', dbErr);
        }
      }

      const completedJob = await pollAnalysisJob(activeJobId, {
        signal: controller.signal,
        maxWaitMs: 180000,
        pollIntervalMs: 900,
        onProgress: applyJobProgress,
      });

      if (!isMountedRef.current || controller.signal.aborted || !completedJob.result) return;

      setCurrentStepIndex(4);
      setProgress(96);
      setStageLabel('Saving analysis report...');

      const resolvedRole = completedJob.targetRole || effectiveTargetRole;
      const resolvedFileName = completedJob.fileName || effectiveFileName;
      const resolvedExperience = completedJob.experienceLevel || effectiveExperienceLevel;

      const finalResult = await persistCompletedAnalysis(
        completedJob.result,
        {
          resumeId: effectiveResumeId,
          previousAnalysisId: effectivePreviousAnalysisId,
          fileName: resolvedFileName,
          resumeFileType: effectiveFileType,
          resumeFileSize: effectiveFileSize,
          targetRole: resolvedRole,
          experienceLevel: resolvedExperience,
          jobDescription: effectiveJobDescription,
          extractedText: effectiveExtractedText,
        },
        pendingDocId,
        activeJobId
      );

      if (!isMountedRef.current || controller.signal.aborted) return;

      saveAnalysisResult(finalResult);
      setCompletedAnalysis(finalResult);
      setCurrentStepIndex(4);
      setProgress(100);
      setStageLabel('Analysis complete!');
      setIsCompleted(true);

      toast.success('Analysis Ready', `Resume analysis for ${resolvedRole} completed.`);

      redirectTimerRef.current = setTimeout(() => {
        if (isMountedRef.current && finalResult.id) {
          navigate(`/results/${finalResult.id}`, { replace: true });
        }
      }, 1000);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }

      if (pendingDocId && currentUser?.uid) {
        try {
          await updateAnalysis(pendingDocId, { status: 'failed' });
        } catch {
          // ignore cleanup error
        }
      }

      if (!isMountedRef.current) return;

      const message =
        err instanceof Error
          ? err.message
          : 'Unable to analyze your resume right now. Please try again in a moment.';
      setErrorMessage(message);
      toast.error('Analysis Failed', message);
    } finally {
      inFlightRef.current = false;
      if (isMountedRef.current) {
        setIsAnalyzing(false);
      }
    }
  };

  useEffect(() => {
    isMountedRef.current = true;

    if (!analysisAttemptedRef.current) {
      analysisAttemptedRef.current = true;
      performAnalysis();
    }

    return () => {
      isMountedRef.current = false;
      pollAbortRef.current?.abort();
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
      // Allow React StrictMode remount to resume the active jobId cleanly
      if (inFlightRef.current) {
        analysisAttemptedRef.current = false;
        inFlightRef.current = false;
      }
    };
  }, []);

  const handleViewResults = () => {
    if (redirectTimerRef.current) {
      clearTimeout(redirectTimerRef.current);
    }
    if (completedAnalysis?.id) {
      navigate(`/results/${completedAnalysis.id}`);
    } else {
      navigate('/history');
    }
  };

  const handleRetry = () => {
    if (inFlightRef.current || isAnalyzing) return;
    attemptCountRef.current += 1;
    performAnalysis({ forceRetry: true });
  };

  return (
    <div className="max-w-2xl mx-auto py-8 space-y-6">
      {/* Header */}
      <div className="text-center space-y-2">
        <Badge
          variant={errorMessage ? 'error' : isCompleted ? 'success' : 'primary'}
          size="md"
          dot
        >
          {errorMessage
            ? 'Analysis Interrupted'
            : isCompleted
            ? 'Diagnostics Complete'
            : 'AI Analysis Pipeline Active'}
        </Badge>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          {errorMessage
            ? 'Unable to Complete Analysis'
            : isCompleted
            ? 'Analysis Ready!'
            : 'Analyzing Your Resume'}
        </h1>
        <p className="text-sm text-slate-500">
          Evaluating <strong className="text-slate-700">{displayMeta.fileName}</strong> for{' '}
          <strong className="text-slate-700">{displayMeta.targetRole}</strong>
        </p>
      </div>

      {/* Selected Analysis Information Overview Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 text-xs">
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Resume
          </span>
          <p className="font-semibold text-slate-800 truncate" title={displayMeta.fileName}>
            {displayMeta.fileName}
          </p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Target Role
          </span>
          <p className="font-semibold text-slate-800 truncate" title={displayMeta.targetRole}>
            {displayMeta.targetRole}
          </p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Experience Level
          </span>
          <p className="font-semibold text-slate-800">{displayMeta.experienceLevel}</p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Job Description
          </span>
          <p className="font-semibold text-slate-800">
            {displayMeta.hasJobDescription ? (
              <span className="text-indigo-600 font-bold">Provided</span>
            ) : (
              <span className="text-slate-400 font-normal">Not provided</span>
            )}
          </p>
        </div>
      </div>

      {/* Main Card */}
      <Card className="shadow-lg border-slate-200/80 overflow-hidden">
        <div className="p-6 bg-slate-900 text-white space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-400 block">
                Processing Pipeline
              </span>
              {!errorMessage && (
                <p className="text-[11px] text-slate-300 truncate">{stageLabel}</p>
              )}
            </div>
            <span className="text-xs font-bold tabular-nums text-white shrink-0">
              {progress}%
            </span>
          </div>
          <ProgressBar
            value={progress}
            size="md"
            variant={errorMessage ? 'danger' : isCompleted ? 'success' : 'primary'}
          />
        </div>

        <CardContent className="p-6 space-y-5">
          {errorMessage ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-3">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-rose-900">
                    Analysis could not be completed
                  </h3>
                  <p className="text-xs text-rose-700 leading-relaxed">
                    {errorMessage}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 pt-2">
                {canRetry && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={handleRetry}
                    leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  >
                    Retry Analysis
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate('/analyze')}
                  leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                >
                  Back to Upload
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {steps.map((step) => (
                <div
                  key={step.id}
                  className={`flex items-start gap-3.5 p-3 rounded-xl transition-colors ${
                    step.status === 'in_progress'
                      ? 'bg-indigo-50/70 border border-indigo-100'
                      : step.status === 'completed'
                      ? 'bg-slate-50'
                      : 'opacity-50'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {step.status === 'completed' && (
                      <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                    )}
                    {step.status === 'in_progress' && (
                      <Loader2 className="w-5 h-5 text-indigo-600 animate-spin" />
                    )}
                    {step.status === 'waiting' && (
                      <div className="w-5 h-5 rounded-full border-2 border-slate-300 flex items-center justify-center text-[10px] font-bold text-slate-400">
                        {step.id}
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-900">{step.label}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-normal">
                      {step.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {!errorMessage && (
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
              <p className="text-xs text-slate-400">
                {isCompleted
                  ? 'All evaluation criteria verified by Gemini AI.'
                  : isAnalyzing
                  ? 'Communicating with Gemini AI engine. Please wait...'
                  : 'Please do not close this window.'}
              </p>
              <Button
                disabled={!isCompleted || isAnalyzing}
                onClick={handleViewResults}
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                View Full Results
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default AnalyzingPage;
