import React from 'react';
import { Info, CheckCircle2, Lightbulb, XCircle } from 'lucide-react';
import { AtsMyth } from '../../data/helpContent';
import { Card } from '../ui/Card';
import { Badge } from '../ui/Badge';

export interface MythBusterSectionProps {
  myths: AtsMyth[];
  searchQuery?: string;
}

export const MythBusterSection: React.FC<MythBusterSectionProps> = ({
  myths,
  searchQuery = '',
}) => {
  const filteredMyths = myths.filter((item) => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return true;
    return (
      item.myth.toLowerCase().includes(query) ||
      item.reality.toLowerCase().includes(query) ||
      item.takeaway.toLowerCase().includes(query)
    );
  });

  return (
    <div className="space-y-6">
      {/* Intro Note */}
      <Card className="p-4 sm:p-5 bg-slate-50/70 border-slate-200/90 flex items-start gap-3.5">
        <div className="p-2 bg-sky-50 border border-sky-200/70 rounded-lg text-sky-600 shrink-0 mt-0.5">
          <Info className="w-4 h-4" />
        </div>
        <div className="space-y-1">
          <h4 className="text-sm font-semibold text-slate-900">
            Common Resume Myths vs. Facts
          </h4>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Job boards are full of rumors about &ldquo;robot rejections&rdquo; and hidden keyword tricks. Here is how hiring software actually works in practice.
          </p>
        </div>
      </Card>

      {/* Myth vs Reality Cards Grid */}
      {filteredMyths.length === 0 ? (
        <Card className="p-8 text-center space-y-2 bg-slate-50/50">
          <p className="text-sm font-bold text-slate-700">No myths matching &ldquo;{searchQuery}&rdquo;</p>
          <p className="text-xs text-slate-500">Try searching for keywords like &ldquo;PDF&rdquo;, &ldquo;rejection&rdquo;, or &ldquo;keywords&rdquo;.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {filteredMyths.map((item) => (
            <Card
              key={item.id}
              className="flex flex-col justify-between border-slate-200/80 hover:border-slate-300 transition-all duration-150"
            >
              <div className="p-5 sm:p-6 space-y-4">
                {/* Myth Block */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="danger" size="sm" className="font-bold">
                      <XCircle className="w-3.5 h-3.5" />
                      Myth
                    </Badge>
                  </div>
                  <h4 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                    &ldquo;{item.myth}&rdquo;
                  </h4>
                </div>

                {/* Divider */}
                <div className="h-px bg-slate-100" />

                {/* Reality Block */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="success" size="sm">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Fact
                    </Badge>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {item.reality}
                  </p>
                </div>
              </div>

              {/* Takeaway Footer */}
              <div className="px-5 py-3 sm:px-6 sm:py-3.5 bg-slate-50 border-t border-slate-100 flex items-start gap-2.5">
                <Lightbulb className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <p className="text-xs font-medium text-slate-700 leading-relaxed">
                  <strong className="text-slate-900">Takeaway:</strong> {item.takeaway}
                </p>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
