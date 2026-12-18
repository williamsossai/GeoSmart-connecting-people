import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { translate, type SupportedUiLocale } from '../i18n/translations.ts';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  declare readonly props: { children: React.ReactNode };
  state: ErrorBoundaryState = { hasError: false, message: '' };

  constructor(props: { children: React.ReactNode }) {
    super(props);
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let displayMessage =
      'Something went wrong while loading this screen. Reload GeoSmart and try again.';
    const raw = typeof error?.message === 'string' ? error.message.toLowerCase() : '';
    if (raw.includes('permission') || raw.includes('insufficient')) {
      displayMessage =
        "You don't have permission to view this right now. Make sure you are signed in with a verified email and reload GeoSmart.";
    } else if (raw.includes('offline') || raw.includes('network') || raw.includes('failed to fetch')) {
      displayMessage =
        'Check your internet connection, then reload GeoSmart to try again.';
    }
    return { hasError: true, message: displayMessage };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Application ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      const stored =
        typeof window !== 'undefined'
          ? (window.localStorage.getItem('geosmart_ui_locale') as SupportedUiLocale | null)
          : null;
      const locale: SupportedUiLocale = stored || 'en';
      return (
        <div className="min-h-screen bg-gs-bg flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-gs-surface rounded-2xl border border-gs-border p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-gs-error-bg text-gs-error-fg flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" aria-hidden="true" />
            </div>
            <h2 className="text-[20px] font-bold text-gs-text">Something went wrong</h2>
            <p className="text-[14px] text-gs-muted leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => {
                window.location.reload();
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-[22px] bg-gs-green px-5 py-2.5 text-[14px] font-bold text-gs-surface hover:opacity-95 transition"
            >
              <RotateCw className="w-4 h-4" aria-hidden="true" />
              <span>{translate(locale, 'common.reloadApp')}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
