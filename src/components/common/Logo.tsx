import React from 'react';
import { Link } from 'react-router-dom';
import { cn } from '../../lib/utils';

export interface LogoProps {
  /**
   * Optional custom class name for styling container or font sizing
   */
  className?: string;
  /**
   * If true, wrap in a link to dashboard or home
   */
  href?: string;
  /**
   * Size preset
   */
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

/**
 * Reusable Logo Component
 * Rules strictly followed:
 * - Text only
 * - Exact text: "ResumeAI"
 * - No icon, no sparkles, no document icon, no tagline, no variations.
 */
export const Logo: React.FC<LogoProps> = ({
  className,
  href = '/',
  size = 'md',
}) => {
  const sizeClasses = {
    sm: 'text-lg font-bold tracking-tight',
    md: 'text-xl font-extrabold tracking-tight',
    lg: 'text-2xl font-black tracking-tight',
    xl: 'text-3xl font-black tracking-tight',
  };

  const content = (
    <span
      className={cn(
        'select-none font-bold text-slate-900',
        sizeClasses[size],
        className
      )}
    >
      ResumeAI
    </span>
  );

  if (href) {
    return (
      <Link
        to={href}
        className="inline-flex items-center text-slate-900 transition-opacity hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 rounded-md"
        aria-label="ResumeAI Home"
      >
        {content}
      </Link>
    );
  }

  return content;
};

export default Logo;
