import React, { useState } from 'react';
import {
  Wand2,
  Copy,
  Check,
  RotateCw,
  AlertCircle,
  Lightbulb,
  CheckCircle2,
  FileText,
  HelpCircle,
} from 'lucide-react';
import { BulletRewriteResult } from '../../types';
import { rewriteBullet, RecommendationError } from '../../services/recommendationService';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { useToast } from '../ui/Toast';
import { cn } from '../../lib/utils';

interface BulletRewriterProps {
  defaultRole: string;
  defaultExperienceLevel?: string;
  extractedBullets?: string[];
  jobDescription?: string;
}

export const BulletRewriter: React.FC<BulletRewriterProps> = ({
  defaultRole,
  defaultExperienceLevel = 'Mid-level',
  extractedBullets = [],
  jobDescription = '',
}) => {
  const { toast } = useToast();
  const [bulletText, setBulletText] = useState('');
  const [targetRole, setTargetRole] = useState(defaultRole || 'Software Engineer');
  const [experienceLevel, setExperienceLevel] = useState(defaultExperienceLevel || 'Mid-level');
  const [isRewriting, setIsRewriting] = useState(false);
  const [result, setResult] = useState<BulletRewriteResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const characterCount = bulletText.length;
  const maxCharacters = 1000;

  const handleRewrite = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const trimmed = bulletText.trim();
    if (!trimmed) {
      setErrorMessage('Please enter or paste a bullet point to rewrite.');
      return;
    }

    if (trimmed.length < 5) {
      setErrorMessage('Please provide a bullet point with at least 5 characters.');
      return;
    }

    setIsRewriting(true);
    setErrorMessage(null);
    setCopied(false);

    try {
      const data = await rewriteBullet({
        bullet: trimmed,
        targetRole: targetRole.trim() || 'Software Engineer',
        experienceLevel: experienceLevel.trim() || 'Mid-level',
        jobDescription: jobDescription || undefined,
      });

      setResult(data);
      toast.success('Bullet point rewritten!', 'Optimized following Google’s XYZ formula.');
    } catch (err: unknown) {
      const msg = err instanceof RecommendationError ? err.message : 'Unable to rewrite bullet right now. Please try again.';
      setErrorMessage(msg);
      toast.error('Rewrite Failed', msg);
    } finally {
      setIsRewriting(false);
    }
  };

  const handleCopy = async () => {
    if (!result?.rewrittenBullet) return;

    try {
      await navigator.clipboard.writeText(result.rewrittenBullet);
      setCopied(true);
      toast.success('Copied to clipboard!', 'Paste it directly into your resume document.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error('Failed to copy', 'Please select the text and copy manually.');
    }
  };

  const handleSelectExtractedBullet = (bullet: string) => {
    setBulletText(bullet);
    setResult(null);
    setErrorMessage(null);
  };

  return (
    <Card id="bullet-rewriter-card" className="border-slate-200">
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-xl flex items-center gap-2">
              <Wand2 className="w-5 h-5 text-indigo-600" />
              Interactive Bullet Point Rewriter
            </CardTitle>
            <p className="text-sm text-slate-500 mt-1">
              Transform passive descriptions into high-impact accomplishments using Google’s XYZ formula.
            </p>
          </div>

          <Badge variant="primary" size="sm" className="self-start sm:self-auto font-medium">
            XYZ Formula Enabled
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Quick select extracted bullets if available */}
        {extractedBullets.length > 0 && (
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200/80">
            <div className="flex items-center gap-2 mb-2">
              <FileText className="w-4 h-4 text-slate-500" />
              <span className="text-xs font-bold text-slate-700">
                Quick Select: Bullets detected in your resume
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
              {extractedBullets.map((bullet, idx) => (
                <button
                  key={idx}
                  type="button"
                  id={`extracted-bullet-${idx}`}
                  onClick={() => handleSelectExtractedBullet(bullet)}
                  className="text-left text-xs bg-white hover:bg-indigo-50 hover:border-indigo-200 border border-slate-200 text-slate-700 hover:text-indigo-700 px-2.5 py-1.5 rounded-lg transition-colors truncate max-w-xs sm:max-w-md shadow-2xs"
                  title={bullet}
                >
                  {bullet}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Input Form */}
        <form onSubmit={handleRewrite} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="target-role-input" className="block text-xs font-bold text-slate-700 mb-1">
                Target Role
              </label>
              <input
                id="target-role-input"
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Senior Frontend Engineer"
                className="w-full text-sm px-3.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white text-slate-800"
              />
            </div>

            <div>
              <label htmlFor="experience-level-select" className="block text-xs font-bold text-slate-700 mb-1">
                Experience Level
              </label>
              <select
                id="experience-level-select"
                value={experienceLevel}
                onChange={(e) => setExperienceLevel(e.target.value)}
                className="w-full text-sm px-3.5 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white text-slate-800"
              >
                <option value="Entry-level">Entry-level (0-2 years)</option>
                <option value="Mid-level">Mid-level (3-5 years)</option>
                <option value="Senior">Senior (5-8 years)</option>
                <option value="Lead / Staff">Lead / Staff (8+ years)</option>
                <option value="Manager / Director">Manager / Director</option>
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="bullet-input-textarea" className="block text-xs font-bold text-slate-700">
                Your Resume Bullet Point
              </label>
              <span
                className={cn(
                  'text-[11px] font-medium',
                  characterCount > maxCharacters ? 'text-rose-600 font-bold' : 'text-slate-400'
                )}
              >
                {characterCount} / {maxCharacters}
              </span>
            </div>

            <textarea
              id="bullet-input-textarea"
              rows={3}
              value={bulletText}
              onChange={(e) => {
                setBulletText(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="e.g. Worked on the customer checkout page and improved page loading speed using React."
              maxLength={maxCharacters}
              className="w-full text-sm p-3.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white text-slate-800 resize-none leading-relaxed placeholder:text-slate-400"
            />
          </div>

          {errorMessage && (
            <div className="flex items-center gap-2 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            <p className="text-xs text-slate-400 hidden sm:block">
              AI will structure this into: Accomplished [X], measured by [Y], by doing [Z].
            </p>

            <Button
              id="btn-rewrite-bullet"
              type="submit"
              variant="primary"
              size="md"
              isLoading={isRewriting}
              disabled={isRewriting || !bulletText.trim()}
              leftIcon={<Wand2 className="w-4 h-4" />}
              className="ml-auto"
            >
              {isRewriting ? 'Rewriting...' : 'Rewrite with AI'}
            </Button>
          </div>
        </form>

        {/* AI Rewrite Output Section */}
        {result && (
          <div
            id="rewrite-result-container"
            className="pt-6 border-t border-slate-200/90 space-y-5 animate-in fade-in duration-200"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                <h4 className="text-base font-bold text-slate-900">
                  AI Rewritten Bullet Point
                </h4>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  id="btn-copy-rewritten-bullet"
                  type="button"
                  variant={copied ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={handleCopy}
                  leftIcon={
                    copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                    )
                  }
                  className={cn(copied && 'text-emerald-700 border-emerald-300 bg-emerald-50')}
                >
                  {copied ? 'Copied!' : 'Copy to Clipboard'}
                </Button>

                <Button
                  id="btn-rewrite-again"
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRewrite()}
                  disabled={isRewriting}
                  leftIcon={<RotateCw className={cn('w-3.5 h-3.5', isRewriting && 'animate-spin')} />}
                >
                  Try Again
                </Button>
              </div>
            </div>

            {/* Rewritten Bullet Box */}
            <div className="p-4 sm:p-5 bg-indigo-50/60 border border-indigo-100 rounded-xl relative group">
              <p className="text-sm sm:text-base font-semibold text-slate-900 leading-relaxed select-all">
                • {result.rewrittenBullet}
              </p>
            </div>

            {/* Google XYZ Formula Breakdown */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-slate-700 tracking-wider uppercase">
                XYZ Formula Breakdown
              </span>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center">
                      X
                    </span>
                    <span className="text-xs font-bold text-slate-800">Accomplished</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {result.formula.accomplishment}
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-xs flex items-center justify-center">
                      Y
                    </span>
                    <span className="text-xs font-bold text-slate-800">Measured By</span>
                  </div>
                  <p
                    className={cn(
                      'text-xs leading-relaxed',
                      result.formula.measurement === 'Not provided'
                        ? 'text-amber-700 font-medium italic'
                        : 'text-slate-600'
                    )}
                  >
                    {result.formula.measurement}
                  </p>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl">
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="w-5 h-5 rounded-full bg-purple-100 text-purple-700 font-bold text-xs flex items-center justify-center">
                      Z
                    </span>
                    <span className="text-xs font-bold text-slate-800">By Doing / Tech</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {result.formula.method}
                  </p>
                </div>
              </div>
            </div>

            {/* Metric Suggestion Callout (if measurement was not provided) */}
            {result.metricSuggestion && (
              <div className="p-3.5 bg-amber-50/70 border border-amber-200/80 rounded-xl flex items-start gap-2.5">
                <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <span className="font-bold text-amber-900 block mb-0.5">
                    Metric Suggestion to Elevate Your Bullet:
                  </span>
                  <p className="text-amber-800 leading-relaxed">
                    {result.metricSuggestion}
                  </p>
                </div>
              </div>
            )}

            {/* Key Improvements Made */}
            {result.improvements && result.improvements.length > 0 && (
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-700 block">
                  Key Improvements Made:
                </span>
                <ul className="space-y-1">
                  {result.improvements.map((imp, i) => (
                    <li key={i} className="text-xs text-slate-600 flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0" />
                      <span>{imp}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
