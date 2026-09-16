import React, { useState, useMemo } from 'react';
import {
  HelpCircle,
  Search,
  BookOpen,
  Sparkles,
  Layers,
  FileCheck,
  AlertTriangle,
  X,
  CheckCircle2,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { FaqSection } from '../components/help/FaqSection';
import { MythBusterSection } from '../components/help/MythBusterSection';
import { FormattingGuidelines } from '../components/help/FormattingGuidelines';
import { AtsParsingTester } from '../components/help/AtsParsingTester';
import {
  FAQ_CATEGORIES,
  FAQ_ITEMS,
  ATS_MYTHS,
  FORMATTING_GUIDELINES,
} from '../../src/data/helpContent';
import { cn } from '../lib/utils';

export type HelpTab = 'faq' | 'formatting' | 'tester';

export const HelpPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<HelpTab>('faq');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFaqCategory, setSelectedFaqCategory] = useState<string>('all');
  const [activeFaqSubView, setActiveFaqSubView] = useState<'all' | 'faq' | 'myths'>('all');

  // Compute search match counts for quick feedback
  const searchStats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return {
        faqMatches: FAQ_ITEMS.length,
        mythMatches: ATS_MYTHS.length,
        formattingMatches: FORMATTING_GUIDELINES.length,
        totalMatches: FAQ_ITEMS.length + ATS_MYTHS.length + FORMATTING_GUIDELINES.length,
      };
    }

    const faqMatches = FAQ_ITEMS.filter(
      (item) =>
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
    ).length;

    const mythMatches = ATS_MYTHS.filter(
      (item) =>
        item.myth.toLowerCase().includes(q) ||
        item.reality.toLowerCase().includes(q) ||
        item.takeaway.toLowerCase().includes(q)
    ).length;

    const formattingMatches = FORMATTING_GUIDELINES.filter(
      (rule) =>
        rule.title.toLowerCase().includes(q) ||
        rule.recommendation.toLowerCase().includes(q) ||
        rule.whyItMatters.toLowerCase().includes(q)
    ).length;

    return {
      faqMatches,
      mythMatches,
      formattingMatches,
      totalMatches: faqMatches + mythMatches + formattingMatches,
    };
  }, [searchQuery]);

  const handleClearSearch = () => {
    setSearchQuery('');
  };

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      {/* Top Page Header */}
      <PageHeader
        title="Help & Career Knowledge Hub"
        description="Learn how modern ATS engines extract and parse text, explore proven formatting standards, debunk persistent screening myths, and test your resume text in our browser-side parser sandbox."
        badge={
          <Badge variant="primary" size="sm" className="font-semibold">
            Educational Resource
          </Badge>
        }
      />

      {/* Global Search Bar */}
      <Card className="p-4 sm:p-5 border-slate-200/80 shadow-xs bg-linear-to-r from-white via-slate-50/40 to-indigo-50/20">
        <div className="flex flex-col sm:flex-row items-center gap-3">
          <div className="relative w-full">
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search resume & ATS help... (e.g., PDF, Workday, margins, columns, rejection)"
              leftIcon={<Search className="w-4 h-4 text-slate-400" />}
              rightIcon={
                isSearching ? (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="p-1 hover:bg-slate-100 rounded-full text-slate-400 hover:text-slate-600 transition-colors"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : undefined
              }
              className="bg-white"
            />
          </div>
        </div>

        {/* Quick Search Badges & Feedback */}
        {isSearching && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 mt-3 border-t border-slate-100 text-xs">
            <span className="text-slate-600 font-medium">
              Found <strong className="text-slate-900">{searchStats.totalMatches}</strong> relevant{' '}
              {searchStats.totalMatches === 1 ? 'article' : 'articles'} across knowledge sections
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('faq');
                  setActiveFaqSubView('faq');
                }}
                className={cn(
                  'px-2 py-0.5 rounded-md transition-colors',
                  activeTab === 'faq' && activeFaqSubView === 'faq'
                    ? 'bg-indigo-100 text-indigo-800 font-semibold'
                    : 'text-slate-500 hover:text-slate-900 bg-slate-100'
                )}
              >
                FAQ ({searchStats.faqMatches})
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('faq');
                  setActiveFaqSubView('myths');
                }}
                className={cn(
                  'px-2 py-0.5 rounded-md transition-colors',
                  activeTab === 'faq' && activeFaqSubView === 'myths'
                    ? 'bg-indigo-100 text-indigo-800 font-semibold'
                    : 'text-slate-500 hover:text-slate-900 bg-slate-100'
                )}
              >
                Myths ({searchStats.mythMatches})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('formatting')}
                className={cn(
                  'px-2 py-0.5 rounded-md transition-colors',
                  activeTab === 'formatting'
                    ? 'bg-indigo-100 text-indigo-800 font-semibold'
                    : 'text-slate-500 hover:text-slate-900 bg-slate-100'
                )}
              >
                Formatting ({searchStats.formattingMatches})
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Global Empty State When Search Yields Nothing */}
      {isSearching && searchStats.totalMatches === 0 ? (
        <Card className="p-12 text-center space-y-4 border-slate-200/80">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto shadow-2xs">
            <HelpCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="text-base font-bold text-slate-900">No help articles found</h3>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              We couldn&apos;t find any topics matching &ldquo;{searchQuery}&rdquo;. Try searching for general terms like &ldquo;PDF&rdquo;, &ldquo;columns&rdquo;, &ldquo;Workday&rdquo;, &ldquo;margins&rdquo;, or &ldquo;fonts&rdquo;.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClearSearch}
          >
            Clear Search Filter
          </Button>
        </Card>
      ) : (
        <>
          {/* Main Tab Navigation */}
          <div className="flex items-center gap-2 border-b border-slate-200/80 pb-3 overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setActiveTab('faq')}
              className={cn(
                'flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all duration-150 select-none whitespace-nowrap',
                activeTab === 'faq'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              )}
            >
              <BookOpen className="w-4 h-4" />
              <span>ATS Myth Buster & FAQ</span>
              <span
                className={cn(
                  'text-[10px] px-1.5 py-0.5 rounded-full font-bold ml-0.5',
                  activeTab === 'faq' ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-500'
                )}
              >
                {FAQ_ITEMS.length + ATS_MYTHS.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('formatting')}
              className={cn(
                'flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all duration-150 select-none whitespace-nowrap',
                activeTab === 'formatting'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              )}
            >
              <FileCheck className="w-4 h-4" />
              <span>Resume Formatting Guidelines</span>
              <span
                className={cn(
                  'text-[10px] px-1.5 py-0.5 rounded-full font-bold ml-0.5',
                  activeTab === 'formatting' ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-500'
                )}
              >
                {FORMATTING_GUIDELINES.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('tester')}
              className={cn(
                'flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all duration-150 select-none whitespace-nowrap',
                activeTab === 'tester'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              )}
            >
              <Layers className="w-4 h-4" />
              <span>ATS Parsing Tester</span>
              <Badge
                variant={activeTab === 'tester' ? 'default' : 'purple'}
                size="sm"
                className={cn(
                  'text-[10px] font-bold ml-0.5',
                  activeTab === 'tester' && 'bg-indigo-700 text-white border-transparent'
                )}
              >
                Interactive
              </Badge>
            </button>
          </div>

          {/* TAB 1: ATS Myth Buster & FAQ */}
          {activeTab === 'faq' && (
            <div className="space-y-8">
              {/* Sub-view switcher for FAQ vs Myth Buster */}
              <div className="flex items-center justify-between gap-4 flex-wrap pb-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveFaqSubView('all')}
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-bold transition-colors select-none',
                      activeFaqSubView === 'all'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    )}
                  >
                    All Hub Knowledge
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveFaqSubView('myths')}
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-bold transition-colors select-none flex items-center gap-1.5',
                      activeFaqSubView === 'myths'
                        ? 'bg-amber-600 text-white'
                        : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/60'
                    )}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>ATS Myth Buster ({ATS_MYTHS.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveFaqSubView('faq')}
                    className={cn(
                      'px-3 py-1.5 rounded-xl text-xs font-bold transition-colors select-none flex items-center gap-1.5',
                      activeFaqSubView === 'faq'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200/60'
                    )}
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>Frequently Asked Questions ({FAQ_ITEMS.length})</span>
                  </button>
                </div>
              </div>

              {/* Myth Buster Section */}
              {(activeFaqSubView === 'all' || activeFaqSubView === 'myths') && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                        <AlertTriangle className="w-5 h-5 text-amber-600" />
                        ATS Myth Buster
                      </h3>
                      <p className="text-xs text-slate-500">
                        Common misconceptions versus the technical realities of recruiter platforms
                      </p>
                    </div>
                  </div>
                  <MythBusterSection myths={ATS_MYTHS} searchQuery={searchQuery} />
                </div>
              )}

              {/* FAQ Section */}
              {(activeFaqSubView === 'all' || activeFaqSubView === 'faq') && (
                <div className="space-y-4 pt-4 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                        <HelpCircle className="w-5 h-5 text-indigo-600" />
                        Frequently Asked Questions
                      </h3>
                      <p className="text-xs text-slate-500">
                        Detailed answers regarding Workday, Greenhouse, Taleo, formatting, and file types
                      </p>
                    </div>
                  </div>
                  <FaqSection
                    faqItems={FAQ_ITEMS}
                    categories={FAQ_CATEGORIES}
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    selectedCategory={selectedFaqCategory}
                    onCategoryChange={setSelectedFaqCategory}
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Resume Formatting Guidelines */}
          {activeTab === 'formatting' && (
            <div className="space-y-6">
              <FormattingGuidelines searchQuery={searchQuery} />
            </div>
          )}

          {/* TAB 3: Interactive ATS Parsing Tester */}
          {activeTab === 'tester' && (
            <div className="space-y-6">
              <AtsParsingTester />
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default HelpPage;
