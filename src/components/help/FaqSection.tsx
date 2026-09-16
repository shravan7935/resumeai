import React, { useState, useId } from 'react';
import { ChevronDown, HelpCircle, Tag, Search, Sparkles } from 'lucide-react';
import { FaqItem, FaqCategory } from '../../data/helpContent';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';
import { Input } from '../ui/Input';
import { cn } from '../../lib/utils';

export interface FaqSectionProps {
  faqItems: FaqItem[];
  categories: FaqCategory[];
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  selectedCategory?: string;
  onCategoryChange?: (categoryId: string) => void;
}

export const FaqSection: React.FC<FaqSectionProps> = ({
  faqItems,
  categories,
  searchQuery = '',
  onSearchChange,
  selectedCategory = 'all',
  onCategoryChange,
}) => {
  const [openItems, setOpenItems] = useState<Set<string>>(new Set(['faq-what-is-ats', 'faq-does-ats-reject']));
  const baseId = useId();

  const toggleItem = (id: string) => {
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const expandAll = () => {
    setOpenItems(new Set(faqItems.map((item) => item.id)));
  };

  const collapseAll = () => {
    setOpenItems(new Set());
  };

  // Filter items based on category and search query
  const filteredItems = faqItems.filter((item) => {
    const matchesCategory = selectedCategory === 'all' || item.categoryId === selectedCategory;
    const query = searchQuery.trim().toLowerCase();
    if (!query) return matchesCategory;

    const matchesQuestion = item.question.toLowerCase().includes(query);
    const matchesAnswer = item.answer.toLowerCase().includes(query);
    const matchesTags = item.tags.some((t) => t.toLowerCase().includes(query));

    return matchesCategory && (matchesQuestion || matchesAnswer || matchesTags);
  });

  return (
    <div className="space-y-6">
      {/* Category Pills & Control Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 sm:pb-0 scrollbar-none">
          {categories.map((cat) => {
            const isSelected = selectedCategory === cat.id;
            const count =
              cat.id === 'all'
                ? faqItems.length
                : faqItems.filter((i) => i.categoryId === cat.id).length;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onCategoryChange?.(cat.id)}
                className={cn(
                  'px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-150 select-none flex items-center gap-1.5',
                  isSelected
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200/80'
                )}
              >
                <span>{cat.name}</span>
                <span
                  className={cn(
                    'text-[10px] px-1.5 py-0.2 rounded-full font-bold',
                    isSelected ? 'bg-indigo-700/80 text-white' : 'bg-slate-100 text-slate-500'
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Expand / Collapse Controls */}
        <div className="flex items-center gap-2 self-end sm:self-auto shrink-0 text-xs">
          <button
            type="button"
            onClick={expandAll}
            className="text-slate-500 hover:text-indigo-600 font-medium transition-colors"
          >
            Expand All
          </button>
          <span className="text-slate-300">•</span>
          <button
            type="button"
            onClick={collapseAll}
            className="text-slate-500 hover:text-indigo-600 font-medium transition-colors"
          >
            Collapse All
          </button>
        </div>
      </div>

      {/* FAQ Items Accordion */}
      {filteredItems.length === 0 ? (
        <Card className="p-8 text-center space-y-3 bg-slate-50/50">
          <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <HelpCircle className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-slate-800">No matching questions found</h4>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            We could not find any FAQ entries matching &ldquo;{searchQuery}&rdquo;. Try searching for terms like &ldquo;PDF&rdquo;, &ldquo;columns&rdquo;, &ldquo;Workday&rdquo;, or reset the category filter.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                onSearchChange?.('');
                onCategoryChange?.('all');
              }}
              className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 underline"
            >
              Reset search and show all questions
            </button>
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item, index) => {
            const isOpen = openItems.has(item.id);
            const questionId = `${baseId}-q-${item.id}`;
            const answerId = `${baseId}-a-${item.id}`;

            return (
              <Card
                key={item.id}
                className={cn(
                  'transition-all duration-200 border',
                  isOpen
                    ? 'border-indigo-200/80 shadow-xs bg-white'
                    : 'border-slate-200/80 hover:border-slate-300 bg-white'
                )}
              >
                <button
                  id={questionId}
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={answerId}
                  onClick={() => toggleItem(item.id)}
                  className="w-full p-4 sm:p-5 text-left flex items-start justify-between gap-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30 rounded-2xl"
                >
                  <div className="space-y-1.5 flex-1 pr-2">
                    <span className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                      {item.question}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {item.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center text-[11px] font-medium text-slate-500 bg-slate-100/80 px-2 py-0.5 rounded-md"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div
                    className={cn(
                      'p-1.5 rounded-lg shrink-0 transition-transform duration-200',
                      isOpen
                        ? 'bg-indigo-50 text-indigo-600 rotate-180'
                        : 'bg-slate-100 text-slate-500'
                    )}
                  >
                    <ChevronDown className="w-4 h-4" />
                  </div>
                </button>

                {isOpen && (
                  <div
                    id={answerId}
                    role="region"
                    aria-labelledby={questionId}
                    className="px-4 pb-4 sm:px-5 sm:pb-5 pt-1 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100 mt-1"
                  >
                    <p className="pt-2">{item.answer}</p>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};
