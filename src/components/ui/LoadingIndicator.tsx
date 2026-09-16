import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface LoadingIndicatorProps {
  type?: 'spinner' | 'dots' | 'skeleton' | 'pulse-bar';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  text?: string;
  className?: string;
}

export const LoadingIndicator: React.FC<LoadingIndicatorProps> = ({
  type = 'spinner',
  size = 'md',
  text,
  className,
}) => {
  const spinnerSizes = {
    sm: 'w-4 h-4',
    md: 'w-6 h-6',
    lg: 'w-8 h-8',
    xl: 'w-12 h-12',
  };

  if (type === 'dots') {
    return (
      <div className={cn('flex items-center space-x-1.5 justify-center py-2', className)}>
        <span className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce [animation-delay:-0.3s]" />
        <span className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce [animation-delay:-0.15s]" />
        <span className="w-2 h-2 rounded-full bg-indigo-600 animate-bounce" />
        {text && <span className="ml-2 text-xs font-medium text-slate-600">{text}</span>}
      </div>
    );
  }

  if (type === 'skeleton') {
    return (
      <div className={cn('animate-pulse space-y-3 w-full', className)}>
        <div className="h-4 bg-slate-200 rounded-md w-3/4" />
        <div className="h-4 bg-slate-200 rounded-md w-1/2" />
        <div className="h-20 bg-slate-100 rounded-xl w-full border border-slate-200/50" />
      </div>
    );
  }

  if (type === 'pulse-bar') {
    return (
      <div className={cn('w-full space-y-2', className)}>
        {text && (
          <p className="text-xs font-semibold text-slate-700 tracking-wide uppercase">
            {text}
          </p>
        )}
        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden relative">
          <div className="absolute inset-0 bg-indigo-600 rounded-full animate-pulse opacity-80" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2.5 text-indigo-600',
        className
      )}
    >
      <Loader2
        className={cn('animate-spin shrink-0', spinnerSizes[size])}
        aria-hidden="true"
      />
      {text && (
        <span className="text-xs font-medium text-slate-600 tracking-wide">
          {text}
        </span>
      )}
    </div>
  );
};

export default LoadingIndicator;
