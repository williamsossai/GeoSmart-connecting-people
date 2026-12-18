import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, Lock, Plus, Search, Sparkles, X } from 'lucide-react';
import type {
  TraitCatalogEntry,
  TraitCategory,
  TraitSuggestionRecord,
  UserTraitSelection,
} from '../types.ts';
import {
  STARTER_TRAIT_CATALOG,
  TRAIT_CATEGORIES,
  TRAIT_CATEGORY_LABELS,
  filterTraitCatalog,
  matchTraitInCatalog,
  normalizeTraitTerm,
  normalizeUserTraitsList,
} from '../lib/trait-catalog.ts';
import {
  deleteTraitSuggestionFs,
  listMyTraitSuggestionsFs,
  listTraitCatalogFs,
  submitOrMatchTraitFs,
} from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface TraitCatalogPickerProps {
  uid: string;
  value: UserTraitSelection[];
  onChange: (nextTraits: UserTraitSelection[]) => void;
  disabled?: boolean;
  compact?: boolean;
}

export const TraitCatalogPicker: React.FC<TraitCatalogPickerProps> = ({
  uid,
  value = [],
  onChange,
  disabled = false,
  compact = false,
}) => {
  const { t } = useTranslation();

  // Initialize immediately with starter catalog so low-end phones render with zero wait
  const [catalog, setCatalog] = useState<TraitCatalogEntry[]>(() =>
    [...STARTER_TRAIT_CATALOG].sort((a, b) => a.name.localeCompare(b.name)),
  );
  const [mySuggestions, setMySuggestions] = useState<TraitSuggestionRecord[]>([]);
  const [activeCategory, setActiveCategory] = useState<TraitCategory | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [suggestCategory, setSuggestCategory] = useState<TraitCategory>('skill');
  const [submittingSuggestion, setSubmittingSuggestion] = useState(false);
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    void Promise.all([
      listTraitCatalogFs().catch(() => STARTER_TRAIT_CATALOG),
      listMyTraitSuggestionsFs(uid).catch(() => [] as TraitSuggestionRecord[]),
    ]).then(([mergedCatalog, suggestions]) => {
      if (cancelled) return;
      setCatalog(mergedCatalog);
      setMySuggestions(suggestions);
    });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  useEffect(() => {
    if (activeCategory !== 'all') {
      setSuggestCategory(activeCategory);
    }
  }, [activeCategory]);

  const selectedIds = useMemo(() => new Set(value.map((item) => item.id)), [value]);
  const selectedNormNames = useMemo(
    () => new Set(value.map((item) => normalizeTraitTerm(item.name))),
    [value],
  );

  const directMatch = useMemo(
    () => matchTraitInCatalog(searchTerm, catalog),
    [searchTerm, catalog],
  );

  const filteredCatalog = useMemo(
    () => filterTraitCatalog(catalog, searchTerm, activeCategory),
    [catalog, searchTerm, activeCategory],
  );

  const maxLimitReached = value.length >= 24;
  const trimmedSearch = searchTerm.trim();
  const normalizedSearch = normalizeTraitTerm(trimmedSearch);
  const showSuggestPrompt =
    trimmedSearch.length >= 2 && normalizedSearch.length >= 2 && !directMatch;

  const isSelectedEntry = (entry: TraitCatalogEntry): boolean =>
    selectedIds.has(entry.id) || selectedNormNames.has(normalizeTraitTerm(entry.name));

  const addCatalogEntry = (entry: TraitCatalogEntry) => {
    if (disabled || maxLimitReached) return;
    if (isSelectedEntry(entry)) return;
    const next = normalizeUserTraitsList([
      ...value,
      { id: entry.id, name: entry.name, category: entry.category },
    ]);
    onChange(next);
    setFeedback(null);
  };

  const removeTrait = (traitId: string) => {
    if (disabled) return;
    onChange(value.filter((item) => item.id !== traitId));
  };

  const handleSuggestOrMatch = async () => {
    if (disabled || !uid || trimmedSearch.length < 2) return;

    if (directMatch) {
      addCatalogEntry(directMatch.entry);
      setSearchTerm('');
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setFeedback({ kind: 'error', text: t('traits.suggestOfflineError') });
      return;
    }

    setSubmittingSuggestion(true);
    setFeedback(null);
    try {
      const result = await submitOrMatchTraitFs(uid, trimmedSearch, suggestCategory);
      if (result.outcome === 'matched') {
        addCatalogEntry(result.match.entry);
        setSearchTerm('');
        setFeedback({
          kind: 'info',
          text: `${result.match.entry.name} (${TRAIT_CATEGORY_LABELS[result.match.entry.category]}) added.`,
        });
      } else {
        setMySuggestions((prev) => {
          const withoutDup = prev.filter((item) => item.id !== result.suggestion.id);
          return [result.suggestion, ...withoutDup];
        });
        setSearchTerm('');
        setFeedback({
          kind: 'info',
          text: result.alreadyPending
            ? t('traits.suggestAlreadyPending', { term: result.suggestion.term })
            : t('traits.suggestSaved', { term: result.suggestion.term }),
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: formatFirestoreUiError(err, 'Could not save catalog suggestion.'),
      });
    } finally {
      setSubmittingSuggestion(false);
    }
  };

  const handleWithdrawSuggestion = async (suggestionId: string) => {
    if (!uid) return;
    try {
      await deleteTraitSuggestionFs(uid, suggestionId);
      setMySuggestions((prev) => prev.filter((item) => item.id !== suggestionId));
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: formatFirestoreUiError(err, 'Could not remove suggestion.'),
      });
    }
  };

  const visibleCatalogEntries =
    showAllCatalog || trimmedSearch.length > 0 || activeCategory !== 'all'
      ? filteredCatalog
      : filteredCatalog.slice(0, compact ? 12 : 18);

  return (
    <div className="space-y-3">
      {/* Selected traits */}
      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {value.map((trait) => (
            <span
              key={trait.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gs-green/30 bg-gs-green-tint pl-2.5 pr-1 py-1 text-xs font-medium text-gs-green"
            >
              <span>{trait.name}</span>
              <span className="text-[10px] font-semibold uppercase tracking-wide text-gs-muted">
                {TRAIT_CATEGORY_LABELS[trait.category]}
              </span>
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove ${trait.name}`}
                  onClick={() => removeTrait(trait.id)}
                  className="inline-flex min-h-7 min-w-7 items-center justify-center rounded-md text-gs-muted hover:bg-gs-surface hover:text-gs-error-fg transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {maxLimitReached && (
        <p className="text-xs font-medium text-gs-warning-fg">{t('traits.maxReached')}</p>
      )}

      {/* Search & term input */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            maxLength={80}
            disabled={disabled}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (directMatch) {
                  addCatalogEntry(directMatch.entry);
                  setSearchTerm('');
                } else if (trimmedSearch.length >= 2) {
                  void handleSuggestOrMatch();
                }
              }
            }}
            placeholder={t('traits.searchPlaceholder')}
            aria-label={t('traits.heading')}
            className="w-full min-h-11 pl-9 pr-8 py-2 text-sm bg-gs-field text-gs-text border border-gs-border rounded-lg focus:ring-2 focus:ring-gs-green focus:outline-none"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label={t('common.close')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gs-muted hover:text-gs-text"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Category filter bar — strictly 7 allowed categories */}
      <div
        role="tablist"
        aria-label="Trait categories"
        className="flex flex-wrap gap-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeCategory === 'all'}
          onClick={() => setActiveCategory('all')}
          className={`min-h-11 px-3 py-1.5 rounded-full border text-xs font-semibold transition ${
            activeCategory === 'all'
              ? 'bg-gs-green border-gs-green text-gs-surface'
              : 'bg-gs-surface border-gs-border text-gs-muted hover:bg-gs-bg hover:text-gs-text'
          }`}
        >
          {t('traits.allCategories')}
        </button>
        {TRAIT_CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            role="tab"
            aria-selected={activeCategory === category}
            onClick={() => setActiveCategory(category)}
            className={`min-h-11 px-3 py-1.5 rounded-full border text-xs font-semibold transition ${
              activeCategory === category
                ? 'bg-gs-green border-gs-green text-gs-surface'
                : 'bg-gs-surface border-gs-border text-gs-muted hover:bg-gs-bg hover:text-gs-text'
            }`}
          >
            {TRAIT_CATEGORY_LABELS[category]}
          </button>
        ))}
      </div>

      {/* Exact or Alias match callout */}
      {directMatch && (
        <div className="rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gs-success-fg">
              {directMatch.matchedVia === 'alias'
                ? t('traits.aliasMatchTitle', {
                    term: trimmedSearch,
                    name: directMatch.entry.name,
                    category: TRAIT_CATEGORY_LABELS[directMatch.entry.category],
                  })
                : t('traits.exactMatchTitle', {
                    name: directMatch.entry.name,
                    category: TRAIT_CATEGORY_LABELS[directMatch.entry.category],
                  })}
            </p>
            {directMatch.matchedVia === 'alias' && (
              <p className="text-[11px] text-gs-success-fg/90 mt-0.5">
                {t('traits.aliasMatchHint', { alias: directMatch.matchedTerm })}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={disabled || maxLimitReached || isSelectedEntry(directMatch.entry)}
            onClick={() => {
              addCatalogEntry(directMatch.entry);
              setSearchTerm('');
            }}
            className="min-h-11 px-4 py-1.5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 shrink-0"
          >
            {isSelectedEntry(directMatch.entry) ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>{t('traits.alreadySelected')}</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>{t('traits.addMatchedBtn', { name: directMatch.entry.name })}</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Unmatched custom term -> Private Pending Catalog Suggestion */}
      {showSuggestPrompt && (
        <div className="rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg p-3 space-y-2.5">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-gs-warning-fg flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-gs-ochre shrink-0" />
              <span>{t('traits.noMatchTitle', { term: trimmedSearch })}</span>
            </p>
            <p className="text-[11px] text-gs-warning-fg/90 leading-relaxed">
              {t('traits.noMatchBody')}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-medium text-gs-warning-fg">
              <span>{t('traits.chooseCategoryLabel')}:</span>
              <select
                value={suggestCategory}
                disabled={disabled || submittingSuggestion}
                onChange={(e) => setSuggestCategory(e.target.value as TraitCategory)}
                className="min-h-11 rounded-lg border border-gs-border bg-gs-surface px-2.5 py-1.5 text-xs font-semibold text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                {TRAIT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {TRAIT_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={disabled || submittingSuggestion}
              onClick={() => void handleSuggestOrMatch()}
              className="min-h-11 px-4 py-1.5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 sm:ml-auto"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {submittingSuggestion ? t('traits.suggestingButton') : t('traits.suggestButton')}
              </span>
            </button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-xs flex items-start gap-2 ${
            feedback.kind === 'error'
              ? 'border-gs-error-fg/25 bg-gs-error-bg text-gs-error-fg'
              : 'border-gs-success-fg/25 bg-gs-success-bg text-gs-success-fg'
          }`}
        >
          {feedback.kind === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Catalog choices grid */}
      <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5">
        {visibleCatalogEntries.length === 0 ? (
          <p className="text-xs text-gs-muted py-1">{t('traits.emptyCatalogFilter')}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {visibleCatalogEntries.map((entry) => {
              const selected = isSelectedEntry(entry);
              return (
                <button
                  key={entry.id}
                  type="button"
                  disabled={disabled || (maxLimitReached && !selected)}
                  onClick={() => (selected ? removeTrait(entry.id) : addCatalogEntry(entry))}
                  className={`min-h-11 px-3 py-1.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition ${
                    selected
                      ? 'bg-gs-green border-gs-green text-gs-surface'
                      : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-green-tint/60'
                  } disabled:opacity-50`}
                >
                  {selected ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 shrink-0 text-gs-muted" />
                  )}
                  <span>{entry.name}</span>
                  {activeCategory === 'all' && (
                    <span
                      className={`text-[10px] ${
                        selected ? 'text-gs-on-green-label' : 'text-gs-muted'
                      }`}
                    >
                      · {TRAIT_CATEGORY_LABELS[entry.category]}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {trimmedSearch.length === 0 &&
          activeCategory === 'all' &&
          filteredCatalog.length > (compact ? 12 : 18) && (
            <button
              type="button"
              onClick={() => setShowAllCatalog((prev) => !prev)}
              className="min-h-11 px-2 text-xs font-semibold text-gs-green hover:underline"
            >
              {showAllCatalog
                ? 'Show fewer catalog traits'
                : `Show all ${filteredCatalog.length} catalog traits`}
            </button>
          )}
      </div>

      {/* Private Pending / Reviewed Suggestions (Strictly Owner & Admin Only) */}
      {mySuggestions.length > 0 && (
        <div className="rounded-xl border border-gs-border bg-gs-surface p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gs-muted">
            <Lock className="w-3.5 h-3.5 text-gs-muted shrink-0" />
            <span>{t('traits.mySuggestionsHeading')}</span>
          </div>
          <ul className="divide-y divide-gs-border">
            {mySuggestions.slice(0, 8).map((sug) => {
              const matchedCatalogItem =
                sug.matchedTraitId
                  ? catalog.find((c) => c.id === sug.matchedTraitId)
                  : undefined;
              const statusText =
                sug.status === 'approved'
                  ? t('traits.statusApproved')
                  : sug.status === 'merged'
                    ? t('traits.statusMerged', { name: sug.matchedTraitName || 'catalog' })
                    : sug.status === 'rejected'
                      ? t('traits.statusRejected')
                      : t('traits.statusPending');

              return (
                <li
                  key={sug.id}
                  className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-gs-text">{sug.term}</span>
                    <span className="mx-1.5 text-gs-border">·</span>
                    <span className="text-gs-muted">
                      {TRAIT_CATEGORY_LABELS[sug.category]}
                    </span>
                    <span className="mx-1.5 text-gs-border">·</span>
                    <span
                      className={`font-medium ${
                        sug.status === 'pending'
                          ? 'text-gs-warning-fg'
                          : sug.status === 'rejected'
                            ? 'text-gs-muted'
                            : 'text-gs-success-fg'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {matchedCatalogItem && !isSelectedEntry(matchedCatalogItem) && (
                      <button
                        type="button"
                        onClick={() => addCatalogEntry(matchedCatalogItem)}
                        className="min-h-11 px-3 py-1 rounded-full border border-gs-success-fg/30 bg-gs-success-bg text-[11px] font-semibold text-gs-success-fg hover:opacity-90"
                      >
                        + {matchedCatalogItem.name}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleWithdrawSuggestion(sug.id)}
                      className="min-h-11 px-3 py-1 rounded-full text-[11px] font-medium text-gs-muted hover:bg-gs-error-bg hover:text-gs-error-fg"
                    >
                      {t('traits.withdrawSuggestion')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};
