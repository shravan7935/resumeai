import React, { useState } from 'react';
import {
  Columns,
  Maximize2,
  Type,
  ListOrdered,
  Heading,
  Calendar,
  Contact,
  AlertOctagon,
  FileCheck,
  Check,
  X,
  Sparkles,
  Info,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { FORMATTING_GUIDELINES, FILE_FORMAT_COMPARISON, FormattingRule } from '../../data/helpContent';
import { cn } from '../../lib/utils';

export interface FormattingGuidelinesProps {
  searchQuery?: string;
}

export const FormattingGuidelines: React.FC<FormattingGuidelinesProps> = ({
  searchQuery = '',
}) => {
  const [activeCategory, setActiveCategory] = useState<'all' | 'layout' | 'typography' | 'content' | 'elements'>('all');

  const filteredRules = FORMATTING_GUIDELINES.filter((rule) => {
    const matchesCategory = activeCategory === 'all' || rule.category === activeCategory;
    const query = searchQuery.trim().toLowerCase();
    if (!query) return matchesCategory;

    return (
      matchesCategory &&
      (rule.title.toLowerCase().includes(query) ||
        rule.recommendation.toLowerCase().includes(query) ||
        rule.whyItMatters.toLowerCase().includes(query) ||
        rule.exampleGood.toLowerCase().includes(query) ||
        rule.exampleAvoid.toLowerCase().includes(query))
    );
  });

  return (
    <div className="space-y-8">
      {/* Category Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 scrollbar-none">
        {[
          { id: 'all', label: 'All Guidelines' },
          { id: 'layout', label: 'Layout & Margins' },
          { id: 'typography', label: 'Fonts & Hierarchy' },
          { id: 'content', label: 'Bullets & XYZ Formula' },
          { id: 'elements', label: 'Tables, Boxes & Contact' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveCategory(tab.id as any)}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-150 select-none',
              activeCategory === tab.id
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/80'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Featured Highlight: ResumeAI XYZ Formula */}
      {(activeCategory === 'all' || activeCategory === 'content') && (
        <Card className="bg-linear-to-br from-indigo-50/70 via-white to-purple-50/50 border-indigo-200/80 shadow-xs p-6 sm:p-7 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-xs">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  The ResumeAI XYZ Achievement Formula
                </h3>
                <p className="text-xs text-slate-500">
                  Engineered to maximize readability for both automated parsers and human recruiters
                </p>
              </div>
            </div>
            <Badge variant="primary" size="md" className="self-start sm:self-auto font-bold">
              Golden Standard
            </Badge>
          </div>

          <div className="p-4 sm:p-5 bg-white rounded-xl border border-indigo-100/90 shadow-2xs space-y-3">
            <div className="text-sm font-extrabold text-indigo-900 tracking-tight flex flex-wrap items-center gap-1.5">
              <span>Accomplished</span>
              <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800">[X: Outcome]</span>
              <span>, measured by</span>
              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">[Y: Metric/Indicator]</span>
              <span>, by doing</span>
              <span className="px-2 py-0.5 rounded-md bg-purple-100 text-purple-800">[Z: Action & Technology]</span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Standard passive descriptions (like &ldquo;Responsible for code reviews and backend features&rdquo;) fail to demonstrate measurable business impact. Framing accomplishments with the XYZ structure demonstrates accountability, concrete engineering methodologies, and quantifiable value.
            </p>

            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200/60 text-xs text-slate-700 flex items-start gap-2">
              <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <span>
                <strong>Truthful Quantification Principle:</strong> Include metrics when genuine data exists (latency numbers, cost reductions, team sizes, project deadlines). <em>Never fabricate numbers or claim unverified metrics when none exist.</em>
              </span>
            </div>
          </div>
        </Card>
      )}

      {/* Rules Grid */}
      <div className="space-y-4">
        <h3 className="text-base font-bold text-slate-900">
          Core Formatting Rules & Specifications
        </h3>

        {filteredRules.length === 0 ? (
          <Card className="p-8 text-center space-y-2 bg-slate-50/50">
            <p className="text-sm font-bold text-slate-700">No formatting rules matching &ldquo;{searchQuery}&rdquo;</p>
            <p className="text-xs text-slate-500">Try searching for keywords like &ldquo;margins&rdquo;, &ldquo;fonts&rdquo;, &ldquo;tables&rdquo;, or &ldquo;dates&rdquo;.</p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
            {filteredRules.map((rule) => (
              <Card
                key={rule.id}
                className="flex flex-col justify-between border-slate-200/80 hover:border-slate-300 transition-all duration-150"
              >
                <div className="p-5 sm:p-6 space-y-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        {rule.category}
                      </span>
                      <Badge variant="default" size="sm">
                        Standard
                      </Badge>
                    </div>
                    <h4 className="text-sm sm:text-base font-bold text-slate-900">
                      {rule.title}
                    </h4>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
                    {rule.recommendation}
                  </p>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                      Why it matters
                    </span>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {rule.whyItMatters}
                    </p>
                  </div>

                  {/* Good vs Avoid Comparison */}
                  <div className="space-y-2 pt-1">
                    <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-100 flex items-start gap-2 text-xs text-emerald-900">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block text-[11px] font-bold text-emerald-800 uppercase">Recommended</strong>
                        <span className="text-slate-700">{rule.exampleGood}</span>
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-rose-50/70 border border-rose-100 flex items-start gap-2 text-xs text-rose-900">
                      <X className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block text-[11px] font-bold text-rose-800 uppercase">Avoid</strong>
                        <span className="text-slate-700">{rule.exampleAvoid}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* File Format Comparison Matrix */}
      <div className="space-y-4 pt-4 border-t border-slate-200/80">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900">
            File Format Selection Guide (PDF vs. Word vs. Plain Text)
          </h3>
          <p className="text-xs sm:text-sm text-slate-500">
            Always prioritize the explicit file format requested in the employer&apos;s job posting.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-5">
          {FILE_FORMAT_COMPARISON.map((file) => (
            <Card
              key={file.format}
              className="flex flex-col justify-between border-slate-200/80 hover:border-slate-300 transition-all duration-150"
            >
              <div className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-base font-bold text-slate-900">{file.format}</h4>
                  <Badge variant="primary" size="sm" className="font-mono font-bold">
                    {file.extension}
                  </Badge>
                </div>

                <div className="text-xs text-slate-600 font-medium">
                  <strong className="text-slate-900 block mb-1">Best suited for:</strong>
                  {file.bestFor}
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 block">
                    Advantages
                  </span>
                  <ul className="space-y-1.5 text-xs text-slate-600">
                    {file.pros.map((pro, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{pro}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700 block">
                    Considerations
                  </span>
                  <ul className="space-y-1.5 text-xs text-slate-600">
                    {file.cons.map((con, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <AlertOctagon className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                        <span>{con}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="px-5 py-3 sm:px-6 sm:py-3.5 bg-slate-50 border-t border-slate-100 text-xs text-slate-700">
                <strong className="text-slate-900 block mb-0.5">ResumeAI Guidance:</strong>
                {file.guidance}
              </div>
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
};
