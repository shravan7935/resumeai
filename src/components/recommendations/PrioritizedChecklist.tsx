import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  Zap,
  ChevronDown,
  ChevronUp,
  Filter,
  Check,
  Sparkles,
} from 'lucide-react';
import {
  RecommendationAction,
  RecommendationPriority,
  RecommendationEffort,
  RecommendationStatus,
} from '../../types';
import { Badge } from '../ui/Badge';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import { cn } from '../../lib/utils';

interface PrioritizedChecklistProps {
  actions: RecommendationAction[];
  onToggleStatus: (actionId: string, currentStatus: RecommendationStatus) => Promise<void>;
  isUpdatingId: string | null;
}

export const PrioritizedChecklist: React.FC<PrioritizedChecklistProps> = ({
  actions,
  onToggleStatus,
  isUpdatingId,
}) => {
  const [priorityFilter, setPriorityFilter] = useState<'All' | RecommendationPriority>('All');
  const [effortFilter, setEffortFilter] = useState<'All' | RecommendationEffort>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | 'incomplete' | 'completed'>('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filteredActions = useMemo(() => {
    return actions.filter((act) => {
      if (priorityFilter !== 'All' && act.priority !== priorityFilter) {
        return false;
      }
      if (effortFilter !== 'All' && act.effort !== effortFilter) {
        return false;
      }
      if (statusFilter === 'incomplete' && act.status !== 'not_started') {
        return false;
      }
      if (statusFilter === 'completed' && act.status !== 'completed') {
        return false;
      }
      return true;
    });
  }, [actions, priorityFilter, effortFilter, statusFilter]);

  const toggleExpand = (id: string) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  const getPriorityBadge = (priority: RecommendationPriority) => {
    switch (priority) {
      case 'High':
        return (
          <Badge variant="danger" size="sm" dot>
            High Priority
          </Badge>
        );
      case 'Medium':
        return (
          <Badge variant="warning" size="sm" dot>
            Medium Priority
          </Badge>
        );
      case 'Low':
        return (
          <Badge variant="default" size="sm">
            Low Priority
          </Badge>
        );
    }
  };

  const getEffortBadge = (effort: RecommendationEffort) => {
    if (effort === 'Quick Win') {
      return (
        <Badge variant="success" size="sm" className="gap-1">
          <Zap className="w-3 h-3 text-emerald-600" />
          Quick Win
        </Badge>
      );
    }
    return (
      <Badge variant="purple" size="sm" className="gap-1">
        <Clock className="w-3 h-3 text-purple-600" />
        High Effort
      </Badge>
    );
  };

  return (
    <Card id="recommendations-checklist-card" className="border-slate-200">
      <CardHeader className="pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-xl flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-indigo-600" />
              Prioritized Fix Checklist
            </CardTitle>
            <p className="text-sm text-slate-500 mt-1">
              Check off improvements as you update your resume. Changes sync automatically.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200">
            <span>Showing {filteredActions.length} of {actions.length} fixes</span>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="flex items-center gap-2 mt-4 pt-3 border-t border-slate-100 overflow-x-auto scrollbar-none pb-1">
          <div className="flex items-center gap-1 text-xs font-medium text-slate-500 mr-1 shrink-0">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <span>Filter:</span>
          </div>

          {/* Priority filter */}
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
            {(['All', 'High', 'Medium', 'Low'] as const).map((p) => (
              <button
                key={p}
                type="button"
                id={`filter-priority-${p.toLowerCase()}`}
                onClick={() => setPriorityFilter(p)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-md transition-colors',
                  priorityFilter === p
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {p === 'All' ? 'All Priority' : p}
              </button>
            ))}
          </div>

          {/* Effort filter */}
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
            {(['All', 'Quick Win', 'High Effort'] as const).map((e) => (
              <button
                key={e}
                type="button"
                id={`filter-effort-${e.toLowerCase().replace(/\s+/g, '-')}`}
                onClick={() => setEffortFilter(e)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-md transition-colors',
                  effortFilter === e
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {e === 'All' ? 'All Effort' : e}
              </button>
            ))}
          </div>

          {/* Status filter */}
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
            {(['All', 'incomplete', 'completed'] as const).map((s) => (
              <button
                key={s}
                type="button"
                id={`filter-status-${s}`}
                onClick={() => setStatusFilter(s)}
                className={cn(
                  'px-2.5 py-1 text-xs font-medium rounded-md transition-colors capitalize',
                  statusFilter === s
                    ? 'bg-white text-slate-900 shadow-xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                )}
              >
                {s === 'All' ? 'All Status' : s}
              </button>
            ))}
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {filteredActions.length === 0 ? (
          <div className="p-8 text-center text-slate-500">
            <p className="text-sm">No recommendations match your selected filters.</p>
            <button
              type="button"
              onClick={() => {
                setPriorityFilter('All');
                setEffortFilter('All');
                setStatusFilter('All');
              }}
              className="mt-2 text-xs font-semibold text-indigo-600 hover:text-indigo-700 underline"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredActions.map((action) => {
              const isCompleted = action.status === 'completed';
              const isUpdating = isUpdatingId === action.id;
              const isExpanded = expandedId === action.id;

              return (
                <div
                  key={action.id}
                  id={`action-item-${action.id}`}
                  className={cn(
                    'transition-colors p-4 sm:p-5',
                    isCompleted ? 'bg-slate-50/50' : 'hover:bg-slate-50/70'
                  )}
                >
                  <div className="flex items-start gap-3.5">
                    {/* Checkbox status button */}
                    <button
                      type="button"
                      id={`toggle-action-${action.id}`}
                      disabled={isUpdating}
                      onClick={() => onToggleStatus(action.id, action.status)}
                      className={cn(
                        'mt-0.5 rounded-full transition-transform active:scale-95 shrink-0 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-1',
                        isUpdating && 'opacity-60 cursor-wait'
                      )}
                      aria-label={isCompleted ? 'Mark as not started' : 'Mark as completed'}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 fill-emerald-50" />
                      ) : (
                        <Circle className="w-5 h-5 text-slate-300 hover:text-slate-400" />
                      )}
                    </button>

                    {/* Main content body */}
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1.5">
                        {getPriorityBadge(action.priority)}
                        {getEffortBadge(action.effort)}
                        <span className="text-[11px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                          {action.category}
                        </span>
                      </div>

                      <h4
                        className={cn(
                          'text-sm sm:text-base font-semibold text-slate-900 tracking-tight transition-all',
                          isCompleted && 'line-through text-slate-400 font-normal'
                        )}
                      >
                        {action.title}
                      </h4>

                      <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                        {action.problem}
                      </p>

                      {/* Expand / Collapse Details Button */}
                      <button
                        type="button"
                        id={`expand-action-${action.id}`}
                        onClick={() => toggleExpand(action.id)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700 mt-2.5 transition-colors focus:outline-none"
                      >
                        <span>{isExpanded ? 'Hide implementation details' : 'View why it matters & suggested fix'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {/* Expanded Section */}
                      {isExpanded && (
                        <div className="mt-3.5 p-3.5 bg-slate-50 rounded-xl border border-slate-200/80 space-y-2.5 text-xs sm:text-sm">
                          <div>
                            <span className="font-bold text-slate-700 block mb-0.5">
                              Why this matters to recruiters:
                            </span>
                            <p className="text-slate-600 leading-relaxed">
                              {action.whyItMatters}
                            </p>
                          </div>
                          <div>
                            <span className="font-bold text-slate-700 block mb-0.5">
                              Recommended action:
                            </span>
                            <p className="text-slate-600 leading-relaxed font-medium">
                              {action.suggestedAction}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
