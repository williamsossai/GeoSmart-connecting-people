import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Mic,
  RotateCcw,
  SkipForward,
  Sparkles,
  UserCheck,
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
      {/* Prompt of the Week */}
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

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'story', false)}
                className="min-h-11 px-4 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Write answer</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'voice_note', false)}
                className="min-h-11 px-3.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Voice note</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'photo', false)}
                className="hidden sm:inline-flex min-h-11 px-3.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text items-center gap-1.5 transition whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Photo</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'voice_note', true)}
                className="min-h-11 px-2.5 text-xs font-semibold text-gs-warning-fg hover:underline inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>For an elder</span>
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
            className="min-h-11 text-xs font-semibold text-gs-green hover:underline inline-flex items-center gap-1.5"
          >
            {libraryOpen ? (
              <>
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
                <span>Hide gentle prompt library</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
                <span>
                  Browse all gentle prompts ({Math.max(0, FAMILY_PROMPTS_LIBRARY.length - skippedPromptIds.length)})
                </span>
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

      {/* Expandable Library */}
      {libraryOpen && (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3.5">
          <div className="space-y-1">
            <h5 className="text-sm font-bold text-gs-text">Gentle Family Prompts</h5>
            <p className="text-xs text-gs-muted">
              Pick any question you want to answer in text, a photo, or a voice note, or sit with an elder and record their words with their permission.
            </p>
          </div>

          {/* Interactive category filter controls */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter prompts by topic">
            <button
              type="button"
              aria-pressed={categoryFilter === 'all'}
              onClick={() => setCategoryFilter('all')}
              className={`min-h-11 px-3 rounded-xl border text-xs font-semibold transition ${
                categoryFilter === 'all'
                  ? 'border-gs-green bg-gs-green text-gs-surface'
                  : 'border-gs-border bg-gs-bg text-gs-text hover:bg-gs-field'
              }`}
            >
              All ({Math.max(0, FAMILY_PROMPTS_LIBRARY.length - skippedPromptIds.length)})
            </button>
            {(Object.keys(FAMILY_PROMPT_CATEGORY_LABELS) as FamilyPromptCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={categoryFilter === cat}
                onClick={() => setCategoryFilter(cat)}
                className={`min-h-11 px-3 rounded-xl border text-xs font-semibold transition ${
                  categoryFilter === cat
                    ? 'border-gs-green bg-gs-green text-gs-surface'
                    : 'border-gs-border bg-gs-bg text-gs-text hover:bg-gs-field'
                }`}
              >
                {FAMILY_PROMPT_CATEGORY_LABELS[cat]}
              </button>
            ))}
            {skippedPromptIds.length > 0 && (
              <button
                type="button"
                aria-pressed={categoryFilter === 'skipped'}
                onClick={() => setCategoryFilter('skipped')}
                className={`min-h-11 px-3 rounded-xl border text-xs font-semibold transition ${
                  categoryFilter === 'skipped'
                    ? 'border-gs-green bg-gs-green text-gs-surface'
                    : 'border-gs-border bg-gs-bg text-gs-text hover:bg-gs-field'
                }`}
              >
                Skipped ({skippedPromptIds.length})
              </button>
            )}
          </div>

          {filteredPrompts.length === 0 ? (
            <p className="py-3 text-xs text-gs-muted">
              {categoryFilter === 'skipped'
                ? 'No skipped prompts right now.'
                : 'No unskipped prompts in this topic. Check Skipped to bring one back.'}
            </p>
          ) : (
            <ul className="divide-y divide-gs-border border border-gs-border rounded-xl">
              {filteredPrompts.map((prompt) => {
                const isSkipped = skippedSet.has(prompt.id);
                const isAnswered = answeredPromptIds.has(prompt.id);
                const isBusy = busyPromptId === prompt.id;
                return (
                  <li key={prompt.id} className="p-3.5 space-y-2.5">
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-gs-text leading-snug">
                        {prompt.question}
                      </p>
                      <p className="text-xs text-gs-muted">{prompt.helper}</p>
                      <p className="text-[11px] text-gs-muted">
                        {FAMILY_PROMPT_CATEGORY_LABELS[prompt.category]}
                        {isAnswered ? ' · Answered' : ''}
                        {isSkipped ? ' · Skipped' : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!isSkipped ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onSelectPrompt(prompt, 'story', false)}
                            className="min-h-11 px-3.5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Text</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectPrompt(prompt, 'voice_note', false)}
                            className="min-h-11 px-3.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Voice</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectPrompt(prompt, 'photo', false)}
                            className="min-h-11 px-3.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Photo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectPrompt(prompt, 'voice_note', true)}
                            className="min-h-11 px-3.5 rounded-full border border-gs-border bg-gs-warning-bg hover:opacity-95 text-xs font-semibold text-gs-warning-fg inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>For an elder</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onSkipPrompt(prompt.id)}
                            className="min-h-11 px-3 rounded-full text-xs font-medium text-gs-muted hover:bg-gs-field hover:text-gs-text inline-flex items-center gap-1 transition whitespace-nowrap disabled:opacity-50"
                          >
                            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isBusy ? 'Skipping…' : 'Skip'}</span>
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
                          <span>{isBusy ? 'Restoring…' : 'Restore prompt'}</span>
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
