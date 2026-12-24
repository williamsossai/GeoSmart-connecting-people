import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import {
  FAMILY_PROMPT_CATEGORY_LABELS,
  FAMILY_PROMPTS_LIBRARY,
  getPromptOfTheWeek,
  type FamilyPromptCategory,
  type FamilyPromptItem,
} from '../lib/family-prompts.ts';

interface FamilyPromptsPanelProps {
  skippedPromptIds: string[];
  answeredPromptIds: Set<string>;
  onSelectPrompt: (
    prompt: FamilyPromptItem,
    mode: 'story' | 'photo' | 'voice_note',
    elderMode?: boolean,
  ) => void;
  onSkipPrompt: (promptId: string) => void | Promise<void>;
  onUnskipPrompt: (promptId: string) => void | Promise<void>;
  busyPromptId?: string | null;
  compact?: boolean;
}

type CategoryFilter = 'all' | FamilyPromptCategory | 'skipped';

export const FamilyPromptsPanel: React.FC<FamilyPromptsPanelProps> = ({
  skippedPromptIds,
  answeredPromptIds,
  onSelectPrompt,
  onSkipPrompt,
  onUnskipPrompt,
  busyPromptId = null,
  compact = false,
}) => {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');

  const skippedSet = useMemo(() => new Set(skippedPromptIds), [skippedPromptIds]);
  const promptOfTheWeek = useMemo(
    () => getPromptOfTheWeek(skippedPromptIds),
    [skippedPromptIds],
  );

  const availableCount = Math.max(0, FAMILY_PROMPTS_LIBRARY.length - skippedPromptIds.length);

  const filteredPrompts = useMemo(() => {
    if (categoryFilter === 'skipped') {
      return FAMILY_PROMPTS_LIBRARY.filter((p) => skippedSet.has(p.id));
    }
    const visible = FAMILY_PROMPTS_LIBRARY.filter((p) => !skippedSet.has(p.id));
    if (categoryFilter === 'all') return visible;
    return visible.filter((p) => p.category === categoryFilter);
  }, [categoryFilter, skippedSet]);

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {/* Prompt of the Week — single primary action */}
      <div className="rounded-2xl border border-gs-border bg-gs-warning-bg/60 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-gs-warning-fg min-w-0">
            <Sparkles className="h-4 w-4 text-gs-ochre shrink-0" aria-hidden="true" />
            <span>Prompt of the week</span>
            {promptOfTheWeek && (
              <span className="hidden sm:inline font-normal text-gs-muted truncate">
                · {FAMILY_PROMPT_CATEGORY_LABELS[promptOfTheWeek.category]}
              </span>
            )}
          </div>
          {promptOfTheWeek ? (
            <button
              type="button"
              disabled={busyPromptId === promptOfTheWeek.id}
              onClick={() => void onSkipPrompt(promptOfTheWeek.id)}
              className="min-h-11 px-2.5 text-xs font-semibold text-gs-muted hover:text-gs-text inline-flex items-center gap-1 transition whitespace-nowrap disabled:opacity-50 shrink-0"
            >
              <SkipForward className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{busyPromptId === promptOfTheWeek.id ? 'Skipping…' : 'Skip'}</span>
            </button>
          ) : (
            <span className="text-[11px] text-gs-muted">Private by default</span>
          )}
        </div>

        {promptOfTheWeek ? (
          <>
            <div className="space-y-1">
              <h5 className="text-base sm:text-lg font-bold text-gs-text leading-snug">
                {promptOfTheWeek.question}
              </h5>
              <p className="text-xs sm:text-sm text-gs-muted leading-relaxed">
                {promptOfTheWeek.helper}
              </p>
              {answeredPromptIds.has(promptOfTheWeek.id) && (
                <p className="text-xs font-medium text-gs-success-fg pt-0.5">
                  You already saved an answer to this prompt — add another anytime or skip to see a new one.
                </p>
              )}
            </div>

            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'story', false)}
                className="min-h-11 px-5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-[14px] font-semibold inline-flex items-center gap-2 transition whitespace-nowrap"
              >
                <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Answer prompt</span>
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-gs-text">
              You have skipped all weekly prompts for now.
            </p>
            <p className="text-xs text-gs-muted">
              You can bring any skipped prompt back whenever you feel like answering one.
            </p>
            <button
              type="button"
              onClick={() => {
                setLibraryOpen(true);
                setCategoryFilter('skipped');
              }}
              className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center gap-1.5 transition"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View skipped prompts ({skippedPromptIds.length})</span>
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gs-border">
          <button
            type="button"
            aria-expanded={libraryOpen}
            onClick={() => setLibraryOpen((prev) => !prev)}
            className="min-h-11 text-[13px] font-semibold text-gs-green hover:underline inline-flex items-center gap-1.5"
          >
            {libraryOpen ? (
              <>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
                <span>Hide prompt library</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                <span>Browse all prompts ({availableCount})</span>
              </>
            )}
          </button>

          {skippedPromptIds.length > 0 && !libraryOpen && (
            <button
              type="button"
              onClick={() => {
                setLibraryOpen(true);
                setCategoryFilter('skipped');
              }}
              className="min-h-11 text-xs font-medium text-gs-muted hover:text-gs-text underline"
            >
              Skipped ({skippedPromptIds.length})
            </button>
          )}
        </div>
      </div>

      {/* Expandable Library — single topic dropdown + one clean action per prompt */}
      {libraryOpen && (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 space-y-0.5">
              <h5 className="text-[15px] font-bold text-gs-text">Family Prompts</h5>
              <p className="text-xs text-gs-muted">
                Pick a question to write, record voice, attach a photo, or record for an elder.
              </p>
            </div>
            <select
              aria-label="Filter prompts by topic"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CategoryFilter)}
              className="min-h-11 rounded-xl border border-gs-border bg-gs-field px-3 py-2 text-[13px] font-semibold text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              <option value="all">All topics ({availableCount})</option>
              {(Object.keys(FAMILY_PROMPT_CATEGORY_LABELS) as FamilyPromptCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {FAMILY_PROMPT_CATEGORY_LABELS[cat]}
                </option>
              ))}
              {skippedPromptIds.length > 0 && (
                <option value="skipped">Skipped ({skippedPromptIds.length})</option>
              )}
            </select>
          </div>

          {filteredPrompts.length === 0 ? (
            <p className="py-3 text-xs text-gs-muted">
              {categoryFilter === 'skipped'
                ? 'No skipped prompts right now.'
                : 'No unskipped prompts in this topic. Choose Skipped to bring one back.'}
            </p>
          ) : (
            <ul className="divide-y divide-gs-border border border-gs-border rounded-xl">
              {filteredPrompts.map((prompt) => {
                const isSkipped = skippedSet.has(prompt.id);
                const isAnswered = answeredPromptIds.has(prompt.id);
                const isBusy = busyPromptId === prompt.id;
                return (
                  <li
                    key={prompt.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[14px] font-semibold text-gs-text leading-snug">
                        {prompt.question}
                      </p>
                      <p className="text-xs text-gs-muted">{prompt.helper}</p>
                      <p className="text-[11px] text-gs-muted">
                        {FAMILY_PROMPT_CATEGORY_LABELS[prompt.category]}
                        {isAnswered ? ' · Answered' : ''}
                        {isSkipped ? ' · Skipped' : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {!isSkipped ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onSelectPrompt(prompt, 'story', false)}
                            className="min-h-11 px-4 rounded-full border border-gs-green/40 bg-gs-green-tint hover:opacity-95 text-[13px] font-semibold text-gs-green inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <span>Answer</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onSkipPrompt(prompt.id)}
                            className="min-h-11 px-2.5 text-xs font-medium text-gs-muted hover:text-gs-text transition whitespace-nowrap disabled:opacity-50"
                          >
                            {isBusy ? 'Skipping…' : 'Skip'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onUnskipPrompt(prompt.id)}
                          className="min-h-11 px-3.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center gap-1.5 transition whitespace-nowrap disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isBusy ? 'Restoring…' : 'Restore'}</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

