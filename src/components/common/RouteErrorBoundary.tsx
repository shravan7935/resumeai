import React, { ErrorInfo, ReactNode } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from '../ui/Button';

interface RouteErrorBoundaryProps {
  children: ReactNode;
}

interface RouteErrorBoundaryState {
  hasError: boolean;
  isChunkLoadError: boolean;
  errorMessage: string;
}

function isModuleLoadError(error: Error): boolean {
  const msg = (error?.message || '').toLowerCase();
  return (
    error?.name === 'ChunkLoadError' ||
    msg.includes('dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('outdated optimize dep')
  );
}

export class RouteErrorBoundary extends React.Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  declare state: RouteErrorBoundaryState;
  declare props: RouteErrorBoundaryProps;
  declare setState: (
    state:
      | RouteErrorBoundaryState
      | ((prevState: RouteErrorBoundaryState) => RouteErrorBoundaryState)
  ) => void;

  constructor(props: RouteErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, isChunkLoadError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return {
      hasError: true,
      isChunkLoadError: isModuleLoadError(error),
      errorMessage: error?.message || '',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[RouteErrorBoundary] Route error:', error, info);
  }

  private handleRetry = (): void => {
    // React.lazy caches rejected module promises; a full reload is required to clear chunk load errors.
    if (this.state.isChunkLoadError && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, isChunkLoadError: false, errorMessage: '' });
  };

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-[50vh] w-full flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-xs p-6 text-center space-y-4">
            <div className="w-11 h-11 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-100">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-bold text-slate-900">Unable to Load Page</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                {this.state.isChunkLoadError
                  ? 'A page module failed to load. Check your connection and retry.'
                  : 'An unexpected error occurred while rendering this page.'}
              </p>
              {import.meta.env.DEV && this.state.errorMessage && (
                <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[11px] font-mono text-rose-700 break-words">
                  {this.state.errorMessage}
                </p>
              )}
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                onClick={this.handleRetry}
              >
                Retry
              </Button>
              <Button variant="primary" size="sm" onClick={this.handleReload}>
                Reload Page
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export const RouteLoadingFallback: React.FC = () => (
  <div className="min-h-[50vh] w-full flex flex-col items-center justify-center p-6">
    <div className="flex flex-col items-center gap-3">
      <div className="w-8 h-8 border-3 border-indigo-600/30 border-t-indigo-600 rounded-full animate-spin" />
      <p className="text-xs font-semibold text-slate-500">Loading page...</p>
    </div>
  </div>
);
