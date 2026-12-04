import React from 'react';
import { Link } from 'react-router-dom';
import {
  FileSearch,
  Zap,
  Target,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  TrendingUp,
  Award,
  Sparkles,
  BarChart3,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card, CardContent } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { ProgressBar } from '../components/ui/ProgressBar';
import { useAuth } from '../context/AuthContext';

export const LandingPage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const analyzeTarget = isAuthenticated ? '/analyze' : '/demo/analysis';
  const demoTarget = '/demo';

  return (
    <div className="space-y-20 pb-20 overflow-hidden">
      {/* Hero Section */}
      <section className="relative pt-12 sm:pt-20 lg:pt-28 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-indigo-50 border border-indigo-100 text-indigo-700 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
            <span>Next-Gen AI Resume & ATS Diagnostics</span>
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black text-slate-900 tracking-tight leading-[1.1]">
            Turn Your Resume Into More{' '}
            <span className="text-indigo-600">Interview Calls</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl mx-auto">
            Benchmark your resume against real Applicant Tracking Systems (ATS) and target job descriptions with instant, actionable AI insights.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 pt-2">
            <Link to={analyzeTarget}>
              <Button size="lg" rightIcon={<ArrowRight className="w-4 h-4" />}>
                Analyze Resume Free
              </Button>
            </Link>
            <Link to={demoTarget}>
              <Button variant="outline" size="lg">
                Explore Demo Dashboard
              </Button>
            </Link>
          </div>

          <div className="flex items-center justify-center gap-6 pt-4 text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" /> No credit card required
            </span>
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" /> 100% Private & Secure
            </span>
            <span className="hidden sm:flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Instant ATS Check
            </span>
          </div>
        </div>

        {/* Hero Preview Card */}
        <div className="mt-14 max-w-4xl mx-auto">
          <div className="p-2 sm:p-3 rounded-3xl bg-slate-900/5 ring-1 ring-slate-900/10 shadow-2xl backdrop-blur-sm">
            <Card className="border-0 shadow-lg bg-white">
              <div className="p-5 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        Live Preview Report
                      </span>
                      <Badge variant="success" size="sm" dot>
                        ATS Ready
                      </Badge>
                    </div>
                    <h3 className="text-xl font-bold text-slate-900">
                      Software_Engineer_Resume.pdf
                    </h3>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-2xl font-black text-indigo-600">88/100</div>
                      <div className="text-[11px] font-semibold text-slate-400 uppercase">
                        Overall Score
                      </div>
                    </div>
                  </div>
                </div>

                {/* Score Bars Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-700">
                      <span>ATS Compatibility</span>
                      <span className="text-indigo-600">92%</span>
                    </div>
                    <ProgressBar value={92} size="sm" variant="primary" />
                    <p className="text-[11px] text-slate-500">Passed all parsing checks</p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-700">
                      <span>Keyword Relevance</span>
                      <span className="text-emerald-600">85%</span>
                    </div>
                    <ProgressBar value={85} size="sm" variant="success" />
                    <p className="text-[11px] text-slate-500">38 of 45 target terms found</p>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                    <div className="flex justify-between text-xs font-bold text-slate-700">
                      <span>Impact & Metrics</span>
                      <span className="text-indigo-600">84%</span>
                    </div>
                    <ProgressBar value={84} size="sm" variant="primary" />
                    <p className="text-[11px] text-slate-500">High quantifiable results</p>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
        <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
          <h2 className="text-xs font-bold uppercase tracking-wider text-indigo-600">
            Core Capabilities
          </h2>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            Engineered to Beat the Screening Algorithms
          </p>
          <p className="text-sm text-slate-500">
            Everything you need to optimize your resume for top tech companies and recruiters.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card hoverEffect className="p-6 space-y-4">
            <div className="w-12 h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
              <FileSearch className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">ATS Parsing Engine</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Detect formatting errors, unreadable tables, and font hierarchy issues that cause resumes to get automatically rejected.
            </p>
          </Card>

          <Card hoverEffect className="p-6 space-y-4">
            <div className="w-12 h-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100">
              <Target className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Job Description Matching</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Paste the target job description and get a side-by-side keyword match breakdown highlighting missing technical competencies.
            </p>
          </Card>

          <Card hoverEffect className="p-6 space-y-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
              <TrendingUp className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Impact Rewriter Suggestions</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Transform passive bullet points into quantifiable achievement statements that catch hiring manager attention.
            </p>
          </Card>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
        <div className="bg-slate-900 rounded-3xl p-8 sm:p-12 text-white">
          <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
              Workflow
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Three Simple Steps to a Job-Winning Resume
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold text-lg border border-indigo-500/30">
                1
              </div>
              <h3 className="text-base font-bold text-white">Upload Your Resume</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Drop your PDF or DOCX file. Provide an optional job description to tailor results.
              </p>
            </div>

            <div className="space-y-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold text-lg border border-indigo-500/30">
                2
              </div>
              <h3 className="text-base font-bold text-white">AI Deep Analysis</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Our models analyze structure, ATS compatibility, bullet point strength, and keyword density.
              </p>
            </div>

            <div className="space-y-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold text-lg border border-indigo-500/30">
                3
              </div>
              <h3 className="text-base font-bold text-white">Apply Targeted Fixes</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Follow personalized suggestions to polish each section and boost interview callback rates.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Box */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <div className="p-8 sm:p-12 rounded-3xl bg-indigo-50 border border-indigo-100 space-y-6">
          <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
            Ready to Optimize Your Resume?
          </h2>
          <p className="text-sm sm:text-base text-slate-600 max-w-xl mx-auto">
            Get instant feedback on your resume structure, keyword gaps, and ATS readability.
          </p>
          <div className="pt-2">
            <Link to={analyzeTarget}>
              <Button size="lg">Start Analyzing Now</Button>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};

export default LandingPage;
