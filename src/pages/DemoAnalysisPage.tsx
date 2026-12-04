import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  UploadCloud,
  ArrowLeft,
  Info,
  Target,
  TrendingUp,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/ProgressBar';
import { DEMO_RESUME_ANALYSIS } from '../data/demoData';
import { useAuth } from '../context/AuthContext';

export const DemoAnalysisPage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const [activeTab, setActiveTab] = useState<'overview' | 'ats' | 'skills' | 'recommendations'>('overview');
  const report = DEMO_RESUME_ANALYSIS;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Public Demo Notice + Auth CTA */}
      <div className="rounded-2xl bg-indigo-50/80 border border-indigo-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-700 leading-relaxed">
            <span className="font-bold text-indigo-900">Sample Resume Analysis Preview:</span>{' '}
            Uploading your own PDF or DOCX resume and running personalized AI diagnostics requires a free account so your files remain private and secure.
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isAuthenticated ? (
            <Link to="/analyze">
              <Button size="sm" leftIcon={<UploadCloud className="w-3.5 h-3.5" />}>
                Analyze My Resume
              </Button>
            </Link>
          ) : (
            <>
              <Link to="/login" state={{ from: { pathname: '/analyze' } }}>
                <Button size="sm" variant="outline">
                  Sign In
                </Button>
              </Link>
              <Link to="/signup" state={{ from: { pathname: '/analyze' } }}>
                <Button size="sm" leftIcon={<UploadCloud className="w-3.5 h-3.5" />}>
                  Analyze Your Resume Free
                </Button>
              </Link>
            </>
          )}
        </div>
      </div>

      <PageHeader
        title="Sample Resume Analysis Report"
        description={`Sample diagnostic preview for ${report.fileName} (${report.targetRole}).`}
        badge={
          <Badge variant="success" size="sm" dot>
            Sample ATS Report
          </Badge>
        }
        actions={
          <div className="flex items-center gap-2">
            <Link to="/demo">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
                Demo Dashboard
              </Button>
            </Link>
            <Link to="/demo/job-match">
              <Button variant="outline" size="sm" leftIcon={<Target className="w-3.5 h-3.5" />}>
                Preview Job Match
              </Button>
            </Link>
          </div>
        }
      />

      {/* Score Overview Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="p-5 flex items-center justify-between">
          <div className="space-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Overall Resume Score
            </span>
            <div className="text-3xl font-black text-indigo-600">{report.overallScore}/100</div>
            <p className="text-xs text-slate-500">{report.jobReadiness.level} Readiness</p>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
            <Award className="w-6 h-6" />
          </div>
        </Card>

        <Card className="p-5 space-y-2.5">
          <div className="flex justify-between text-xs font-bold text-slate-700">
            <span>ATS Compatibility</span>
            <span className="text-emerald-600">{report.atsScore}%</span>
          </div>
          <ProgressBar value={report.atsScore} size="sm" variant="success" />
          <p className="text-xs text-slate-500">Single-column structure &amp; clean headings</p>
        </Card>

        <Card className="p-5 space-y-2.5">
          <div className="flex justify-between text-xs font-bold text-slate-700">
            <span>Skills &amp; Keyword Coverage</span>
            <span className="text-indigo-600">{report.skillsScore}%</span>
          </div>
          <ProgressBar value={report.skillsScore} size="sm" variant="primary" />
          <p className="text-xs text-slate-500">{report.matchedSkills?.length || 0} matched skills identified</p>
        </Card>
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'ats', label: 'ATS & Formatting' },
            { id: 'skills', label: 'Skills & Keywords' },
            { id: 'recommendations', label: 'Action Plan' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Key Strengths
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {report.strengths.map((item, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-100 space-y-1">
                  <p className="text-xs font-bold text-slate-900">{item.title}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Improvement Opportunities
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {report.weaknesses.map((item, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-amber-50/50 border border-amber-100 space-y-1">
                  <p className="text-xs font-bold text-slate-900">{item.title}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'ats' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-indigo-600" />
              Diagnostic Summary
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-slate-700 leading-relaxed">{report.summary}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">ATS Parsing</p>
                <p className="text-lg font-black text-emerald-600 mt-0.5">{report.atsScore}%</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Formatting</p>
                <p className="text-lg font-black text-indigo-600 mt-0.5">{report.formattingScore}%</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Experience</p>
                <p className="text-lg font-black text-slate-800 mt-0.5">{report.experienceScore}%</p>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <p className="text-[11px] font-semibold text-slate-500 uppercase">Keywords</p>
                <p className="text-lg font-black text-slate-800 mt-0.5">{report.keywordScore}%</p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {activeTab === 'skills' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold">Matched Skills</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {(report.matchedSkills || []).map((skill) => (
                <Badge key={skill} variant="success" size="sm">
                  {skill}
                </Badge>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-bold">Missing Target Skills &amp; Keywords</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {report.missingSkills.map((item) => (
                <div key={item.skill} className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">{item.skill}</span>
                    <Badge variant={item.importance === 'High' ? 'danger' : 'warning'} size="sm">
                      {item.importance}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600">{item.reason}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'recommendations' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              Prioritized Action Plan
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {report.recommendations.map((rec, idx) => (
              <div key={idx} className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900">{rec.title}</h4>
                  <Badge variant={rec.impact === 'High' ? 'danger' : 'primary'} size="sm">
                    {rec.impact} Impact
                  </Badge>
                </div>
                <p className="text-xs text-slate-600">{rec.suggestedAction}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default DemoAnalysisPage;
