import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Filter,
  Link2,
  Plus,
  Search,
  Tag,
  X,
  XCircle,
} from 'lucide-react';
import { adminReviewTraitSuggestionFs } from '../../lib/firestore-repo.ts';
import {
  TRAIT_CATEGORIES,
  TRAIT_CATEGORY_LABELS,
  filterTraitCatalog,
} from '../../lib/trait-catalog.ts';
import type {
  TraitCatalogEntry,
  TraitCategory,
  TraitSuggestionRecord,
} from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';
import { AdminApprovalsPanel } from './AdminApprovalsPanel.tsx';

export type ContentSubSection = 'approvals' | 'traits';

interface ContentAreaProps {
  subSection: ContentSubSection;
  onSubSectionChange: (next: ContentSubSection) => void;
  contentBadgeCount: number;
  traitSuggestions: TraitSuggestionRecord[];
  traitCatalog: TraitCatalogEntry[];
  approvalsRefreshNonce?: number;
  onRefreshApprovalsCounts: () => Promise<void> | void;
  onRefreshTraits: () => Promise<void> | void;
}

export const ContentArea: React.FC<ContentAreaProps> = ({
  subSection,
  onSubSectionChange,
  contentBadgeCount,
  traitSuggestions,
  traitCatalog,
  approvalsRefreshNonce = 0,
  onRefreshApprovalsCounts,
  onRefreshTraits,
}) => {
  const { t } = useTranslation();

  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<TraitCategory | 'all'>('all');
  const [categoryFilterOpen, setCategoryFilterOpen] = useState(false);
  const [traitReviewNotice, setTraitReviewNotice] = useState<string | null>(null);

  const pendingTraitSuggestions = traitSuggestions.filter((s) => s.status === 'pending');
  const reviewedTraitSuggestions = traitSuggestions.filter((s) => s.status !== 'pending');
  const pendingTraitsCount = pendingTraitSuggestions.length;
  const approvalsWaitingCount = Math.max(0, contentBadgeCount - pendingTraitsCount);

  const filteredAdminCatalog = filterTraitCatalog(
    traitCatalog,
    catalogSearch,
    catalogCategoryFilter,
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-6 space-y-3">
      {/* Header: title and waiting count only (refresh lives in shared top bar) */}
      <div className="min-w-0">
        <h2 className="text-[24px] sm:text-[26px] font-bold leading-tight text-gs-text tracking-tight">
          {t('admin.content.title')}
        </h2>
        <p className="text-[13px] text-gs-muted mt-0.5 tabular-nums">
          {t(
            contentBadgeCount === 1
              ? 'admin.content.waitingSingular'
              : 'admin.content.waitingPlural',
            { count: contentBadgeCount },
          )}
        </p>
      </div>

      {/* Text-only underline tabs with hidden scrollbars */}
      <div
        role="tablist"
        aria-label={t('admin.content.title')}
        className="flex items-center gap-5 overflow-x-auto gs-no-scrollbar border-b border-gs-border -mx-4 px-4 sm:mx-0 sm:px-0"
      >
        {(
          [
            {
              id: 'approvals' as const,
              label: t('admin.content.chip.approvals'),
              showDot: approvalsWaitingCount > 0,
              dotAria: t('admin.content.approvalsDotAria', { count: approvalsWaitingCount }),
            },
            {
              id: 'traits' as const,
              label: t('admin.content.chip.traits'),
              showDot: pendingTraitsCount > 0,
              dotAria: t('admin.content.traitsDotAria', { count: pendingTraitsCount }),
            },
          ] as const
        ).map((sub) => {
          const isSelected = subSection === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onSubSectionChange(sub.id)}
              className={`min-h-11 py-2.5 text-[13px] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border-b-2 -mb-px transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gs-green ${
                isSelected
                  ? 'border-gs-green text-gs-green font-bold'
                  : 'border-transparent text-gs-muted font-medium hover:text-gs-text'
              }`}
            >
              <span>{sub.label}</span>
              {sub.showDot && (
                <>
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-gs-error-fg shrink-0"
                  />
                  <span className="sr-only">{sub.dotAria}</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {subSection === 'approvals' && (
        <AdminApprovalsPanel
          refreshNonce={approvalsRefreshNonce}
          onQueueMutated={onRefreshApprovalsCounts}
        />
      )}

      {subSection === 'traits' && (
        <div className="space-y-3">
          {/* 1. Pending Suggestions Queue */}
          <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold text-gs-text">
                  {t('admin.content.traits.pendingHeading', {
                    count: pendingTraitSuggestions.length,
                  })}
                </h3>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.content.traits.pendingSubtitle')}
                </p>
              </div>
              {pendingTraitsCount > 0 && (
                <span className="inline-flex items-center rounded-full bg-gs-warning-bg text-gs-warning-fg px-2.5 py-0.5 text-[11px] font-bold shrink-0 tabular-nums">
                  {t('admin.content.traits.pendingCountBadge', { count: pendingTraitsCount })}
                </span>
              )}
            </div>

            {traitReviewNotice && (
              <div
                role="status"
                className="rounded-xl border border-gs-border bg-gs-success-bg px-3.5 py-2.5 text-xs font-medium text-gs-success-fg flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 text-gs-success-fg shrink-0" aria-hidden="true" />
                <span className="break-words">{traitReviewNotice}</span>
              </div>
            )}

            {pendingTraitSuggestions.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg px-4 py-4 text-center space-y-1">
                <p className="text-xs font-semibold text-gs-text">
                  {t('admin.content.traits.pendingEmptyTitle')}
                </p>
                <p className="text-xs text-gs-muted">
                  {t('admin.content.traits.pendingEmpty')}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingTraitSuggestions.map((suggestion) => (
                  <TraitSuggestionReviewCard
                    key={suggestion.id}
                    suggestion={suggestion}
                    catalog={traitCatalog}
                    onReviewed={async (message) => {
                      setTraitReviewNotice(message);
                      await onRefreshTraits();
                    }}
                  />
                ))}
              </div>
            )}
          </section>

          {/* 2. Active Catalog Browser */}
          <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-3">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-gs-text tabular-nums">
                {t('admin.content.traits.catalogHeading', { count: traitCatalog.length })}
              </h3>
              <p className="text-xs text-gs-muted mt-0.5">
                {t('admin.content.traits.catalogSubtitle')}
              </p>
            </div>

            {/* Single-row Search + Category Filter sheet trigger (matches Communities / People) */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0 flex items-center">
                <Search
                  className="w-[18px] h-[18px] text-gs-muted absolute left-4 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder={t('admin.content.traits.searchPlaceholder')}
                  aria-label={t('admin.content.traits.searchAria')}
                  className="w-full min-h-11 pl-11 pr-11 rounded-full bg-gs-field border border-transparent focus:border-gs-green text-sm text-gs-text placeholder:text-gs-muted focus:outline-none focus:ring-2 focus:ring-gs-green/25 transition"
                />
                {catalogSearch && (
                  <button
                    type="button"
                    onClick={() => setCatalogSearch('')}
                    aria-label={t('admin.content.traits.clearSearchAria')}
                    className="absolute right-0 h-11 w-11 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCategoryFilterOpen(true)}
                aria-expanded={categoryFilterOpen}
                className={`min-h-11 px-3.5 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition ${
                  catalogCategoryFilter !== 'all'
                    ? 'bg-gs-green-tint border-gs-green text-gs-green'
                    : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
                }`}
              >
                <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {catalogCategoryFilter !== 'all'
                    ? TRAIT_CATEGORY_LABELS[catalogCategoryFilter]
                    : t('admin.content.traits.categoryFilterButton')}
                </span>
              </button>
            </div>

            {filteredAdminCatalog.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-5 text-center text-xs text-gs-muted">
                {t('admin.content.traits.catalogEmpty')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {filteredAdminCatalog.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-gs-border bg-gs-bg p-3 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-gs-text break-words">
                          {entry.name}
                        </span>
                        <span className="rounded-full border border-gs-border bg-gs-surface px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gs-muted">
                          {TRAIT_CATEGORY_LABELS[entry.category]}
                        </span>
                      </div>
                      {entry.aliases.length > 0 && (
                        <p className="text-[11px] text-gs-muted mt-1 break-words">
                          {t('admin.content.traits.aliasesLine', {
                            aliases: entry.aliases.join(', '),
                          })}
                        </p>
                      )}
                    </div>
                    <span className="text-[10px] font-mono text-gs-muted shrink-0">
                      {entry.source === 'starter'
                        ? t('admin.content.traits.sourceStarter')
                        : t('admin.content.traits.sourceCatalog')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3. Reviewed History */}
          {reviewedTraitSuggestions.length > 0 && (
            <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-3">
              <h3 className="text-[15px] font-bold text-gs-text tabular-nums">
                {t('admin.content.traits.reviewedHeading', {
                  count: reviewedTraitSuggestions.length,
                })}
              </h3>
              <div className="space-y-2">
                {reviewedTraitSuggestions.slice(0, 20).map((sug) => (
                  <div
                    key={sug.id}
                    className="rounded-xl border border-gs-border bg-gs-bg px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0 break-words">
                      <span className="font-semibold text-gs-text">{sug.term}</span>
                      <span className="mx-1.5 text-gs-border">·</span>
                      <span className="text-gs-muted">
                        {TRAIT_CATEGORY_LABELS[sug.category]}
                      </span>
                      {sug.matchedTraitName && (
                        <>
                          <span className="mx-1.5 text-gs-border">→</span>
                          <span className="font-medium text-gs-success-fg">
                            {sug.matchedTraitName}
                          </span>
                        </>
                      )}
                      {sug.adminNote && (
                        <span className="ml-2 text-gs-muted">({sug.adminNote})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] shrink-0">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold uppercase ${
                          sug.status === 'rejected'
                            ? 'bg-gs-field text-gs-muted'
                            : 'bg-gs-success-bg text-gs-success-fg'
                        }`}
                      >
                        {sug.status}
                      </span>
                      <span className="text-gs-muted tabular-nums">
                        {sug.reviewedAt
                          ? new Date(sug.reviewedAt).toLocaleDateString()
                          : new Date(sug.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Trait Category Filter Bottom Sheet */}
          {categoryFilterOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="traits-category-sheet-title"
              className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
              onClick={() => setCategoryFilterOpen(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full md:max-w-sm bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 shadow-xl max-h-[82dvh] flex flex-col"
              >
                <div
                  aria-hidden="true"
                  className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden shrink-0"
                />
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <h3 id="traits-category-sheet-title" className="text-base font-bold text-gs-text">
                    {t('admin.content.traits.categorySheetTitle')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setCategoryFilterOpen(false)}
                    aria-label={t('admin.content.traits.categoryCloseAria')}
                    className="h-11 w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
                <div className="space-y-1.5 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setCatalogCategoryFilter('all');
                      setCategoryFilterOpen(false);
                    }}
                    className={`w-full min-h-11 px-4 rounded-xl border text-left flex items-center justify-between gap-3 text-sm transition tabular-nums ${
                      catalogCategoryFilter === 'all'
                        ? 'bg-gs-green-tint border-gs-green text-gs-green font-bold'
                        : 'bg-gs-surface border-gs-border text-gs-text font-medium hover:bg-gs-field'
                    }`}
                  >
                    <span>
                      {t('admin.content.traits.allCategories', { count: traitCatalog.length })}
                    </span>
                    {catalogCategoryFilter === 'all' && (
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                  {TRAIT_CATEGORIES.map((category) => {
                    const count = traitCatalog.filter((c) => c.category === category).length;
                    const selected = catalogCategoryFilter === category;
                    return (
                      <button
                        key={category}
                        type="button"
                        onClick={() => {
                          setCatalogCategoryFilter(category);
                          setCategoryFilterOpen(false);
                        }}
                        className={`w-full min-h-11 px-4 rounded-xl border text-left flex items-center justify-between gap-3 text-sm transition tabular-nums ${
                          selected
                            ? 'bg-gs-green-tint border-gs-green text-gs-green font-bold'
                            : 'bg-gs-surface border-gs-border text-gs-text font-medium hover:bg-gs-field'
                        }`}
                      >
                        <span>
                          {TRAIT_CATEGORY_LABELS[category]} ({count})
                        </span>
                        {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface TraitSuggestionReviewCardProps {
  suggestion: TraitSuggestionRecord;
  catalog: TraitCatalogEntry[];
  onReviewed: (message: string) => Promise<void>;
}

const TraitSuggestionReviewCard: React.FC<TraitSuggestionReviewCardProps> = ({
  suggestion,
  catalog,
  onReviewed,
}) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'approve_new' | 'merge_existing' | 'reject'>('approve_new');
  const [canonicalName, setCanonicalName] = useState(suggestion.term);
  const [category, setCategory] = useState<TraitCategory>(suggestion.category);
  const [aliasesInput, setAliasesInput] = useState('');
  const [targetTraitId, setTargetTraitId] = useState(() => catalog[0]?.id || '');
  const [adminNote, setAdminNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!targetTraitId && catalog.length > 0) {
      setTargetTraitId(catalog[0].id);
    }
  }, [catalog, targetTraitId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrMsg(null);
    try {
      const aliases = aliasesInput
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      await adminReviewTraitSuggestionFs({
        suggestionId: suggestion.id,
        decision: mode,
        canonicalName: canonicalName.trim(),
        category,
        aliases,
        targetTraitId,
        adminNote: adminNote.trim(),
      });
      const summaryMsg =
        mode === 'approve_new'
          ? t('admin.content.traits.addedNotice', {
              name: canonicalName.trim() || suggestion.term,
              category: TRAIT_CATEGORY_LABELS[category],
            })
          : mode === 'merge_existing'
            ? t('admin.content.traits.mappedNotice', { term: suggestion.term })
            : t('admin.content.traits.rejectedNotice', { term: suggestion.term });
      await onReviewed(summaryMsg);
    } catch (err) {
      console.error('Could not save trait review decision:', err);
      setErrMsg(t('admin.content.traits.reviewError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-gs-border bg-gs-bg p-3.5 sm:p-4 space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Tag className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
          <span className="text-sm font-bold text-gs-text break-words">{suggestion.term}</span>
          <span className="rounded-full border border-gs-border bg-gs-surface px-2.5 py-0.5 text-[10px] font-semibold uppercase text-gs-muted">
            {t('admin.content.traits.suggestedBadge', {
              category: TRAIT_CATEGORY_LABELS[suggestion.category],
            })}
          </span>
        </div>
        <span className="text-[11px] text-gs-muted tabular-nums">
          {t('admin.content.traits.submittedDate', {
            date: new Date(suggestion.createdAt).toLocaleDateString(),
          })}
        </span>
      </div>

      {/* Action mode switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMode('approve_new')}
          className={`min-h-11 px-3.5 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'approve_new'
              ? 'bg-gs-green-tint border-gs-green text-gs-green'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('admin.content.traits.modeAdd')}</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('merge_existing')}
          className={`min-h-11 px-3.5 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'merge_existing'
              ? 'bg-gs-green-tint border-gs-green text-gs-green'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <Link2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('admin.content.traits.modeMerge')}</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('reject')}
          className={`min-h-11 px-3.5 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'reject'
              ? 'bg-gs-error-bg border-gs-error-fg text-gs-error-fg'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('admin.content.traits.modeReject')}</span>
        </button>
      </div>

      {mode === 'approve_new' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-gs-text mb-1">
              {t('admin.content.traits.canonicalLabel')}
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={canonicalName}
              onChange={(e) => setCanonicalName(e.target.value)}
              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gs-text mb-1">
              {t('admin.content.traits.categoryLabel')}
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TraitCategory)}
              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              {TRAIT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {TRAIT_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gs-text mb-1">
              {t('admin.content.traits.extraAliasesLabel')}
            </label>
            <input
              type="text"
              value={aliasesInput}
              onChange={(e) => setAliasesInput(e.target.value)}
              placeholder={t('admin.content.traits.extraAliasesPlaceholder')}
              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>
        </div>
      )}

      {mode === 'merge_existing' && (
        <div>
          <label className="block text-[11px] font-semibold text-gs-text mb-1">
            {t('admin.content.traits.mergeTargetLabel', { term: suggestion.term })}
          </label>
          <select
            value={targetTraitId}
            onChange={(e) => setTargetTraitId(e.target.value)}
            className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
          >
            {catalog.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} ({TRAIT_CATEGORY_LABELS[entry.category]})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <input
          type="text"
          maxLength={240}
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          placeholder={t('admin.content.traits.adminNotePlaceholder')}
          className="flex-1 min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
        />
        <button
          type="submit"
          disabled={submitting}
          className={`min-h-11 px-5 py-2 rounded-full text-xs font-semibold disabled:opacity-60 shrink-0 transition ${
            mode === 'reject'
              ? 'bg-gs-error-fg text-gs-surface hover:opacity-95'
              : 'bg-gs-green text-gs-surface hover:opacity-95'
          }`}
        >
          {submitting
            ? t('common.saving')
            : mode === 'approve_new'
              ? t('admin.content.traits.submitApprove')
              : mode === 'merge_existing'
                ? t('admin.content.traits.submitMerge')
                : t('admin.content.traits.submitReject')}
        </button>
      </div>

      {errMsg && (
        <div
          role="alert"
          className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-gs-error-fg shrink-0" aria-hidden="true" />
          <span>{errMsg}</span>
        </div>
      )}
    </form>
  );
};
