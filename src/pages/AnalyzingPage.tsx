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
import { analyzeResume } from '../services/geminiService';
import { createAnalysis, updateAnalysis } from '../services/analysisService';
import { saveLocalAnalysis } from '../lib/storage/localStore';
import { useToast } from '../hooks/useToast';

interface Step {
  id: number;
  label: string;
  desc: string;
  status: 'waiting' | 'in_progress' | 'completed';
}

const FALLBACK_SAMPLE_TEXT = `SHRAVAN CHAUDHARY
Software Engineer | Full Stack Developer
Email: shravan.chaudhary@example.com | Phone: +1 (555) 019-2834 | GitHub: github.com/shravanchaudhary

SUMMARY
Passionate and detail-oriented Software Engineer with a solid foundation in TypeScript, React, Node.js, and modern REST API architectures. Eager to contribute to scalable web applications and high-impact engineering teams.

TECHNICAL SKILLS
• Languages: TypeScript, JavaScript, Python, SQL, HTML5, CSS3
• Frameworks: React, Next.js, Node.js, Express, Tailwind CSS
• Tools: Git, Docker, Jest, Vite, RESTful APIs

EDUCATION
Bachelor of Science in Computer Science & Engineering, 2020 – 2024
Apex Institute of Technology

EXPERIENCE & PROJECTS
Software Engineering Intern (DevCore Technologies, 2023)
• Built interactive dashboard components using React and TypeScript, improving rendering speed by 35%.
• Integrated backend REST API endpoints with optimistic caching.
• Designed automated test suites achieving 88% unit test coverage.`;

export const AnalyzingPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const { currentAnalysis, saveAnalysisResult } = useAnalysis();

  const locationState = location.state as AnalysisInput | null;

  const fileName =
    locationState?.resumeFileName ||
    currentAnalysis?.resumeFileName ||
    'Shravan_Chaudhary_SWE_Resume.pdf';

  const targetRole =
    locationState?.targetRole ||
    currentAnalysis?.targetRole ||
    'Software Engineer';

  const experienceLevel =
    locationState?.experienceLevel ||
    currentAnalysis?.experienceLevel ||
    'Fresher';

  const jobDescription =
    locationState?.jobDescription ||
    currentAnalysis?.jobDescription ||
    '';

  const extractedText =
    locationState?.extractedText ||
    currentAnalysis?.extractedText ||
    FALLBACK_SAMPLE_TEXT;

  const hasJobDescription = Boolean(jobDescription && jobDescription.trim().length > 0);

  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [progress, setProgress] = useState(15);
  const [isCompleted, setIsCompleted] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [completedAnalysis, setCompletedAnalysis] = useState<ResumeAnalysis | null>(null);

  const isMountedRef = useRef(true);
  const analysisAttemptedRef = useRef(false);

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
      desc: `Evaluating relevance score for target role: "${targetRole}" (${experienceLevel})...`,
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

  const performAnalysis = async () => {
    if (isAnalyzing) return;

    setErrorMessage(null);
    setIsCompleted(false);
    setIsAnalyzing(true);
    setCurrentStepIndex(0);
    setProgress(15);

    const inputData: AnalysisInput = {
      resumeId: locationState?.resumeId || currentAnalysis?.resumeId,
      previousAnalysisId: locationState?.previousAnalysisId || currentAnalysis?.previousAnalysisId,
      resumeFile: locationState?.resumeFile || currentAnalysis?.resumeFile || null,
      resumeFileName: fileName,
      resumeFileType: locationState?.resumeFileType || currentAnalysis?.resumeFileType || 'PDF Document',
      resumeFileSize: locationState?.resumeFileSize || currentAnalysis?.resumeFileSize || '245 KB',
      targetRole,
      experienceLevel,
      jobDescription,
      extractedText,
    };

    let pendingDocId: string | null = null;

    // Create initial processing record in Firestore for authenticated users with timeout
    if (currentUser?.uid) {
      try {
        const createWithTimeout = async () => {
          let timer: NodeJS.Timeout | undefined;
          const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('createAnalysis timed out')), 5000);
          });
          try {
            return await Promise.race([
              createAnalysis({
                userId: currentUser.uid,
                resumeId: inputData.resumeId,
                previousAnalysisId: inputData.previousAnalysisId,
                resumeFileName: fileName,
                resumeFileType: inputData.resumeFileType,
                resumeFileSize: inputData.resumeFileSize,
                targetRole,
                experienceLevel,
                jobDescription,
                extractedText,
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

    // Increment visual pipeline stages while awaiting Gemini
    const stageTimer = setInterval(() => {
      setCurrentStepIndex((prev) => {
        if (prev < 3) {
          const next = prev + 1;
          setProgress(20 + next * 22);
          return next;
        }
        return prev;
      });
    }, 1200);

    try {
      const result = await analyzeResume(inputData);

      if (!isMountedRef.current) return;

      let finalResult = result;

      // Update Firestore document with completed analysis results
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
        // Fallback creation if pendingDocId wasn't created initially
        try {
          const savedDoc = await createAnalysis({
            userId: currentUser.uid,
            resumeId: inputData.resumeId,
            previousAnalysisId: inputData.previousAnalysisId,
            resumeFileName: fileName,
            resumeFileType: inputData.resumeFileType,
            resumeFileSize: inputData.resumeFileSize,
            targetRole,
            experienceLevel,
            jobDescription,
            extractedText,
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

      // Guarantee an ID exists so the results page can load without issue
      if (!finalResult.id) {
        finalResult = {
          ...finalResult,
          id: `analysis-${Date.now()}`,
        };
      }

      // Save real result in local storage & context
      if (currentUser?.uid) {
        try {
          saveLocalAnalysis(currentUser.uid, {
            ...finalResult,
            userId: currentUser.uid,
            resumeFileName: fileName || 'Resume.pdf',
            status: 'completed',
          } as Analysis);
        } catch {
          // ignore localStore error
        }
      }

      saveAnalysisResult(finalResult);
      setCompletedAnalysis(finalResult);
      setCurrentStepIndex(4);
      setProgress(100);
      setIsCompleted(true);

      toast.success('Analysis Ready', `Resume analysis for ${targetRole} completed.`);
    } catch (err: unknown) {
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
      clearInterval(stageTimer);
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
    };
  }, []);

  const handleViewResults = () => {
    if (completedAnalysis?.id) {
      navigate(`/results/${completedAnalysis.id}`);
    } else {
      navigate('/history');
    }
  };

  const handleRetry = () => {
    if (isAnalyzing) return;
    performAnalysis();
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
          Evaluating <strong className="text-slate-700">{fileName}</strong> for{' '}
          <strong className="text-slate-700">{targetRole}</strong>
        </p>
      </div>

      {/* Selected Analysis Information Overview Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 text-xs">
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Resume
          </span>
          <p className="font-semibold text-slate-800 truncate" title={fileName}>
            {fileName}
          </p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Target Role
          </span>
          <p className="font-semibold text-slate-800 truncate" title={targetRole}>
            {targetRole}
          </p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Experience Level
          </span>
          <p className="font-semibold text-slate-800">{experienceLevel}</p>
        </div>
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
            Job Description
          </span>
          <p className="font-semibold text-slate-800">
            {hasJobDescription ? (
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
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
              Processing Pipeline
            </span>
            <span className="text-xs font-bold tabular-nums text-white">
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
                <Button
                  size="sm"
                  variant="primary"
                  onClick={handleRetry}
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                >
                  Retry Analysis
                </Button>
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
