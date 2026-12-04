import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  FileSearch,
  Award,
  Briefcase,
  TrendingUp,
  ArrowRight,
  UploadCloud,
  CheckCircle,
  Sparkles,
  ChevronRight,
  Compass,
  ClipboardList,
  Info,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { DEMO_DASHBOARD_SUMMARY, DEMO_JOB_MATCHES } from '../data/demoData';
import { formatDate } from '../lib/utils';
import { useAuth } from '../context/AuthContext';

export const DemoDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { isAuthenticated } = useAuth();
  const { latestAnalysis } = DEMO_DASHBOARD_SUMMARY;

  const handleAnalyzeClick = () => {
    if (isAuthenticated) {
      navigate('/analyze');
    } else {
      navigate('/login', { state: { from: { pathname: '/analyze' } } });
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-4">
      {/* Demo Mode Banner */}
      <div className="rounded-2xl bg-indigo-50/80 border border-indigo-200/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start sm:items-center gap-2.5">
          <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5 sm:mt-0" />
          <div className="text-xs text-slate-700">
            <span className="font-bold text-indigo-900">Public Demo Mode:</span>{' '}
            Exploring sample resume diagnostics and job match previews. Sign in or create a free account to upload your own resume.
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isAuthenticated ? (
            <Link to="/dashboard">
              <Button size="sm" variant="primary">
                Open My Dashboard
              </Button>
            </Link>
          ) : (
            <>
              <Link to="/login" state={{ from: { pathname: '/dashboard' } }}>
                <Button size="sm" variant="outline">
                  Sign In
                </Button>
              </Link>
              <Link to="/signup" state={{ from: { pathname: '/analyze' } }}>
                <Button size="sm" variant="primary">
                  Create Free Account
                </Button>
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Compact Page Header matching DashboardPage */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200/80">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
              Candidate Demo Dashboard
            </h1>
            <Badge variant="primary" size="sm">
              Sample Preview
            </Badge>
          </div>
          <p className="text-xs text-slate-500">
            Preview how ResumeAI tracks ATS health scores, diagnostic breakdowns, and target job compatibility.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            size="sm"
            onClick={handleAnalyzeClick}
            leftIcon={<UploadCloud className="w-4 h-4" />}
          >
            {isAuthenticated ? 'Upload & Analyze Resume' : 'Sign In to Analyze Resume'}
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
                {DEMO_DASHBOARD_SUMMARY.averageAtsScore}%
              </h3>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5 flex items-center gap-1">
                <TrendingUp className="w-3 h-3 text-emerald-600" />
                <span className="text-emerald-600">Sample benchmark</span>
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
                {DEMO_DASHBOARD_SUMMARY.resumesEvaluated}
              </h3>
              <p className="text-[10px] text-slate-500 mt-0.5">
                Sample scan history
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
                {DEMO_DASHBOARD_SUMMARY.targetRoleMatches}
              </h3>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                <span className="text-emerald-600">1 job &gt; 90% match</span>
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
                {DEMO_DASHBOARD_SUMMARY.skillsVerified}
              </h3>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                Detected in sample
              </p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-100 shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
          </div>
        </Card>
      </div>

      {/* Middle Row: Sample Latest Analysis + Sample Top Job Matches */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
        <div className="lg:col-span-7 flex flex-col">
          <Card className="flex flex-col justify-between h-full">
            <CardHeader className="flex flex-row items-center justify-between py-3 px-4">
              <div>
                <div className="flex items-center gap-2">
                  <Badge variant="primary" size="sm">
                    Sample Analysis
                  </Badge>
                  <span className="text-xs text-slate-400">
                    {formatDate(latestAnalysis.analysisDate)}
                  </span>
                </div>
                <CardTitle className="text-sm font-bold mt-1 leading-snug">
                  {latestAnalysis.fileName}
                </CardTitle>
                <p className="text-[11px] text-slate-500">
                  Targeted for:{' '}
                  <span className="font-semibold text-slate-700">
                    {latestAnalysis.targetJobTitle}
                  </span>
                </p>
              </div>

              <Link to="/demo/analysis">
                <Button
                  variant="outline"
                  size="sm"
                  rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                >
                  Full Report
                </Button>
              </Link>
            </CardHeader>

            <CardContent className="space-y-3 pt-0 px-4 pb-3.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 text-center">
                  <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">
                    Overall
                  </p>
                  <p className="text-base font-black text-indigo-600 mt-0.5">
                    {latestAnalysis.overallScore}/100
                  </p>
                </div>

                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 text-center">
                  <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">
                    ATS Score
                  </p>
                  <p className="text-base font-black text-emerald-600 mt-0.5">
                    {latestAnalysis.atsScore}%
                  </p>
                </div>

                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 text-center">
                  <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">
                    Skills
                  </p>
                  <p className="text-base font-black text-slate-800 mt-0.5">
                    {latestAnalysis.skillsScore}%
                  </p>
                </div>

                <div className="p-2 rounded-xl bg-slate-50 border border-slate-100 text-center">
                  <p className="text-[10px] text-slate-500 font-medium uppercase tracking-wider">
                    Format
                  </p>
                  <p className="text-base font-black text-slate-800 mt-0.5">
                    {latestAnalysis.formatScore}%
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-100/70 space-y-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    Key Strengths
                  </div>
                  <ul className="space-y-1 text-xs text-slate-700">
                    {latestAnalysis.topStrengths.map((str, idx) => (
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
                    {latestAnalysis.topImprovements.map((imp, idx) => (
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
        </div>

        {/* Right Column: Sample Top Job Matches */}
        <div className="lg:col-span-5 flex flex-col">
          <Card className="flex flex-col justify-between h-full">
            <CardHeader className="flex flex-row items-center justify-between py-3 px-4">
              <CardTitle className="text-sm font-bold">Sample Job Matches</CardTitle>
              <Link to="/demo/job-match" className="text-xs font-semibold text-indigo-600 hover:underline">
                Explore Demo
              </Link>
            </CardHeader>
            <CardContent className="space-y-2 pt-0 px-4 pb-3.5 flex-1 flex flex-col justify-center">
              {DEMO_JOB_MATCHES.map((job) => (
                <div
                  key={job.id}
                  onClick={() => navigate('/demo/job-match')}
                  className="p-2.5 rounded-xl border border-slate-100 hover:border-slate-200 hover:bg-slate-50/70 transition-all cursor-pointer space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 leading-tight truncate max-w-[210px]">
                        {job.targetRole}
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[210px]">
                        {job.resumeFileName}
                      </p>
                    </div>
                    <Badge
                      variant={(job.matchScore || 0) >= 80 ? 'success' : 'primary'}
                      size="sm"
                    >
                      {job.matchScore}%
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {job.matchingSkills.slice(0, 3).map((item, i) => (
                      <span
                        key={i}
                        className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded"
                      >
                        {item.skill}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Bottom Row: Feature Preview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-3.5 rounded-2xl bg-gradient-to-br from-indigo-950 via-slate-900 to-indigo-900 text-white flex flex-col justify-between shadow-xs border border-indigo-900/60">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-300 uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>Job Match Check</span>
            </div>
            <h4 className="text-xs font-bold text-white mt-1">Have a job posting in mind?</h4>
            <p className="text-[11px] text-indigo-200/80 mt-1 line-clamp-2 leading-relaxed">
              Preview how ResumeAI compares a resume against job descriptions to surface missing keywords.
            </p>
          </div>
          <div className="pt-2.5">
            <Link to="/demo/job-match">
              <Button
                size="sm"
                variant="primary"
                className="w-full bg-indigo-500 hover:bg-indigo-600 text-white text-xs py-1.5 h-auto"
              >
                Preview Job Match
              </Button>
            </Link>
          </div>
        </div>

        <Card className="p-3.5 bg-indigo-50/50 border-indigo-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-900">
              <Award className="w-3.5 h-3.5 text-indigo-600" />
              <span>Resume Analysis</span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
              Inspect a complete sample ATS breakdown with section scores, missing keywords, and prioritized fixes.
            </p>
          </div>
          <div className="pt-2.5">
            <Link
              to="/demo/analysis"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              View Sample Analysis <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </Card>

        <Card className="p-3.5 bg-gradient-to-br from-indigo-50/60 to-purple-50/40 border-indigo-100 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-900">
              <Compass className="w-3.5 h-3.5 text-indigo-600" />
              <span>Skill Gap Roadmap</span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
              Compare your resume skills with target role benchmarks and build a personalized 4-stage learning plan.
            </p>
          </div>
          <div className="pt-2.5">
            <Link
              to={isAuthenticated ? '/skill-gap' : '/login'}
              state={isAuthenticated ? undefined : { from: { pathname: '/skill-gap' } }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              {isAuthenticated ? 'Open Skill Gap Analysis' : 'Sign In for Skill Gap'} <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </Card>

        <Card className="p-3.5 bg-gradient-to-br from-slate-50 to-indigo-50/30 border-slate-200 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-900">
              <ClipboardList className="w-3.5 h-3.5 text-indigo-600" />
              <span>ATS Knowledge Hub</span>
            </div>
            <p className="text-[11px] text-slate-600 mt-1 line-clamp-2 leading-relaxed">
              Test your resume text in our browser-side ATS parsing sandbox and explore formatting guidelines.
            </p>
          </div>
          <div className="pt-2.5">
            <Link
              to="/help"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              Open Knowledge Hub <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default DemoDashboardPage;
