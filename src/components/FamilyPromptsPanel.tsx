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
      <div className="rounded-2xl border border-amber-200/80 bg-amber-50/45 p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
            <Sparkles className="h-4 w-4 text-amber-700 shrink-0" />
            <span>Prompt of the week</span>
            {promptOfTheWeek && (
              <span className="font-normal text-slate-600">
                · {FAMILY_PROMPT_CATEGORY_LABELS[promptOfTheWeek.category]}
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-600">Private by default</span>
        </div>

        {promptOfTheWeek ? (
          <>
            <div className="space-y-1">
              <h5 className="text-base sm:text-lg font-bold text-[#05224C] leading-snug">
                {promptOfTheWeek.question}
              </h5>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {promptOfTheWeek.helper}
              </p>
              {answeredPromptIds.has(promptOfTheWeek.id) && (
                <p className="text-xs font-medium text-emerald-800 pt-0.5">
                  You already saved an answer to this prompt — add another anytime or skip to see a new one.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'story', false)}
                className="min-h-11 px-3.5 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span>Write answer</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'voice_note', false)}
                className="min-h-11 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <Mic className="h-3.5 w-3.5 shrink-0" />
                <span>Voice note</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'photo', false)}
                className="min-h-11 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5 shrink-0" />
                <span>Photo</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectPrompt(promptOfTheWeek, 'voice_note', true)}
                className="min-h-11 px-3 rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-xs font-semibold text-amber-950 inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <UserCheck className="h-3.5 w-3.5 shrink-0" />
                <span>Answer for an elder</span>
              </button>

              <button
                type="button"
                disabled={busyPromptId === promptOfTheWeek.id}
                onClick={() => void onSkipPrompt(promptOfTheWeek.id)}
                className="min-h-11 px-3 rounded-xl border border-transparent text-xs font-semibold text-slate-600 hover:bg-white/80 hover:text-slate-900 inline-flex items-center gap-1.5 transition whitespace-nowrap disabled:opacity-50"
              >
                <SkipForward className="h-3.5 w-3.5 shrink-0" />
                <span>{busyPromptId === promptOfTheWeek.id ? 'Skipping…' : 'Skip prompt'}</span>
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-900">
              You have skipped all weekly prompts for now.
            </p>
            <p className="text-xs text-slate-600">
              You can bring any skipped prompt back whenever you feel like answering one.
            </p>
            <button
              type="button"
              onClick={() => {
                setLibraryOpen(true);
                setCategoryFilter('skipped');
              }}
              className="min-h-11 px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] inline-flex items-center gap-1.5 transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>View skipped prompts ({skippedPromptIds.length})</span>
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/70">
          <button
            type="button"
            aria-expanded={libraryOpen}
            onClick={() => setLibraryOpen((prev) => !prev)}
            className="min-h-10 text-xs font-semibold text-[#05224C] hover:underline inline-flex items-center gap-1.5"
          >
            {libraryOpen ? (
              <>
                <ChevronUp className="h-4 w-4" />
                <span>Hide gentle prompt library</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-4 w-4" />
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
              className="min-h-10 text-xs font-medium text-slate-600 hover:text-slate-900 underline"
            >
              Skipped ({skippedPromptIds.length})
            </button>
          )}
        </div>
      </div>

      {/* Expandable Library */}
      {libraryOpen && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5">
          <div className="space-y-1">
            <h5 className="text-sm font-bold text-[#05224C]">Gentle Family Prompts</h5>
            <p className="text-xs text-slate-600">
              Pick any question you want to answer in text, a photo, or a voice note, or sit with an elder and record their words with their permission.
            </p>
          </div>

          {/* Interactive category filter controls */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter prompts by topic">
            <button
              type="button"
              aria-pressed={categoryFilter === 'all'}
              onClick={() => setCategoryFilter('all')}
              className={`min-h-10 px-3 rounded-lg border text-xs font-semibold transition ${
                categoryFilter === 'all'
                  ? 'border-[#05224C] bg-[#05224C] text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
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
                className={`min-h-10 px-3 rounded-lg border text-xs font-semibold transition ${
                  categoryFilter === cat
                    ? 'border-[#05224C] bg-[#05224C] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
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
                className={`min-h-10 px-3 rounded-lg border text-xs font-semibold transition ${
                  categoryFilter === 'skipped'
                    ? 'border-[#05224C] bg-[#05224C] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                Skipped ({skippedPromptIds.length})
              </button>
            )}
          </div>

          {filteredPrompts.length === 0 ? (
            <p className="py-3 text-xs text-slate-500">
              {categoryFilter === 'skipped'
                ? 'No skipped prompts right now.'
                : 'No unskipped prompts in this topic. Check Skipped to bring one back.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
              {filteredPrompts.map((prompt) => {
                const isSkipped = skippedSet.has(prompt.id);
                const isAnswered = answeredPromptIds.has(prompt.id);
                const isBusy = busyPromptId === prompt.id;
                return (
                  <li key={prompt.id} className="p-3.5 space-y-2.5">
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900 leading-snug">
                        {prompt.question}
                      </p>
                      <p className="text-xs text-slate-600">{prompt.helper}</p>
                      <p className="text-[11px] text-slate-500">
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
                            className="min-h-10 px-3 rounded-lg bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span>Text</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectPrompt(prompt, 'voice_note', false)}
                            className="min-h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <Mic className="h-3.5 w-3.5" />
                            <span>Voice</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectPrompt(prompt, 'photo', false)}
                            className="min-h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            <span>Photo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectPrompt(prompt, 'voice_note', true)}
                            className="min-h-10 px-3 rounded-lg border border-amber-300 bg-amber-50/40 hover:bg-amber-50 text-xs font-semibold text-amber-950 inline-flex items-center gap-1.5 transition whitespace-nowrap"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>For an elder</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void onSkipPrompt(prompt.id)}
                            className="min-h-10 px-2.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 inline-flex items-center gap-1 transition whitespace-nowrap disabled:opacity-50"
                          >
                            <SkipForward className="h-3.5 w-3.5" />
                            <span>{isBusy ? 'Skipping…' : 'Skip'}</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void onUnskipPrompt(prompt.id)}
                          className="min-h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] inline-flex items-center gap-1.5 transition whitespace-nowrap disabled:opacity-50"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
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
