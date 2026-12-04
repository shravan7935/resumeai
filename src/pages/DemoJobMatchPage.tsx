import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Briefcase,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  Info,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardHeader, CardTitle, CardContent } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/ProgressBar';
import { DEMO_JOB_MATCHES } from '../data/demoData';
import { useAuth } from '../context/AuthContext';

export const DemoJobMatchPage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const [selectedIdx, setSelectedIdx] = useState(0);
  const activeMatch = DEMO_JOB_MATCHES[selectedIdx] || DEMO_JOB_MATCHES[0];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Public Demo Notice + Auth CTA */}
      <div className="rounded-2xl bg-indigo-50/80 border border-indigo-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
          <div className="text-xs text-slate-700 leading-relaxed">
            <span className="font-bold text-indigo-900">Sample Job Match Preview:</span>{' '}
            Viewing static sample match evaluations. Sign in to run Job Match against your own saved resumes and custom job descriptions.
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isAuthenticated ? (
            <Link to="/job-match">
              <Button size="sm" leftIcon={<Briefcase className="w-3.5 h-3.5" />}>
                Open Job Match Engine
              </Button>
            </Link>
          ) : (
            <>
              <Link to="/login" state={{ from: { pathname: '/job-match' } }}>
                <Button size="sm" variant="outline">
                  Sign In
                </Button>
              </Link>
              <Link to="/signup" state={{ from: { pathname: '/job-match' } }}>
                <Button size="sm" leftIcon={<UploadCloud className="w-3.5 h-3.5" />}>
                  Try With Your Resume
                </Button>
              </Link>
            </>
          )}
        </div>
      </div>

      <PageHeader
        title="Sample Job Match Preview"
        description="See how ResumeAI benchmarks a resume against target job descriptions for keyword, skill, and experience alignment."
        badge={
          <Badge variant="primary" size="sm">
            Demo Preview
          </Badge>
        }
        actions={
          <Link to="/demo">
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}>
              Demo Dashboard
            </Button>
          </Link>
        }
      />

      {/* Sample Role Switcher */}
      <div className="flex flex-wrap gap-2">
        {DEMO_JOB_MATCHES.map((match, idx) => (
          <button
            key={match.id}
            type="button"
            onClick={() => setSelectedIdx(idx)}
            className={`px-4 py-2 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              selectedIdx === idx
                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {match.targetRole} ({match.matchScore}%)
          </button>
        ))}
      </div>

      {/* Match Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-5 space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Overall Match Score
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-black text-indigo-600">{activeMatch.matchScore}%</span>
            <Badge variant="success" size="sm">
              {activeMatch.readinessLevel}
            </Badge>
          </div>
          <ProgressBar value={activeMatch.matchScore} size="sm" variant="primary" />
          <p className="text-xs text-slate-600 leading-relaxed">{activeMatch.summary}</p>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-bold">
              Skills &amp; Keyword Breakdown — {activeMatch.targetRole}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Matched Skills
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeMatch.matchingSkills.map((item) => (
                  <Badge key={item.skill} variant="success" size="sm">
                    {item.skill}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Missing Skills &amp; Keywords
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeMatch.missingSkills.map((item) => (
                  <div
                    key={item.skill}
                    className="p-3 rounded-xl bg-amber-50/50 border border-amber-100 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900">{item.skill}</span>
                      <Badge variant={item.importance === 'High' ? 'danger' : 'warning'} size="sm">
                        {item.importance}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-slate-600">{item.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recommendations */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-600" />
            Tailoring Recommendations
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {activeMatch.recommendations.map((rec, idx) => (
            <div key={idx} className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">{rec.title}</span>
                <Badge variant={rec.impact === 'High' ? 'danger' : 'primary'} size="sm">
                  {rec.impact} Impact
                </Badge>
              </div>
              <p className="text-xs text-slate-600">{rec.suggestedAction}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
};

export default DemoJobMatchPage;
