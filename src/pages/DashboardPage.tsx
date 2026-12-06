import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  FileSearch,
  Award,
  Briefcase,
  TrendingUp,
  ArrowRight,
  UploadCloud,
  CheckCircle,
  Clock,
  Target,
  Layers,
  RotateCcw,
  History,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { useAuth } from '../context/AuthContext';
import { getUserAnalyses } from '../services/analysisService';
import { getUserJobMatches } from '../services/jobMatchService';
import { formatDate } from '../lib/utils';
import { Analysis, JobMatchResult } from '../types';

const DASHBOARD_SESSION_KEY = 'resumeai_dashboard_session_choice';

interface DashboardSessionChoice {
  uid: string;
  mode: 'active';
  analysisId?: string;
}

function readDashboardSession(uid?: string): DashboardSessionChoice | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(DASHBOARD_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as DashboardSessionChoice;
    if (parsed && parsed.uid === uid && parsed.mode === 'active') {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser, userProfile } = useAuth();
  const [userAnalyses, setUserAnalyses] = useState<Analysis[]>([]);
  const [userJobMatches, setUserJobMatches] = useState<JobMatchResult[]>([]);
  const [loadingAnalyses, setLoadingAnalyses] = useState<boolean>(true);
  const [sessionChoice, setSessionChoice] = useState<DashboardSessionChoice | null>(() =>
    readDashboardSession(currentUser?.uid)
  );
  const [pickedAnalysisId, setPickedAnalysisId] = useState<string>('');

  useEffect(() => {
    setSessionChoice(readDashboardSession(currentUser?.uid));
  }, [currentUser?.uid]);

  useEffect(() => {
    let isMounted = true;
    async function loadDashboardData() {
      if (!currentUser) {
        setUserAnalyses([]);
        setUserJobMatches([]);
        setLoadingAnalyses(false);
        return;
      }
      try {
        const [analysesData, matchesData] = await Promise.all([
          getUserAnalyses(10),
          getUserJobMatches(10),
        ]);
        if (isMounted) {
          setUserAnalyses(analysesData);
          setUserJobMatches(matchesData);
          if (analysesData.length > 0) {
            setPickedAnalysisId((prev) => prev || analysesData[0].id);
          }
        }
      } catch (err) {
        console.error('Error fetching dashboard data:', err);
      } finally {
        if (isMounted) {
          setLoadingAnalyses(false);
        }
      }
    }
    loadDashboardData();
    return () => {
      isMounted = false;
    };
  }, [currentUser]);

  const handleActivateLastResume = () => {
    if (!currentUser) return;
    const chosenId = pickedAnalysisId || userAnalyses[0]?.id;
    const nextChoice: DashboardSessionChoice = {
      uid: currentUser.uid,
      mode: 'active',
      analysisId: chosenId,
    };
    try {
      window.sessionStorage.setItem(DASHBOARD_SESSION_KEY, JSON.stringify(nextChoice));
    } catch {
      // Ignore storage errors
    }
    setSessionChoice(nextChoice);
  };

  const handleResetSession = () => {
    try {
      window.sessionStorage.removeItem(DASHBOARD_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    setSessionChoice(null);
  };

  const hasRealAnalyses = userAnalyses.length > 0;
  const isSessionActive = sessionChoice?.mode === 'active' && hasRealAnalyses;

  const rawLatest = isSessionActive
    ? userAnalyses.find((a) => a.id === sessionChoice?.analysisId) || userAnalyses[0] || null
    : null;

  // Format active analysis defensively (guarding against partial/legacy Firestore docs)
  const latestStrengthsList = Array.isArray(rawLatest?.strengths) ? rawLatest.strengths : [];
  const latestWeaknessesList = Array.isArray(rawLatest?.weaknesses) ? rawLatest.weaknesses : [];

  const latestAnalysis = rawLatest
    ? {
        id: rawLatest.id,
        resumeId: rawLatest.resumeId,
        fileName: rawLatest.resumeFileName || 'Analyzed Resume',
        targetJobTitle: rawLatest.targetRole || 'Target Role',
        overallScore: Number(rawLatest.overallScore) || 0,
        atsScore: Number(rawLatest.atsScore) || 0,
        skillsScore: Number(rawLatest.skillsScore ?? 75) || 0,
        formatScore: Number(rawLatest.formattingScore ?? 80) || 0,
        analysisDate: rawLatest.createdAt,
        topStrengths:
          Array.isArray(rawLatest.topStrengths) && rawLatest.topStrengths.length > 0
            ? rawLatest.topStrengths
            : latestStrengthsList.slice(0, 3).map((s) => s?.title || '').filter(Boolean),
        topImprovements:
          Array.isArray(rawLatest.topImprovements) && rawLatest.topImprovements.length > 0
            ? rawLatest.topImprovements
            : latestWeaknessesList.slice(0, 2).map((w) => w?.title || '').filter(Boolean),
      }
    : null;

  const scopedJobMatches = latestAnalysis?.resumeId
    ? (() => {
        const matching = userJobMatches.filter((m) => m.resumeId === latestAnalysis.resumeId);
        return matching.length > 0 ? matching : userJobMatches;
      })()
    : userJobMatches;

  // Calculate metrics for active session
  const avgAtsScore = rawLatest
    ? Number(rawLatest.atsScore) || 0
    : 0;

  const totalEvaluated = userAnalyses.length;

  const highMatchJobsCount = scopedJobMatches.filter(
    (m) => m.matchScore >= 90 || m.matchPercentage >= 90
  ).length;

  const matchedKeywordsCount = rawLatest?.matchedSkills?.length || 0;

  const firstName =
    (userProfile?.displayName || currentUser?.displayName || 'there').trim().split(' ')[0];

  const previewLastAnalysis = userAnalyses[0] || null;

  return (
    <div className="space-y-4">
      {/* Compact Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80">
        <div className="space-y-0.5 min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight truncate">
            Welcome back, {firstName}!
          </h1>
          <p className="text-xs text-slate-500">
            {isSessionActive && latestAnalysis
              ? `Active session: ${latestAnalysis.fileName} (${latestAnalysis.targetJobTitle})`
              : 'Start a fresh session by uploading a resume or loading your previous scan.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSessionActive && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleResetSession}
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
            >
              Switch Session
            </Button>
          )}
          <Button
            size="sm"
            onClick={() => navigate('/analyze')}
            leftIcon={<UploadCloud className="w-4 h-4" />}
          >
            Upload Resume
          </Button>
        </div>
      </div>

      {/* Fresh Session Start Gate (when user hasn't picked Upload vs Use Last Resume in this session) */}
      {!isSessionActive ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {/* Option 1: Upload New Resume */}
          <Card className="p-6 flex flex-col justify-between space-y-5 border-slate-200/90 bg-white">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center border border-sky-200/70">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900">Upload New Resume</h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Start fresh with an updated PDF or DOCX resume to get an ATS score, skill check, and improvement plan.
                </p>
              </div>
            </div>
            <div>
              <Button
                size="md"
                onClick={() => navigate('/analyze')}
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                Upload &amp; Analyze
              </Button>
            </div>
          </Card>

          {/* Option 2: Use Last Resume */}
          <Card className="p-6 flex flex-col justify-between space-y-5 border-slate-200/90 bg-white">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200/70">
                <History className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900">Continue with Saved Resume</h2>
                {loadingAnalyses ? (
                  <p className="text-xs text-slate-500">Checking your saved analyses...</p>
                ) : previewLastAnalysis ? (
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    Load your previous scan to review scores, job matches, and next steps on your dashboard.
                  </p>
                ) : (
                  <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                    No previous resume scans found yet. Upload your first resume to get started.
                  </p>
                )}
              </div>

              {!loadingAnalyses && previewLastAnalysis && (
                <div className="space-y-2 pt-1">
                  {userAnalyses.length > 1 ? (
                    <select
                      value={pickedAnalysisId || previewLastAnalysis.id}
                      onChange={(e) => setPickedAnalysisId(e.target.value)}
                      className="w-full text-xs bg-white border border-slate-300 rounded-lg px-3 py-2 text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-sky-500"
                      aria-label="Select a previous resume scan"
                    >
                      {userAnalyses.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.resumeFileName || 'Resume'} — {item.targetRole || 'General'} ({formatDate(item.createdAt)})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-xs flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                          {previewLastAnalysis.resumeFileName || 'Analyzed Resume'}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {previewLastAnalysis.targetRole || 'General'} • {formatDate(previewLastAnalysis.createdAt)}
                        </p>
                      </div>
                      <Badge variant="success" size="sm">
                        {previewLastAnalysis.atsScore || 0}% ATS
                      </Badge>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              {previewLastAnalysis ? (
                <Button
                  size="md"
                  variant="outline"
                  onClick={handleActivateLastResume}
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                >
                  Use Last Resume
                </Button>
              ) : (
                <Button
                  size="md"
                  variant="outline"
                  onClick={() => navigate('/demo')}
                >
                  Explore Sample Dashboard
                </Button>
              )}
            </div>
          </Card>
        </div>
      ) : (
        <>

      {/* Top Metrics Cards Row — Interactive */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card
          hoverEffect
          onClick={() => navigate('/history')}
          className="p-4 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider truncate">
                Average ATS Score
              </p>
              <h3 className="text-2xl font-black text-slate-900 mt-1">
                {hasRealAnalyses ? `${avgAtsScore}%` : '--'}
              </h3>
              <p className="text-[11px] text-slate-500 font-medium mt-1 flex items-center gap-1">
                {hasRealAnalyses ? (
                  <>
                    <TrendingUp className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                    <span className="text-sky-600 truncate">View score history</span>
                  </>
                ) : (
                  'No scans recorded'
                )}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center border border-sky-200/70 shrink-0">
              <Award className="w-5 h-5" />
            </div>
          </div>
        </Card>

        <Card
          hoverEffect
          onClick={() => navigate('/history')}
          className="p-4 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider truncate">
                Resumes Evaluated
              </p>
              <h3 className="text-2xl font-black text-slate-900 mt-1">
                {totalEvaluated}
              </h3>
              <p className="text-[11px] text-slate-500 mt-1 truncate">
                {hasRealAnalyses ? 'Open analysis history' : 'Upload to begin'}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-violet-50 text-violet-600 flex items-center justify-center border border-violet-200/70 shrink-0">
              <FileSearch className="w-5 h-5" />
            </div>
          </div>
        </Card>

        <Card
          hoverEffect
          onClick={() => navigate('/job-match')}
          className="p-4 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider truncate">
                Target Role Matches
              </p>
              <h3 className="text-2xl font-black text-slate-900 mt-1">
                {userJobMatches.length}
              </h3>
              <p className="text-[11px] text-slate-500 font-medium mt-1 truncate">
                {highMatchJobsCount > 0 ? (
                  <span className="text-emerald-600">{highMatchJobsCount} strong matches</span>
                ) : (
                  'Compare with a job'
                )}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200/70 shrink-0">
              <Briefcase className="w-5 h-5" />
            </div>
          </div>
        </Card>

        <Card
          hoverEffect
          onClick={() => navigate('/skill-gap')}
          className="p-4 cursor-pointer"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider truncate">
                Skills Verified
              </p>
              <h3 className="text-2xl font-black text-slate-900 mt-1">
                {hasRealAnalyses ? matchedKeywordsCount : '--'}
              </h3>
              <p className="text-[11px] text-slate-500 font-medium mt-1 truncate">
                {hasRealAnalyses ? 'Explore skill roadmap' : 'Awaiting analysis'}
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200/70 shrink-0">
              <Layers className="w-5 h-5" />
            </div>
          </div>
        </Card>
      </div>

      {/* Middle Row: Latest Analysis / Empty State (7 cols) + Top Job Matches (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        {/* Left Column: Latest Analysis Breakdown or Empty State */}
        <div className="lg:col-span-7 flex flex-col">
          {latestAnalysis ? (
            <Card className="flex flex-col justify-between h-full">
              <CardHeader className="flex flex-row items-center justify-between gap-3 py-3.5 px-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Badge variant="primary" size="sm">
                      Latest Analysis
                    </Badge>
                    <span className="text-xs text-slate-400">
                      {formatDate(latestAnalysis.analysisDate)}
                    </span>
                  </div>
                  <CardTitle className="text-sm font-bold mt-1 leading-snug truncate">{latestAnalysis.fileName}</CardTitle>
                  <p className="text-[11px] text-slate-500 truncate">
                    Target: <span className="font-semibold text-slate-700">{latestAnalysis.targetJobTitle}</span>
                  </p>
                </div>

                <Link to={`/results/${latestAnalysis.id}`} className="shrink-0">
                  <Button variant="outline" size="sm" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                    Full Report
                  </Button>
                </Link>
              </CardHeader>

              <CardContent className="space-y-3 pt-0 px-4 pb-3.5">
                {/* Score Pills */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 text-center">
                    <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">Overall</p>
                    <p className="text-base font-black text-indigo-600 mt-0.5">
                      {latestAnalysis.overallScore}/100
                    </p>
                  </div>

                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 text-center">
                    <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">ATS Score</p>
                    <p className="text-base font-black text-emerald-600 mt-0.5">
                      {latestAnalysis.atsScore}%
                    </p>
                  </div>

                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 text-center">
                    <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">Skills</p>
                    <p className="text-base font-black text-slate-800 mt-0.5">
                      {latestAnalysis.skillsScore}%
                    </p>
                  </div>

                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 text-center">
                    <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">Format</p>
                    <p className="text-base font-black text-slate-800 mt-0.5">
                      {latestAnalysis.formatScore}%
                    </p>
                  </div>
                </div>

                {/* Actionable Strengths and Fixes Preview */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-100/70 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Key Strengths
                    </div>
                    <ul className="space-y-1 text-xs text-slate-700">
                      {latestAnalysis.topStrengths.slice(0, 2).map((str, idx) => (
                        <li key={idx} className="flex items-start gap-1.5 truncate">
                          <span className="text-emerald-500 font-bold">•</span>
                          <span className="truncate">{str}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-2.5 rounded-xl bg-amber-50/50 border border-amber-100/70 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800 uppercase tracking-wider">
                      <Target className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      Next Improvements
                    </div>
                    <ul className="space-y-1 text-xs text-slate-700">
                      {latestAnalysis.topImprovements.slice(0, 2).map((imp, idx) => (
                        <li key={idx} className="flex items-start gap-1.5 truncate">
                          <span className="text-amber-500 font-bold">•</span>
                          <span className="truncate">{imp}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            <Card className="p-5 text-center flex flex-col items-center justify-center h-full">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 mb-2">
                <FileSearch className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                No Resume Analyses Yet
              </h3>
              <p className="text-xs text-slate-500 max-w-sm mt-1 leading-relaxed">
                Upload your resume to receive an in-depth ATS diagnostic score, keyword matrix alignment, and tailored bullet point rewrites.
              </p>
              <div className="mt-3">
                <Button
                  size="sm"
                  onClick={() => navigate('/analyze')}
                  leftIcon={<UploadCloud className="w-3.5 h-3.5" />}
                >
                  Analyze Your First Resume
                </Button>
              </div>
            </Card>
          )}
        </div>

        {/* Right Column: Top Job Matches */}
        <div className="lg:col-span-5 flex flex-col">
          <Card className="flex flex-col justify-between h-full">
            <CardHeader className="flex flex-row items-center justify-between py-3 px-4">
              <CardTitle className="text-sm font-bold">Top Job Matches</CardTitle>
              <Link to="/job-match" className="text-xs font-semibold text-indigo-600 hover:underline">
                View All
              </Link>
            </CardHeader>
            <CardContent className="space-y-2 pt-0 px-4 pb-3.5 flex-1 flex flex-col justify-center">
              {scopedJobMatches.length > 0 ? (
                scopedJobMatches.slice(0, 2).map((job) => (
                  <div
                    key={job.id}
                    onClick={() => navigate(`/job-match/${job.id}`)}
                    className="p-2.5 rounded-xl border border-slate-100 hover:border-slate-200 hover:bg-slate-50/70 transition-all cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-slate-900 leading-tight truncate max-w-[190px]">
                          {job.targetRole || job.jobTitle || 'Role Match'}
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[190px]">
                          {job.resumeFileName || 'Analyzed Resume'}
                        </p>
                      </div>
                      <Badge
                        variant={
                          (job.matchScore || job.matchPercentage || 0) >= 80
                            ? 'success'
                            : 'primary'
                        }
                        size="sm"
                      >
                        {job.matchScore || job.matchPercentage || 0}%
                      </Badge>
                    </div>
                    {Array.isArray(job.matchingSkills) && job.matchingSkills.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {job.matchingSkills.slice(0, 3).map((skillItem, i) => {
                          const skillLabel =
                            typeof skillItem === 'string'
                              ? skillItem
                              : (skillItem as { skill?: string } | null)?.skill || '';
                          if (!skillLabel) return null;
                          return (
                            <span
                              key={i}
                              className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded"
                            >
                              {skillLabel}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 text-center space-y-2 my-auto">
                  <p className="text-xs text-slate-500">
                    No job description matches saved yet.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => navigate('/job-match')}
                  >
                    Match Against a Job
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
        </>
      )}
    </div>
  );
};

export default DashboardPage;
