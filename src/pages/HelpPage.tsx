import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  X,
  FileText,
  KeyRound,
  ShieldCheck,
  BookOpen,
  FileCheck,
  ArrowRight,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { FaqSection } from '../components/help/FaqSection';
import { FAQ_CATEGORIES, FAQ_ITEMS } from '../data/helpContent';

export const HelpPage: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFaqCategory, setSelectedFaqCategory] = useState<string>('all');

  const faqMatchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return FAQ_ITEMS.length;
    return FAQ_ITEMS.filter(
      (item) =>
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
    ).length;
  }, [searchQuery]);

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      <PageHeader
        title="Help & Support"
        description="Answers to common questions about uploading your resume, understanding scores, and managing your account."
      />

      {/* Search Bar */}
      <Card className="p-4 border-slate-200/90 bg-white">
        <Input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search questions (e.g., PDF, password, scores, deleting data)..."
          leftIcon={<Search className="w-4 h-4 text-slate-400" />}
          rightIcon={
            isSearching ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="p-1 hover:bg-slate-100 rounded-md text-slate-400 hover:text-slate-600 transition-colors"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : undefined
          }
        />

        {isSearching && (
          <div className="pt-2.5 mt-2.5 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between">
            <span>
              Showing <strong className="text-slate-900">{faqMatchCount}</strong> matching{' '}
              {faqMatchCount === 1 ? 'question' : 'questions'}
            </span>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedFaqCategory('all');
              }}
              className="text-indigo-600 font-medium hover:underline"
            >
              Reset filter
            </button>
          </div>
        )}
      </Card>

      {/* Primary FAQ Accordion */}
      <FaqSection
        faqItems={FAQ_ITEMS}
        categories={FAQ_CATEGORIES}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        selectedCategory={selectedFaqCategory}
        onCategoryChange={setSelectedFaqCategory}
      />

      {/* Helpful Account & Usage Support Cards */}
      <div className="pt-4 border-t border-slate-200/80 space-y-4">
        <h2 className="text-base font-bold text-slate-900">Quick Support &amp; Resources</h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-4 space-y-2 border-slate-200/90">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
              <div className="p-1.5 rounded-md bg-sky-50 text-sky-600">
                <FileText className="w-4 h-4" />
              </div>
              <span>Supported Resume Files</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Upload standard text-based <strong>PDF</strong> or <strong>DOCX</strong> files up to 5 MB. Scanned image PDFs without selectable text cannot be read cleanly.
            </p>
          </Card>

          <Card className="p-4 space-y-2 border-slate-200/90">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
              <div className="p-1.5 rounded-md bg-emerald-50 text-emerald-600">
                <KeyRound className="w-4 h-4" />
              </div>
              <span>Account &amp; Password Help</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Manage linked Google or email sign-in methods, update your password, or permanently delete your account and stored resumes anytime in{' '}
              <Link to="/settings" className="text-indigo-600 font-medium hover:underline">
                Settings
              </Link>
              .
            </p>
          </Card>

          <Card className="p-4 space-y-2 border-slate-200/90">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
              <div className="p-1.5 rounded-md bg-amber-50 text-amber-600">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <span>Private Storage</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your uploaded resumes and analysis history are tied exclusively to your account and are never shared publicly.
            </p>
          </Card>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <Card className="p-4 flex items-center justify-between gap-3 border-slate-200/90">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-lg bg-slate-100 text-slate-700 shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">Resume Guides</p>
                <p className="text-xs text-slate-500 truncate">Formatting rules &amp; myth buster</p>
              </div>
            </div>
            <Link to="/guides" className="shrink-0">
              <Button variant="outline" size="xs" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                Open
              </Button>
            </Link>
          </Card>

          <Card className="p-4 flex items-center justify-between gap-3 border-slate-200/90">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 rounded-lg bg-slate-100 text-slate-700 shrink-0">
                <FileCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">ATS Text Preview</p>
                <p className="text-xs text-slate-500 truncate">See how hiring software reads your text</p>
              </div>
            </div>
            <Link to="/ats-check" className="shrink-0">
              <Button variant="outline" size="xs" rightIcon={<ArrowRight className="w-3.5 h-3.5" />}>
                Test Text
              </Button>
            </Link>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default HelpPage;
