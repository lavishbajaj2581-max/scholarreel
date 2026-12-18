import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  inline?: boolean;
  fallbackTitle?: string;
  resetKey?: string | number;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, State> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  override componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: '' });
    }
  }

  override render() {
    if (this.state.hasError) {
      let displayMessage = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message) as {
          error?: string;
          operationType?: string;
          path?: string;
        };
        if (parsed.error) {
          displayMessage = `Firestore ${parsed.operationType ?? 'operation'} on ${
            parsed.path ?? 'collection'
          } failed: ${parsed.error}`;
        }
      } catch {
        // Non-JSON error message
      }

      if (this.props.inline) {
        return (
          <div
            role="alert"
            className="w-full bg-white border border-[#F43F5E]/30 rounded-3xl p-6 shadow-sm space-y-3 text-left"
          >
            <div className="flex items-center gap-2.5 text-[#FF5E5B]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <h2 className="font-display text-base font-bold text-[#181C3A]">
                {this.props.fallbackTitle ?? 'Unable to Render Section'}
              </h2>
            </div>
            <p className="text-xs text-[#181C3A]/75 leading-relaxed break-words">
              {displayMessage}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Try Again
            </button>
          </div>
        );
      }

      return (
        <div className="min-h-screen zine-dot-grid text-[#181C3A] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#181C3A]/15 rounded-3xl p-7 shadow-[0_18px_45px_-15px_rgba(24,28,58,0.14)] space-y-4">
            <div className="flex items-center gap-3 text-[#FF5E5B]">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="font-display text-xl font-bold text-[#181C3A]">
                {this.props.fallbackTitle ?? 'Unable to Complete Request'}
              </h1>
            </div>
            <p className="text-sm text-[#181C3A]/75 leading-relaxed break-words">
              {displayMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-[#4F46E5] text-white hover:bg-[#4338CA] transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload ScholarReel
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
