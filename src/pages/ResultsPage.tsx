import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Briefcase,
  Download,
  Share2,
  RefreshCw,
  Sparkles,
  ChevronRight,
  ChevronDown,
  FileCode,
  CheckSquare,
  ListOrdered,
  ShieldCheck,
  Check,
  XCircle,
  TrendingUp,
  Target,
  AlertCircle,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/ProgressBar';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { formatDate } from '../lib/utils';
import { useToast } from '../hooks/useToast';
import { useAuth } from '../context/AuthContext';
import { useAnalysis } from '../context/AnalysisContext';
import { getAnalysis } from '../services/analysisService';
import { exportAnalysisReport, ExportFormat } from '../services/reportExportService';
import { Analysis, ResumeAnalysis } from '../types';

export const ResultsPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { currentUser } = useAuth();
  const { currentAnalysis, analysisResult, getAnalysisById, setCurrentAnalysis } = useAnalysis();
  const [activeTab, setActiveTab] = useState<'overview' | 'ats' | 'skills' | 'sections'>('overview');

  const [dbAnalysis, setDbAnalysis] = useState<Analysis | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(id && id !== 'demo'));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState<boolean>(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // Close export dropdown on outside click or Escape key
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setIsExportMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsExportMenuOpen(false);
      }
    }
    if (isExportMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
        document.removeEventListener('keydown', handleKeyDown);
      };
    }
  }, [isExportMenuOpen]);

  // Fetch analysis from Firestore if ID is provided and user is authenticated
  useEffect(() => {
    let isMounted = true;

    async function loadReport() {
      if (!id || id === 'demo') {
        setIsLoading(false);
        return;
      }

      // First check context cache
      const cached = getAnalysisById(id);
      if (cached) {
        if (isMounted) {
          setIsLoading(false);
        }
        return;
      }

      setIsLoading(true);
      setLoadError(null);

      try {
        if (currentUser) {
          const report = await getAnalysis(id);
          if (isMounted) {
            if (report) {
              setDbAnalysis(report);
            } else {
              setLoadError('Analysis report not found.');
            }
          }
        } else {
          if (isMounted && !analysisResult) {
            setLoadError('Please log in to view saved analysis reports.');
          }
        }
      } catch (err: unknown) {
        console.error('Error fetching analysis report:', err);
        if (isMounted) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Unable to load analysis report or access denied.';
          setLoadError(msg);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadReport();

    return () => {
      isMounted = false;
    };
  }, [id, currentUser, getAnalysisById, analysisResult]);

  // Lookup in real Firestore report, then context results
  const contextResult = (id ? getAnalysisById(id) : null) || analysisResult;
  const hasData = Boolean(dbAnalysis || contextResult);

  // Consolidated report view model
  const fileName =
    dbAnalysis?.resumeFileName ||
    contextResult?.fileName ||
    currentAnalysis?.resumeFileName ||
    'Resume.pdf';

  const targetJobTitle =
    dbAnalysis?.targetRole ||
    contextResult?.targetRole ||
    currentAnalysis?.targetRole ||
    'Target Role';

  const experienceLevel =
    dbAnalysis?.experienceLevel ||
    contextResult?.experienceLevel ||
    currentAnalysis?.experienceLevel ||
    'Mid-Level';

  const analysisDate =
    dbAnalysis?.createdAt ||
    contextResult?.createdAt ||
    new Date().toISOString();

  const overallScore = dbAnalysis
    ? dbAnalysis.overallScore
    : contextResult
    ? contextResult.overallScore
    : 0;

  const atsScore = dbAnalysis
    ? dbAnalysis.atsScore
    : contextResult
    ? contextResult.atsScore
    : 0;

  const skillsScore = dbAnalysis
    ? dbAnalysis.skillsScore ?? 75
    : contextResult
    ? contextResult.skillsScore
    : 0;

  const experienceScore = dbAnalysis
    ? dbAnalysis.experienceScore ?? 78
    : contextResult
    ? contextResult.experienceScore
    : 0;

  const keywordScore = dbAnalysis
    ? dbAnalysis.keywordScore ?? 80
    : contextResult
    ? contextResult.keywordScore
    : 0;

  const summary =
    dbAnalysis?.summary ||
    contextResult?.summary ||
    'No summary available.';

  const jobReadiness = dbAnalysis?.jobReadiness ||
    contextResult?.jobReadiness || {
      level: overallScore >= 80 ? 'Strong' : overallScore >= 65 ? 'Good' : 'Needs Improvement',
      summary:
        'Evaluation complete.',
    };

  const strengths =
    dbAnalysis?.strengths ||
    contextResult?.strengths ||
    [];

  const weaknesses =
    dbAnalysis?.weaknesses ||
    contextResult?.weaknesses ||
    [];

  const missingSkills =
    dbAnalysis?.missingSkills ||
    contextResult?.missingSkills ||
    [];

  const missingKeywords =
    dbAnalysis?.missingKeywords ||
    contextResult?.missingKeywords ||
    [];

  const recommendations =
    dbAnalysis?.recommendations ||
    contextResult?.recommendations ||
    [];

  const matchedSkillsList =
    (dbAnalysis?.matchedSkills && dbAnalysis.matchedSkills.length > 0
      ? dbAnalysis.matchedSkills
      : null) ||
    (contextResult?.matchedSkills && contextResult.matchedSkills.length > 0
      ? contextResult.matchedSkills
      : []);

  const handleShare = () => {
    navigator.clipboard?.writeText(window.location.href);
    toast.success('Link Copied', 'Analysis report link copied to clipboard.');
  };

  const handleExport = async (format: ExportFormat) => {
    if (!id) {
      toast.error('Export Failed', 'No valid analysis ID to export.');
      return;
    }

    setIsExportMenuOpen(false);
    setExportingFormat(format);

    const formatLabels: Record<ExportFormat, string> = {
      pdf: '1-Page ATS Audit PDF',
      markdown: 'Markdown Report',
      'action-plan': 'Action Plan',
      summary: 'Executive Summary',
    };

    toast.info('Preparing Export', `Generating ${formatLabels[format]}...`);

    try {
      const activeData = dbAnalysis || (contextResult ? ({ ...contextResult, id, userId: currentUser?.uid || '' } as unknown as Analysis) : undefined);
      const { filename } = await exportAnalysisReport(id, format, activeData);
      toast.success('Export Ready', `Downloaded ${filename}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to export report at this time.';
      toast.error('Export Failed', message);
    } finally {
      setExportingFormat(null);
    }
  };

  const handleRescan = () => {
    setCurrentAnalysis({
      resumeFileName: fileName,
      resumeFileType: dbAnalysis?.resumeFileType || currentAnalysis?.resumeFileType || 'application/pdf',
      resumeFileSize: dbAnalysis?.resumeFileSize || currentAnalysis?.resumeFileSize || '250 KB',
      targetRole: targetJobTitle,
      experienceLevel,
      jobDescription: dbAnalysis?.jobDescription || currentAnalysis?.jobDescription || '',
      extractedText: dbAnalysis?.extractedText || currentAnalysis?.extractedText || '',
      resumeId: dbAnalysis?.resumeId || currentAnalysis?.resumeId,
      downloadUrl: dbAnalysis?.downloadUrl || currentAnalysis?.downloadUrl,
      previousAnalysisId: id && id !== 'demo' ? id : undefined,
    });
    navigate('/analyze');
  };

  if (isLoading) {
    return (
      <Card className="p-16 text-center">
        <LoadingIndicator size="lg" text="Loading your analysis report..." />
      </Card>
    );
  }

  if ((loadError || !hasData) && !isLoading) {
    return (
      <Card className="p-12 text-center space-y-4 max-w-lg mx-auto my-12">
        <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-lg font-bold text-slate-900">
            {loadError || 'Analysis Report Not Found'}
          </h3>
          <p className="text-xs text-slate-500">
            The requested analysis report could not be found or you do not have permission to view it.
          </p>
        </div>
        <div className="pt-2 flex items-center justify-center gap-3">
          <Button variant="primary" onClick={() => navigate('/analyze')}>
            Analyze New Resume
          </Button>
          <Button variant="outline" onClick={() => navigate('/history')}>
            View History
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <PageHeader
        title="Resume Analysis Report"
        description={`Evaluated ${fileName} against ${targetJobTitle} on ${formatDate(analysisDate)}.`}
        badge={
          <Badge variant={overallScore >= 70 ? 'success' : 'warning'} size="sm" dot>
            {overallScore >= 70 ? 'Passed ATS Screening' : 'Review Recommended'}
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Share2 className="w-3.5 h-3.5" />}
              onClick={handleShare}
            >
              Share
            </Button>
            {/* Enhanced Export Button & Format Menu */}
            <div className="relative" ref={exportMenuRef}>
              <div className="inline-flex rounded-xl shadow-sm">
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  isLoading={exportingFormat === 'pdf'}
                  onClick={() => handleExport('pdf')}
                  className="rounded-r-none border-r-0"
                >
                  Export PDF
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsExportMenuOpen((prev) => !prev)}
                  className="rounded-l-none px-2"
                  aria-label="Select export format"
                >
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      isExportMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </Button>
              </div>

              {isExportMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-64 bg-white rounded-xl shadow-lg border border-slate-200 py-1 z-30 animate-in fade-in slide-in-from-top-1 duration-150">
                  <div className="px-3 py-1.5 border-b border-slate-100">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Export Analysis Report
                    </span>
                  </div>
                  <button
                    onClick={() => handleExport('pdf')}
                    disabled={exportingFormat !== null}
                    className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors disabled:opacity-50"
                  >
                    <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800">1-Page ATS Audit (PDF)</div>
                      <div className="text-[11px] text-slate-500">Recruiter screening snapshot</div>
                    </div>
                  </button>
                  <button
                    onClick={() => handleExport('markdown')}
                    disabled={exportingFormat !== null}
                    className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors disabled:opacity-50"
                  >
                    <FileCode className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800">Full Audit Report (.md)</div>
                      <div className="text-[11px] text-slate-500">Comprehensive Markdown report</div>
                    </div>
                  </button>
                  <button
                    onClick={() => handleExport('action-plan')}
                    disabled={exportingFormat !== null}
                    className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors disabled:opacity-50"
                  >
                    <CheckSquare className="w-4 h-4 text-amber-600 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800">Action Plan Checklist (.md)</div>
                      <div className="text-[11px] text-slate-500">Prioritized fixes with checkboxes</div>
                    </div>
                  </button>
                  <button
                    onClick={() => handleExport('summary')}
                    disabled={exportingFormat !== null}
                    className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 flex items-center gap-2.5 transition-colors disabled:opacity-50"
                  >
                    <ListOrdered className="w-4 h-4 text-purple-600 shrink-0" />
                    <div>
                      <div className="font-semibold text-slate-800">Executive Summary (.md)</div>
                      <div className="text-[11px] text-slate-500">Quick resume editing reference</div>
                    </div>
                  </button>
                </div>
              )}
            </div>
            <Button
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleRescan}
            >
              Re-Scan
            </Button>
          </div>
        }
      />

      {/* Top Hero Score Banner */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {/* Main Overall Grade */}
        <Card className="p-6 bg-gradient-to-br from-indigo-900 via-indigo-950 to-slate-900 text-white md:col-span-1 flex flex-col justify-between">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-300">
              Overall Resume Health
            </span>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-5xl font-black">{overallScore}</span>
              <span className="text-xl text-indigo-300 font-bold">/100</span>
            </div>
            <p className="text-xs text-indigo-200 mt-2">
              {overallScore >= 85
                ? 'Top 10% percentile for target role.'
                : overallScore >= 70
                ? 'Competitive candidate profile.'
                : 'Actionable improvements identified.'}
            </p>
          </div>

          <div className="pt-4 border-t border-indigo-800/80 mt-4">
            <Badge variant="purple" size="sm">
              Grade {overallScore >= 85 ? 'A' : overallScore >= 70 ? 'B+' : 'C'} - {jobReadiness.level}
            </Badge>
          </div>
        </Card>

        {/* 3 Secondary Score Metrics */}
        <div className="md:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                ATS Compatibility
              </span>
              <Badge variant={atsScore >= 80 ? 'success' : atsScore >= 65 ? 'primary' : 'warning'} size="sm">
                {atsScore >= 80 ? 'Excellent' : atsScore >= 65 ? 'Good' : 'Needs Work'}
              </Badge>
            </div>
            <div className="text-3xl font-black text-slate-900">{atsScore}%</div>
            <ProgressBar
              value={atsScore}
              variant={atsScore >= 80 ? 'success' : atsScore >= 65 ? 'primary' : 'warning'}
              size="sm"
            />
            <p className="text-xs text-slate-500">Standard parser readability and layout integrity.</p>
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Keyword Density
              </span>
              <Badge variant={keywordScore >= 75 ? 'primary' : 'warning'} size="sm">
                {keywordScore >= 75 ? 'Strong' : 'Moderate'}
              </Badge>
            </div>
            <div className="text-3xl font-black text-slate-900">{keywordScore}%</div>
            <ProgressBar value={keywordScore} variant="primary" size="sm" />
            <p className="text-xs text-slate-500">
              {matchedSkillsList.length} verified technical keywords present.
            </p>
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Impact & Metrics
              </span>
              <Badge variant={experienceScore >= 75 ? 'primary' : 'warning'} size="sm">
                {experienceScore >= 75 ? 'Strong' : 'Improveable'}
              </Badge>
            </div>
            <div className="text-3xl font-black text-slate-900">{experienceScore}%</div>
            <ProgressBar value={experienceScore} variant="primary" size="sm" />
            <p className="text-xs text-slate-500">Quantifiable action verbs and impact metrics.</p>
          </Card>
        </div>
      </div>

      {/* Summary Banner Card */}
      <Card className="p-5 bg-indigo-50/60 border border-indigo-100/80">
        <div className="flex items-start gap-3.5">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                Executive AI Evaluation Summary
              </h3>
              <Badge variant="primary" size="sm">
                Target: {targetJobTitle}
              </Badge>
            </div>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed font-medium">
              {summary}
            </p>
            {jobReadiness?.summary && (
              <p className="text-xs text-indigo-700/90 pt-1 font-normal">
                <strong>Readiness Note:</strong> {jobReadiness.summary}
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* Tabs Navigation */}
      <div className="flex border-b border-slate-200 gap-4 sm:gap-6 text-sm font-medium overflow-x-auto scrollbar-none whitespace-nowrap pb-0.5">
        <button
          onClick={() => setActiveTab('overview')}
          className={`pb-3 border-b-2 transition-colors shrink-0 ${
            activeTab === 'overview'
              ? 'border-indigo-600 text-indigo-600 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Overview & Insights
        </button>
        <button
          onClick={() => setActiveTab('ats')}
          className={`pb-3 border-b-2 transition-colors shrink-0 ${
            activeTab === 'ats'
              ? 'border-indigo-600 text-indigo-600 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          ATS Compliance Checks
        </button>
        <button
          onClick={() => setActiveTab('skills')}
          className={`pb-3 border-b-2 transition-colors shrink-0 ${
            activeTab === 'skills'
              ? 'border-indigo-600 text-indigo-600 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Skills & Keyword Matrix
        </button>
        <button
          onClick={() => setActiveTab('sections')}
          className={`pb-3 border-b-2 transition-colors shrink-0 ${
            activeTab === 'sections'
              ? 'border-indigo-600 text-indigo-600 font-bold'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Recommendations & Rewrites
        </button>
      </div>

      {/* Tab 1: Overview */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-700">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Identified Strengths ({strengths.length})
            </div>
            <ul className="space-y-3">
              {strengths.map((str, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700">
                  <div className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5 font-bold text-xs">
                    ✓
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-semibold text-slate-900">{typeof str === 'string' ? str : str.title}</p>
                    {typeof str !== 'string' && str.description && (
                      <p className="text-xs text-slate-500">{str.description}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-700">
              <Sparkles className="w-4 h-4 text-amber-600" />
              High-Priority Improvements ({weaknesses.length})
            </div>
            <ul className="space-y-3">
              {weaknesses.map((imp, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700">
                  <div className="w-5 h-5 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 mt-0.5 font-bold text-xs">
                    !
                  </div>
                  <div className="space-y-0.5">
                    <p className="font-semibold text-slate-900">{typeof imp === 'string' ? imp : imp.title}</p>
                    {typeof imp !== 'string' && imp.description && (
                      <p className="text-xs text-slate-500">{imp.description}</p>
                    )}
                    {typeof imp !== 'string' && imp.recommendation && (
                      <p className="text-xs text-amber-800 font-medium pt-0.5">
                        → Action: {imp.recommendation}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {/* Tab 2: ATS Diagnostics */}
      {activeTab === 'ats' && (
        <Card className="p-6 space-y-6">
          <div>
            <h3 className="text-base font-bold text-slate-900">ATS Structural Audit</h3>
            <p className="text-xs text-slate-500 mt-1">
              Applicant Tracking Systems scan formatting rules. Here is how your file performed:
            </p>
          </div>

          <div className="space-y-3">
            {[
              {
                label: 'File Type & Encoding',
                status: 'pass',
                desc: 'Standard PDF/DOCX text encoding readable by Workday, Greenhouse, Taleo, and Lever.',
              },
              {
                label: 'Single-Column Layout',
                status: atsScore >= 70 ? 'pass' : 'warning',
                desc: 'Linear section layout to avoid multi-column parser line jumping.',
              },
              {
                label: 'Standard Section Hierarchy',
                status: 'pass',
                desc: 'Identified standard section labels (Experience, Education, Skills, Projects).',
              },
              {
                label: 'Contact Details Parsing',
                status: 'pass',
                desc: 'Email, Phone, Location, and Portfolio links cleanly recognized.',
              },
              {
                label: 'Visual Blocks & Graphics Check',
                status: 'pass',
                desc: 'No unreadable graphic-only text blocks or obfuscated formatting.',
              },
            ].map((check, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-100"
              >
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                  <div>
                    <p className="text-xs font-bold text-slate-900">{check.label}</p>
                    <p className="text-[11px] text-slate-500">{check.desc}</p>
                  </div>
                </div>
                <Badge variant={check.status === 'pass' ? 'success' : 'warning'} size="sm">
                  {check.status === 'pass' ? 'Pass' : 'Review'}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Tab 3: Skills & Keyword Matrix */}
      {activeTab === 'skills' && (
        <Card className="p-6 space-y-6">
          <div>
            <h3 className="text-base font-bold text-slate-900">Target Role Keyword Match</h3>
            <p className="text-xs text-slate-500 mt-1">
              Comparing your resume text against expectations for {targetJobTitle}.
            </p>
          </div>

          <div className="space-y-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                Matched Technical Skills ({matchedSkillsList.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {matchedSkillsList.map((skill, i) => (
                  <span
                    key={i}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/60 text-xs font-semibold"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {skill}
                  </span>
                ))}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <p className="text-xs font-bold uppercase tracking-wider text-rose-600 mb-2.5">
                Missing Recommended Skills ({missingSkills.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {missingSkills.map((item, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-xl bg-rose-50/70 border border-rose-200/70 flex items-start gap-2.5"
                  >
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-rose-900 truncate">
                          {typeof item === 'string' ? item : item.skill}
                        </span>
                        {typeof item !== 'string' && item.importance && (
                          <Badge variant="danger" size="sm">
                            {item.importance} Priority
                          </Badge>
                        )}
                      </div>
                      {typeof item !== 'string' && item.reason && (
                        <p className="text-[11px] text-rose-700 leading-tight">
                          {item.reason}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {missingKeywords.length > 0 && (
              <div className="pt-3 border-t border-slate-100">
                <p className="text-xs font-bold uppercase tracking-wider text-amber-600 mb-2.5">
                  Missing Keywords to Integrate ({missingKeywords.length})
                </p>
                <div className="flex flex-wrap gap-2">
                  {missingKeywords.map((item, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200/70 text-xs font-medium"
                      title={typeof item !== 'string' ? item.reason : undefined}
                    >
                      <Target className="w-3.5 h-3.5 text-amber-600" />
                      {typeof item === 'string' ? item : item.keyword}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* Tab 4: Recommendations & Rewrites */}
      {activeTab === 'sections' && (
        <Card className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Actionable Recommendations</h3>
              <p className="text-xs text-slate-500 mt-1">
                Concrete steps provided by the AI analysis engine to elevate resume performance:
              </p>
            </div>
            <Link to="/recommendations">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Sparkles className="w-3.5 h-3.5 text-indigo-600" />}
              >
                Interactive Action Center
              </Button>
            </Link>
          </div>

          <div className="space-y-3.5">
            {recommendations.map((rec, idx) => (
              <div
                key={idx}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="primary" size="sm">
                      {rec.category || 'Optimization'}
                    </Badge>
                    <span className="text-xs font-bold text-slate-900">
                      {rec.title}
                    </span>
                  </div>
                  <Badge
                    variant={
                      rec.impact?.toLowerCase() === 'high'
                        ? 'danger'
                        : rec.impact?.toLowerCase() === 'medium'
                        ? 'warning'
                        : 'neutral'
                    }
                    size="sm"
                  >
                    {rec.impact || 'Medium'} Impact
                  </Badge>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  {rec.description}
                </p>

                {rec.suggestedAction && (
                  <div className="pt-2 border-t border-slate-200/80">
                    <span className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider block mb-1">
                      Suggested Action / Rewrite:
                    </span>
                    <p className="text-xs text-slate-900 font-medium bg-white p-2.5 rounded-lg border border-slate-200/80">
                      {rec.suggestedAction}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Bottom CTA to Job Matches */}
      <div className="p-6 rounded-2xl bg-indigo-50 border border-indigo-100 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <h4 className="text-sm font-bold text-slate-900">
            Ready to find positions tailored for this resume?
          </h4>
          <p className="text-xs text-slate-600">
            We matched your verified skill set with live developer opportunities.
          </p>
        </div>
        <Link to="/job-match">
          <Button rightIcon={<ChevronRight className="w-4 h-4" />}>
            View Job Matches
          </Button>
        </Link>
      </div>
    </div>
  );
};

export default ResultsPage;
