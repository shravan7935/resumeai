import React from 'react';
import { Link } from 'react-router-dom';
import {
  FileSearch,
  Target,
  ArrowRight,
  TrendingUp,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { useAuth } from '../context/AuthContext';

export const LandingPage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const analyzeTarget = isAuthenticated ? '/analyze' : '/demo/analysis';
  const demoTarget = '/demo';

  return (
    <div className="space-y-20 pb-20 overflow-hidden">
      {/* Hero Section */}
      <section className="pt-16 sm:pt-24 lg:pt-28 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto space-y-6">
          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black text-slate-900 tracking-tight leading-[1.08]">
            Turn Your Resume Into More{' '}
            <span className="text-sky-600">Interview Calls</span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl mx-auto">
            Check formatting, spot missing job keywords, and get clear fixes before you apply.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Link to={analyzeTarget}>
              <Button size="lg" rightIcon={<ArrowRight className="w-4 h-4" />}>
                Analyze Resume Free
              </Button>
            </Link>
            <Link to={demoTarget}>
              <Button variant="outline" size="lg">
                Explore Demo
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Core Capabilities */}
      <section id="features" className="scroll-mt-20 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <Card hoverEffect className="p-6 space-y-3">
            <div className="w-10 h-10 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center border border-sky-200/70">
              <FileSearch className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Resume Health Check</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Spot layout and readability issues that cause hiring software to skip your details.
            </p>
          </Card>

          <Card hoverEffect className="p-6 space-y-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200/70">
              <Target className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Job Description Match</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Compare your resume against any job post to see matched skills and missing keywords.
            </p>
          </Card>

          <Card hoverEffect className="p-6 space-y-3">
            <div className="w-10 h-10 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center border border-amber-200/70">
              <TrendingUp className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold text-slate-900">Actionable Rewrites</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Turn plain bullet points into clear, measurable results and tailored cover letters.
            </p>
          </Card>
        </div>
      </section>

      {/* Workflow */}
      <section id="how-it-works" className="scroll-mt-20 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-8">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            How It Works
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <Card className="p-5 space-y-2">
            <span className="inline-flex w-7 h-7 rounded-md bg-sky-50 text-sky-600 items-center justify-center font-bold text-xs border border-sky-200/70">
              1
            </span>
            <h3 className="text-sm font-bold text-slate-900">Upload PDF or DOCX</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Add your resume and target job role.
            </p>
          </Card>

          <Card className="p-5 space-y-2">
            <span className="inline-flex w-7 h-7 rounded-md bg-emerald-50 text-emerald-600 items-center justify-center font-bold text-xs border border-emerald-200/70">
              2
            </span>
            <h3 className="text-sm font-bold text-slate-900">Review Your Score</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Inspect readability, skill coverage, and missing terms.
            </p>
          </Card>

          <Card className="p-5 space-y-2">
            <span className="inline-flex w-7 h-7 rounded-md bg-amber-50 text-amber-600 items-center justify-center font-bold text-xs border border-amber-200/70">
              3
            </span>
            <h3 className="text-sm font-bold text-slate-900">Apply &amp; Track</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Fix top gaps, draft cover letters, and track applications.
            </p>
          </Card>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
        <Card className="p-8 sm:p-10 bg-white border-slate-200/90 space-y-4">
          <h2 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
            Ready to Improve Your Resume?
          </h2>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link to={analyzeTarget}>
              <Button size="lg" rightIcon={<ArrowRight className="w-4 h-4" />}>
                Start Analyzing Now
              </Button>
            </Link>
            <Link to="/guides">
              <Button variant="outline" size="lg">
                Read Guides
              </Button>
            </Link>
          </div>
        </Card>
      </section>
    </div>
  );
};

export default LandingPage;
