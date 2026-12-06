import React, { useState } from 'react';
import { BookOpen, FileCheck, Search, X } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { FormattingGuidelines } from '../components/help/FormattingGuidelines';
import { MythBusterSection } from '../components/help/MythBusterSection';
import { ATS_MYTHS } from '../data/helpContent';
import { cn } from '../lib/utils';

type GuidesTab = 'formatting' | 'myths';

export const ResumeGuidesPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<GuidesTab>('formatting');
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      <PageHeader
        title="Resume Guides"
        description="Practical formatting standards and common resume myths explained in plain language."
      />

      {/* Search & Tab Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 self-start">
          <button
            type="button"
            onClick={() => setActiveTab('formatting')}
            className={cn(
              'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap',
              activeTab === 'formatting'
                ? 'bg-slate-900 text-white dark:bg-neutral-100 dark:text-neutral-900'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <FileCheck className="w-4 h-4 shrink-0" />
            <span>Formatting Guidelines</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('myths')}
            className={cn(
              'inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-colors whitespace-nowrap',
              activeTab === 'myths'
                ? 'bg-slate-900 text-white dark:bg-neutral-100 dark:text-neutral-900'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>Myths &amp; Facts ({ATS_MYTHS.length})</span>
          </button>
        </div>

        <Card className="p-0 border-0 shadow-none bg-transparent w-full sm:w-72">
          <Input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter guide topics..."
            leftIcon={<Search className="w-4 h-4 text-slate-400" />}
            rightIcon={
              searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                  aria-label="Clear filter"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : undefined
            }
            className="h-9 text-xs"
          />
        </Card>
      </div>

      {activeTab === 'formatting' ? (
        <FormattingGuidelines searchQuery={searchQuery} />
      ) : (
        <MythBusterSection myths={ATS_MYTHS} searchQuery={searchQuery} />
      )}
    </div>
  );
};

export default ResumeGuidesPage;
