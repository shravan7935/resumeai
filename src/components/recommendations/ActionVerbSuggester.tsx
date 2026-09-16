import React, { useState, useMemo } from 'react';
import {
  Search,
  BookOpen,
  Copy,
  Check,
  Sparkles,
  X,
} from 'lucide-react';
import { ActionVerb, ActionVerbCategory } from '../../types';
import { ACTION_VERBS, ACTION_VERB_CATEGORIES, filterActionVerbs } from '../../data/actionVerbs';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { useToast } from '../ui/Toast';
import { cn } from '../../lib/utils';

interface ActionVerbSuggesterProps {
  targetRole?: string;
}

export const ActionVerbSuggester: React.FC<ActionVerbSuggesterProps> = ({
  targetRole = '',
}) => {
  const { toast } = useToast();
  const [selectedCategory, setSelectedCategory] = useState<ActionVerbCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedVerb, setCopiedVerb] = useState<string | null>(null);

  const { recommended, all } = useMemo(() => {
    return filterActionVerbs(ACTION_VERBS, {
      category: selectedCategory,
      searchQuery,
      targetRole,
    });
  }, [selectedCategory, searchQuery, targetRole]);

  const handleCopyVerb = async (verb: string) => {
    try {
      await navigator.clipboard.writeText(verb);
      setCopiedVerb(verb);
      toast.success(`Copied "${verb}"!`, 'Use it to start your resume bullet point.');
      setTimeout(() => {
        setCopiedVerb((prev) => (prev === verb ? null : prev));
      }, 2000);
    } catch {
      toast.error('Failed to copy', 'Please copy the verb manually.');
    }
  };

  const getCategoryColor = (cat: ActionVerbCategory) => {
    switch (cat) {
      case 'Leadership':
        return 'primary';
      case 'Engineering':
        return 'purple';
      case 'Data':
        return 'warning';
      case 'Product':
        return 'success';
      case 'Design':
        return 'default';
      case 'Marketing':
        return 'danger';
      case 'Operations':
        return 'outline';
      default:
        return 'default';
    }
  };

  return (
    <Card id="action-verbs-suggester-card" className="border-slate-200">
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-xl flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-indigo-600" />
              Action Verb Suggester
            </CardTitle>
            <p className="text-sm text-slate-500 mt-1">
              Replace passive words like "responsible for" or "helped with" with high-impact power verbs.
            </p>
          </div>

          {targetRole && (
            <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200/70 px-3 py-1.5 rounded-lg shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              <span>Tailored for {targetRole}</span>
            </div>
          )}
        </div>

        {/* Controls: Search and Category Pills */}
        <div className="mt-4 space-y-3">
          {/* Search bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="search-action-verbs-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search verbs (e.g. Developed, Optimized, Led, Architected)..."
              className="w-full text-sm pl-9 pr-8 py-2 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent bg-white text-slate-800 placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                id="btn-clear-search-verbs"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 focus:outline-none"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Category Pills */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            {ACTION_VERB_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                id={`verb-category-${cat.toLowerCase()}`}
                onClick={() => setSelectedCategory(cat)}
                className={cn(
                  'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap',
                  selectedCategory === cat
                    ? 'bg-indigo-600 text-white shadow-xs font-semibold'
                    : 'bg-slate-100 text-slate-600 hover:text-slate-900 hover:bg-slate-200'
                )}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {all.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-sm">
            <p>No action verbs found matching "{searchQuery}".</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('All');
              }}
              className="mt-2 text-xs font-semibold text-indigo-600 hover:text-indigo-700 underline"
            >
              Reset search and filters
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Recommended verbs for this role (if any) */}
            {recommended.length > 0 && (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Recommended for your target role ({recommended.length})
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {recommended.map((item) => (
                    <VerbCard
                      key={item.verb}
                      item={item}
                      categoryColor={getCategoryColor(item.category)}
                      isCopied={copiedVerb === item.verb}
                      onCopy={() => handleCopyVerb(item.verb)}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* All / Other verbs */}
            <div>
              {recommended.length > 0 && (
                <div className="flex items-center gap-2 mb-3 pt-2 border-t border-slate-100">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    All Verbs in Category ({all.length})
                  </span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {(recommended.length > 0
                  ? all.filter((v) => !recommended.some((r) => r.verb === v.verb))
                  : all
                ).map((item) => (
                  <VerbCard
                    key={item.verb}
                    item={item}
                    categoryColor={getCategoryColor(item.category)}
                    isCopied={copiedVerb === item.verb}
                    onCopy={() => handleCopyVerb(item.verb)}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

interface VerbCardProps {
  item: ActionVerb;
  categoryColor: 'default' | 'primary' | 'success' | 'warning' | 'danger' | 'outline' | 'purple';
  isCopied: boolean;
  onCopy: () => void;
}

const VerbCard: React.FC<VerbCardProps> = ({
  item,
  categoryColor,
  isCopied,
  onCopy,
}) => {
  return (
    <div
      id={`verb-card-${item.verb.toLowerCase()}`}
      className="p-3.5 bg-white border border-slate-200/90 rounded-xl hover:border-slate-300 hover:shadow-xs transition-all flex flex-col justify-between gap-2.5 group"
    >
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="font-bold text-slate-900 text-sm tracking-tight">
            {item.verb}
          </span>
          <Badge variant={categoryColor} size="sm">
            {item.category}
          </Badge>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed line-clamp-2">
          {item.description}
        </p>
      </div>

      <button
        type="button"
        id={`btn-copy-verb-${item.verb.toLowerCase()}`}
        onClick={onCopy}
        className={cn(
          'w-full text-xs font-semibold py-1.5 px-2.5 rounded-lg border transition-all flex items-center justify-center gap-1.5 focus:outline-none select-none',
          isCopied
            ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200'
        )}
      >
        {isCopied ? (
          <>
            <Check className="w-3.5 h-3.5 text-emerald-600" />
            <span>Copied!</span>
          </>
        ) : (
          <>
            <Copy className="w-3 h-3 text-slate-400 group-hover:text-indigo-500" />
            <span>Copy Verb</span>
          </>
        )}
      </button>
    </div>
  );
};
