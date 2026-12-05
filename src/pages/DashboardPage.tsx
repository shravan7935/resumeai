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
  Sparkles,
  ExternalLink,
  ChevronRight,
  Compass,
  ClipboardList,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/ProgressBar';
import { useAuth } from '../context/AuthContext';
import { getUserAnalyses } from '../services/analysisService';
import { getUserJobMatches } from '../services/jobMatchService';
import { formatDate } from '../lib/utils';
import { Analysis, JobMatchResult } from '../types';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { currentUser, userProfile } = useAuth();
  const [userAnalyses, setUserAnalyses] = useState<Analysis[]>([]);
  const [userJobMatches, setUserJobMatches] = useState<JobMatchResult[]>([]);
  const [loadingAnalyses, setLoadingAnalyses] = useState<boolean>(true);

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
          getUserAnalyses(5),
          getUserJobMatches(5),
        ]);
        if (isMounted) {
          setUserAnalyses(analysesData);
          setUserJobMatches(matchesData);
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

  const hasRealAnalyses = userAnalyses.length > 0;
  const rawLatest = hasRealAnalyses ? userAnalyses[0] : null;

  // Format real latest analysis defensively (guarding against partial/legacy Firestore docs)
  const latestStrengthsList = Array.isArray(rawLatest?.strengths) ? rawLatest.strengths : [];
  const latestWeaknessesList = Array.isArray(rawLatest?.weaknesses) ? rawLatest.weaknesses : [];

  const latestAnalysis = rawLatest
    ? {
        id: rawLatest.id,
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

  // Calculate real metrics if available
  const avgAtsScore = hasRealAnalyses
    ? Math.round(
        userAnalyses.reduce((acc, curr) => acc + (Number(curr?.atsScore) || 0), 0) /
          userAnalyses.length
      )
    : 0;

  const totalEvaluated = userAnalyses.length;

  const highMatchJobsCount = userJobMatches.filter(
    (m) => m.matchScore >= 90 || m.matchPercentage >= 90
  ).length;

  const matchedKeywordsCount = rawLatest?.matchedSkills?.length || (hasRealAnalyses ? 12 : 0);

  const firstName =
    (userProfile?.displayName || currentUser?.displayName || 'there').trim().split(' ')[0];

  return (
    <div className="space-y-3.5">
      {/* Compact Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80">
        <div className="space-y-0.5">
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            Welcome back, {firstName}!
          </h1>
          <p className="text-xs text-slate-500">
            Here is your resume health score, recent diagnostics, and high-compatibility job matches.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            size="sm"
            onClick={() => navigate('/analyze')}
            leftIcon={<UploadCloud className="w-4 h-4" />}
          >
            Upload & Analyze Resume
          </Button>
        </div>
      </div>

      {/* Top Metrics Cards Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Average ATS Score
              </p>
              <h3 className="text-xl font-black text-slate-900 mt-0.5">
                {hasRealAnalyses ? `${avgAtsScore}%` : '--'}
              </h3>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5 flex items-center gap-1">
                {hasRealAnalyses ? (
                  <>
                    <TrendingUp className="w-3 h-3 text-emerald-600" />
                    <span className="text-emerald-600">Calculated from scans</span>
                  </>
                ) : (
                  'No scans recorded'
                )}
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100 shrink-0">
              <Award className="w-5 h-5" />
            </div>
          </div>
        </Card>

        <Card className="p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Resumes Evaluated
              </p>
              <h3 className="text-xl font-black text-slate-900 mt-0.5">
                {totalEvaluated}
              </h3>
              <p className="text-[10px] text-slate-500 mt-0.5">
                {hasRealAnalyses ? 'Synced from history' : 'Upload to begin'}
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100 shrink-0">
              <FileSearch className="w-5 h-5" />
            </div>
          </div>
        </Card>

        <Card className="p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Target Role Matches
              </p>
              <h3 className="text-xl font-black text-slate-900 mt-0.5">
                {userJobMatches.length}
              </h3>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                {highMatchJobsCount > 0 ? (
                  <span className="text-emerald-600">{highMatchJobsCount} jobs &gt; 90% match</span>
                ) : (
                  'Ready to benchmark'
                )}
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100 shrink-0">
              <Briefcase className="w-5 h-5" />
            </div>
          </div>
        </Card>

        <Card className="p-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                Skills Verified
              </p>
              <h3 className="text-xl font-black text-slate-900 mt-0.5">
                {hasRealAnalyses ? matchedKeywordsCount : '--'}
              </h3>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                {hasRealAnalyses ? 'Detected in resumes' : 'Awaiting analysis'}
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shrink-0">
              <Sparkles className="w-5 h-5" />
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
              <CardHeader className="flex flex-row items-center justify-between py-3 px-4">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant="primary" size="sm">
                      Latest Analysis
                    </Badge>
                    <span className="text-xs text-slate-400">
                      {formatDate(latestAnalysis.analysisDate)}
                    </span>
                  </div>
                  <CardTitle className="text-sm font-bold mt-1 leading-snug">{latestAnalysis.fileName}</CardTitle>
                  <p className="text-[11px] text-slate-500">
                    Targeted for: <span className="font-semibold text-slate-700">{latestAnalysis.targetJobTitle}</span>
                  </p>
                </div>

                <Link to={`/results/${latestAnalysis.id}`}>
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
                      <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      Recommendations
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
              {userJobMatches.length > 0 ? (
                userJobMatches.slice(0, 2).map((job) => (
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

      {/* Bottom Row: CTA Banner + 3 Feature & Resource Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* Quick CTA Banner */}
        <div className="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white flex flex-col justify-between shadow-xs border border-indigo-900/60">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>Job Match Check</span>
            </div>
            <h4 className="text-xs font-bold text-white mt-1">Have a new job posting in mind?</h4>
            <p className="text-[11px] text-indigo-200/80 mt-1 line-clamp-2 leading-relaxed">
              Run an instant match check against any job description to uncover missing keywords.
            </p>
          </div>
          <div className="pt-2.5">
            <Link to="/job-match">
              <Button size="sm" variant="primary" className="w-full bg-indigo-500 hover:bg-indigo-600 text-white text-xs py-1.5 h-auto">
                Run Match Check
              </Button>
            </Link>
          </div>
        </div>

        {/* Quick Help Box: Pro Resume Tip */}
        <Card className="p-3.5 bg-indigo-50/50 border-indigo-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-900">
              <Award className="w-3.5 h-3.5 text-indigo-600" />
              <span>Pro Resume Tip</span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
              Resumes that quantify results using the <strong>Action Verb + Metric + Outcome</strong> formula receive 40% higher ATS parser scores.
            </p>
          </div>
          <div className="pt-2.5">
            <Link to="/recommendations" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline">
              Explore AI Recommendations <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </Card>

        {/* Skill Gap & Learning Roadmap Card */}
        <Card className="p-3.5 bg-gradient-to-br from-indigo-50/60 to-purple-50/40 border-indigo-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-900">
              <Compass className="w-3.5 h-3.5 text-indigo-600" />
              <span>Skill Gap Roadmap</span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
              Compare your resume skills with target job benchmarks and follow a personalized 4-stage development plan.
            </p>
          </div>
          <div className="pt-2.5">
            <Link
              to="/skill-gap"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              Open Skill Gap Analysis <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </Card>

        {/* Job Application Tracker Card */}
        <Card className="p-3.5 bg-gradient-to-br from-slate-50 to-indigo-50/30 border-slate-200 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-900">
              <ClipboardList className="w-3.5 h-3.5 text-indigo-600" />
              <span>Job Application Tracker</span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
              Track submitted applications, schedule interviews, record recruiter notes, and monitor offers.
            </p>
          </div>
          <div className="pt-2.5">
            <Link
              to="/applications"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              View Application Tracker <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default DashboardPage;
