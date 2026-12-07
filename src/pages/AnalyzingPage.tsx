import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  CheckCircle2,
  Loader2,
  ArrowRight,
  AlertCircle,
  RefreshCw,
  ArrowLeft,
  Sparkles,
  ShieldCheck,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card';
import { ProgressBar } from '../components/ui/ProgressBar';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { useAnalysis } from '../context/AnalysisContext';
import { useAuth } from '../context/AuthContext';
import { AnalysisInput, ResumeAnalysis, Analysis } from '../types';
import {
  AnalysisError,
  AnalysisJobStage,
  AnalysisJobState,
  analyzeResume,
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
  const [errorDetails, setErrorDetails] = useState<{
    code?: string;
    statusCode?: number;
    requestId?: string;
  } | null>(null);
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
    setErrorDetails(null);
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
      let preResolvedResult: {
        result: ResumeAnalysis;
        targetRole?: string;
        fileName?: string;
        experienceLevel?: string;
      } | null = null;

      if (!activeJobId) {
        // Start backend job (returns immediately with jobId on stateful Node, or full completed result on serverless/cache)
        const initialJob = await startAnalysisJob(inputData, {
          attemptNumber: attemptCountRef.current,
          forceRetry: Boolean(options?.forceRetry),
        });

        if (!isMountedRef.current || controller.signal.aborted) return;

        activeJobId = initialJob.jobId;

        if (
          initialJob.status === 'completed' &&
          initialJob.result &&
          typeof initialJob.result.overallScore === 'number'
        ) {
          preResolvedResult = {
            result: initialJob.result,
            targetRole: initialJob.targetRole,
            fileName: initialJob.fileName,
            experienceLevel: initialJob.experienceLevel,
          };
        } else {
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
      }

      // Create initial processing record in Firestore (non-blocking bounded timeout)
      if (currentUser?.uid && !resumeActiveJobId && !preResolvedResult) {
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

      let resolvedPayload = preResolvedResult;

      if (resolvedPayload) {
        // Animate smoothly through visual diagnostic phases on instant/serverless completions
        const isJsdom =
          typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
        if (!isJsdom) {
          const stagedTicks: Array<{ step: number; pct: number; label: string; delayMs: number }> = [
            { step: 1, pct: 32, label: 'Extracting skills & technical stack...', delayMs: 260 },
            { step: 2, pct: 56, label: `Benchmarking for ${effectiveTargetRole}...`, delayMs: 280 },
            { step: 3, pct: 78, label: 'Evaluating measurable bullet impact...', delayMs: 280 },
            { step: 4, pct: 92, label: 'Finalizing ATS readiness report...', delayMs: 240 },
          ];
          for (const tick of stagedTicks) {
            if (!isMountedRef.current || controller.signal.aborted) return;
            setCurrentStepIndex(tick.step);
            setProgress(tick.pct);
            setStageLabel(tick.label);
            await new Promise((r) => setTimeout(r, tick.delayMs));
          }
        }
      } else {
        try {
          const completedJob = await pollAnalysisJob(activeJobId, {
            signal: controller.signal,
            maxWaitMs: 180000,
            pollIntervalMs: 900,
            onProgress: applyJobProgress,
          });
          if (!completedJob.result) {
            throw new AnalysisError('Analysis finished without diagnostic payload.', 500);
          }
          resolvedPayload = {
            result: completedJob.result,
            targetRole: completedJob.targetRole,
            fileName: completedJob.fileName,
            experienceLevel: completedJob.experienceLevel,
          };
        } catch (pollErr: unknown) {
          const canFallbackSync =
            pollErr instanceof AnalysisError &&
            (pollErr.code === 'JOB_NOT_FOUND' || pollErr.statusCode === 404) &&
            (Boolean(inputData.resumeFile) || (inputData.extractedText?.trim().length || 0) >= 20);

          if (!canFallbackSync) {
            throw pollErr;
          }

          // Fallback cleanly to synchronous single-request analysis if a serverless instance evicted job state
          setCurrentStepIndex(2);
          setProgress(52);
          setStageLabel('Switching to direct Gemini analysis pipeline...');
          const syncResult = await analyzeResume(inputData);
          resolvedPayload = {
            result: syncResult,
            targetRole: effectiveTargetRole,
            fileName: effectiveFileName,
            experienceLevel: effectiveExperienceLevel,
          };
        }
      }

      if (!isMountedRef.current || controller.signal.aborted || !resolvedPayload?.result) return;

      setCurrentStepIndex(4);
      setProgress(96);
      setStageLabel('Saving analysis report...');

      const resolvedRole = resolvedPayload.targetRole || effectiveTargetRole;
      const resolvedFileName = resolvedPayload.fileName || effectiveFileName;
      const resolvedExperience = resolvedPayload.experienceLevel || effectiveExperienceLevel;

      const finalResult = await persistCompletedAnalysis(
        resolvedPayload.result,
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
      const details =
        err instanceof AnalysisError
          ? {
              code: err.code,
              statusCode: err.statusCode,
              requestId: err.requestId,
            }
          : null;
      setErrorMessage(message);
      setErrorDetails(details);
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
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs">
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Resume
          </span>
          <p className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={displayMeta.fileName}>
            {displayMeta.fileName}
          </p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Target Role
          </span>
          <p className="font-semibold text-slate-800 dark:text-slate-100 truncate" title={displayMeta.targetRole}>
            {displayMeta.targetRole}
          </p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Experience Level
          </span>
          <p className="font-semibold text-slate-800 dark:text-slate-100">{displayMeta.experienceLevel}</p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Job Description
          </span>
          <p className="font-semibold text-slate-800 dark:text-slate-100">
            {displayMeta.hasJobDescription ? (
              <span className="text-sky-600 dark:text-sky-400 font-bold">Provided</span>
            ) : (
              <span className="text-slate-400 font-normal">Not provided</span>
            )}
          </p>
        </div>
      </div>

      {/* Main Card with Document Scanner Animation */}
      <Card className="shadow-lg border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="p-6 bg-slate-900 dark:bg-slate-950 text-white space-y-5">
          <div className="flex flex-col sm:flex-row items-center gap-5">
            {/* Animated Miniature Resume Scanner Visual */}
            <div className="relative w-24 h-28 rounded-lg bg-slate-800/90 border border-slate-700/90 p-2.5 shrink-0 overflow-hidden">
              {/* Document skeleton lines */}
              <div className="space-y-1.5">
                <div className="h-2 w-12 rounded-sm bg-slate-600" />
                <div className="h-1 w-16 rounded-sm bg-slate-700" />
                <div className="pt-1.5 space-y-1">
                  <div className="h-1 w-full rounded-sm bg-slate-700" />
                  <div className="h-1 w-11/12 rounded-sm bg-slate-700" />
                  <div className="h-1 w-4/5 rounded-sm bg-slate-700" />
                </div>
                <div className="pt-1 flex gap-1">
                  <div className="h-1.5 w-5 rounded-sm bg-sky-500/40" />
                  <div className="h-1.5 w-6 rounded-sm bg-emerald-500/40" />
                </div>
                <div className="pt-1 space-y-1">
                  <div className="h-1 w-full rounded-sm bg-slate-700" />
                  <div className="h-1 w-3/4 rounded-sm bg-slate-700" />
                </div>
              </div>

              {/* Laser scan beam while active */}
              <AnimatePresence>
                {!errorMessage && !isCompleted && (
                  <motion.div
                    key="scan-beam"
                    initial={{ y: 4, opacity: 0.7 }}
                    animate={{ y: [4, 88, 4], opacity: [0.85, 1, 0.85] }}
                    exit={{ opacity: 0 }}
                    transition={{
                      duration: 1.9,
                      repeat: Infinity,
                      ease: 'easeInOut',
                    }}
                    className="absolute inset-x-1.5 top-0 h-0.5 bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)] rounded-full pointer-events-none"
                  />
                )}
              </AnimatePresence>

              {/* Corner badge overlay */}
              <div className="absolute bottom-1.5 right-1.5">
                {errorMessage ? (
                  <div className="w-5 h-5 rounded-full bg-rose-500/20 border border-rose-500/60 flex items-center justify-center">
                    <AlertCircle className="w-3 h-3 text-rose-400" />
                  </div>
                ) : isCompleted ? (
                  <motion.div
                    initial={{ scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 18 }}
                    className="w-5 h-5 rounded-full bg-emerald-500/20 border border-emerald-400/70 flex items-center justify-center"
                  >
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  </motion.div>
                ) : (
                  <motion.div
                    animate={{ scale: [1, 1.2, 1], opacity: [0.7, 1, 0.7] }}
                    transition={{ duration: 1.4, repeat: Infinity }}
                    className="w-5 h-5 rounded-full bg-sky-500/20 border border-sky-400/60 flex items-center justify-center"
                  >
                    <Sparkles className="w-3 h-3 text-sky-400" />
                  </motion.div>
                )}
              </div>
            </div>

            {/* Telemetry Header & Live Progress Bar */}
            <div className="flex-1 w-full space-y-3 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
                      Processing Pipeline
                    </span>
                    {!errorMessage && !isCompleted && (
                      <motion.span
                        animate={{ opacity: [0.35, 1, 0.35] }}
                        transition={{ duration: 1.2, repeat: Infinity }}
                        className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block"
                      />
                    )}
                  </div>
                  {!errorMessage && (
                    <motion.p
                      key={stageLabel}
                      initial={{ opacity: 0, y: 3 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.2 }}
                      className="text-xs text-slate-300 truncate"
                    >
                      {stageLabel}
                    </motion.p>
                  )}
                </div>
                <span className="text-sm font-extrabold tabular-nums text-white shrink-0">
                  {progress}%
                </span>
              </div>

              <ProgressBar
                value={progress}
                size="md"
                variant={errorMessage ? 'danger' : isCompleted ? 'success' : 'primary'}
              />

              {/* Compact Signal Telemetry Chips */}
              {!errorMessage && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {['Structure', 'Skills', 'Role Fit', 'Impact', 'ATS Readiness'].map(
                    (chip, idx) => {
                      const active = currentStepIndex === idx && !isCompleted;
                      const done = currentStepIndex > idx || isCompleted;
                      return (
                        <span
                          key={chip}
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded border transition-colors duration-200 ${
                            done
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : active
                              ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                              : 'bg-slate-800/80 border-slate-700 text-slate-400'
                          }`}
                        >
                          {chip}
                        </span>
                      );
                    }
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <CardContent className="p-6 space-y-5">
          {errorMessage ? (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 space-y-3"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-rose-900 dark:text-rose-100">
                    Analysis could not be completed
                  </h3>
                  <p className="text-xs text-rose-700 dark:text-rose-200 leading-relaxed">
                    {errorMessage}
                  </p>
                  {errorDetails?.requestId && (
                    <p className="text-[11px] font-mono text-rose-600/80 dark:text-rose-300/80 pt-0.5">
                      Reference ID: {errorDetails.requestId}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {(errorDetails?.statusCode === 401 ||
                  errorDetails?.code === 'AUTH_REQUIRED' ||
                  errorDetails?.code === 'INVALID_SESSION' ||
                  errorDetails?.code === 'INVALID_TOKEN') && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => navigate('/login', { state: { from: location } })}
                  >
                    Sign In Again
                  </Button>
                )}
                {canRetry && (
                  <Button
                    size="sm"
                    variant={
                      errorDetails?.statusCode === 401 ||
                      errorDetails?.code === 'AUTH_REQUIRED' ||
                      errorDetails?.code === 'INVALID_SESSION'
                        ? 'outline'
                        : 'primary'
                    }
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
            </motion.div>
          ) : (
            <div className="space-y-3.5">
              {steps.map((step, index) => (
                <motion.div
                  key={step.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: step.status === 'waiting' ? 0.55 : 1, y: 0 }}
                  transition={{ duration: 0.22, delay: index * 0.04 }}
                  className={`flex items-start gap-3.5 p-3 rounded-xl transition-colors border ${
                    step.status === 'in_progress'
                      ? 'bg-sky-50/80 dark:bg-sky-950/30 border-sky-200 dark:border-sky-800/70'
                      : step.status === 'completed'
                      ? 'bg-slate-50 dark:bg-slate-900/60 border-slate-200/70 dark:border-slate-800'
                      : 'border-transparent'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {step.status === 'completed' && (
                      <motion.div
                        initial={{ scale: 0.6 }}
                        animate={{ scale: [0.7, 1.12, 1] }}
                        transition={{ duration: 0.25 }}
                      >
                        <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                      </motion.div>
                    )}
                    {step.status === 'in_progress' && (
                      <Loader2 className="w-5 h-5 text-sky-600 dark:text-sky-400 animate-spin" />
                    )}
                    {step.status === 'waiting' && (
                      <div className="w-5 h-5 rounded-full border-2 border-slate-300 dark:border-slate-700 flex items-center justify-center text-[10px] font-bold text-slate-400">
                        {step.id}
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {step.label}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-normal">
                      {step.desc}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          )}

          {!errorMessage && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3">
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
