import React from 'react';
import { ArrowLeft, ChevronRight, Lock } from 'lucide-react';

interface PlaceholderScreenProps {
  title: string;
  onBack: () => void;
  actionLabel?: string;
  actionDescription?: string;
  onAction?: () => void;
}

export const PlaceholderScreen: React.FC<PlaceholderScreenProps> = ({
  title,
  onBack,
  actionLabel,
  actionDescription,
  onAction,
}) => {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-2 rounded-full border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text transition hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back</span>
        </button>
      </div>

      {actionLabel && onAction && (
        <section className="rounded-2xl border border-gs-border bg-gs-surface overflow-hidden">
          <button
            type="button"
            onClick={onAction}
            className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gs-green"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-bold text-gs-text">
                  {actionLabel}
                </span>
                {actionDescription && (
                  <span className="block truncate text-[13px] text-gs-muted">
                    {actionDescription}
                  </span>
                )}
              </span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
          </button>
        </section>
      )}

      <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
        <h2 className="text-[20px] font-bold text-gs-text">{title}</h2>
        <p className="text-[14px] text-gs-muted">This screen is being built</p>
      </section>
    </div>
  );
};
