import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle,
  Link2,
  Lock,
  Plus,
  RotateCw,
  Search,
  Tag,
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
  onRefreshApprovalsCounts: () => Promise<void> | void;
  onRefreshTraits: () => Promise<void> | void;
}

export const ContentArea: React.FC<ContentAreaProps> = ({
  subSection,
  onSubSectionChange,
  contentBadgeCount,
  traitSuggestions,
  traitCatalog,
  onRefreshApprovalsCounts,
  onRefreshTraits,
}) => {
  const { t } = useTranslation();

  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<TraitCategory | 'all'>('all');
  const [traitReviewNotice, setTraitReviewNotice] = useState<string | null>(null);
  const [refreshingTraits, setRefreshingTraits] = useState(false);

  const handleRefreshTraitsClick = async () => {
    setRefreshingTraits(true);
    try {
      await onRefreshTraits();
    } finally {
      setRefreshingTraits(false);
    }
  };

  const pendingTraitSuggestions = traitSuggestions.filter((s) => s.status === 'pending');
  const reviewedTraitSuggestions = traitSuggestions.filter((s) => s.status !== 'pending');
  const pendingTraitsCount = pendingTraitSuggestions.length;
  const filteredAdminCatalog = filterTraitCatalog(
    traitCatalog,
    catalogSearch,
    catalogCategoryFilter,
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[26px] font-bold leading-tight text-gs-text tracking-tight">
            {t('admin.content.title')}
          </h2>
          <p className="text-xs text-gs-muted mt-0.5 tabular-nums">
            {t(
              contentBadgeCount === 1
                ? 'admin.content.waitingSingular'
                : 'admin.content.waitingPlural',
              { count: contentBadgeCount },
            )}
          </p>
        </div>
        {subSection === 'traits' && (
          <button
            type="button"
            onClick={() => void handleRefreshTraitsClick()}
            disabled={refreshingTraits}
            aria-label={t('admin.content.traits.refreshAria')}
            className="h-11 w-11 rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field inline-flex items-center justify-center shrink-0 transition disabled:opacity-60"
          >
            <RotateCw
              className={`w-[18px] h-[18px] ${refreshingTraits ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
        {(
          [
            { id: 'approvals' as const, label: t('admin.content.chip.approvals') },
            {
              id: 'traits' as const,
              label:
                pendingTraitsCount > 0
                  ? `${t('admin.content.chip.traits')} (${pendingTraitsCount})`
                  : t('admin.content.chip.traits'),
            },
          ] as const
        ).map((sub) => (
          <button
            key={sub.id}
            type="button"
            onClick={() => onSubSectionChange(sub.id)}
            className={`min-h-11 px-4 rounded-full text-[13px] font-semibold border whitespace-nowrap shrink-0 transition ${
              subSection === sub.id
                ? 'bg-gs-green text-gs-surface border-gs-green'
                : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-field'
            }`}
          >
            {sub.label}
          </button>
        ))}
      </div>

      {subSection === 'approvals' && (
        <AdminApprovalsPanel onQueueMutated={onRefreshApprovalsCounts} />
      )}

      {subSection === 'traits' && (
        <div className="space-y-5">
          {/* 1. Pending Suggestions Queue first */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-gs-text">
                  {t('admin.content.traits.pendingHeading', {
                    count: pendingTraitSuggestions.length,
                  })}
                </h3>
                <p className="text-xs text-gs-muted mt-0.5">
                  Unmatched terms submitted by profile owners. Only the submitting user and admins
                  can view pending suggestions until they are approved into the catalog or mapped
                  as an alias.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border border-gs-border px-3 py-1 text-xs font-semibold shrink-0 self-start sm:self-auto ${
                  pendingTraitsCount > 0
                    ? 'bg-gs-warning-bg text-gs-warning-fg'
                    : 'bg-gs-bg text-gs-muted'
                }`}
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{pendingTraitsCount} pending</span>
              </span>
            </div>

            {traitReviewNotice && (
              <div
                role="status"
                className="rounded-xl border border-gs-border bg-gs-success-bg px-3.5 py-2.5 text-xs font-medium text-gs-success-fg flex items-center gap-2"
              >
                <CheckCircle className="w-4 h-4 text-gs-success-fg shrink-0" />
                <span>{traitReviewNotice}</span>
              </div>
            )}

            {pendingTraitSuggestions.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-5 text-xs text-gs-muted">
                {t('admin.content.traits.pendingEmpty')}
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
          </div>

          {/* 2. Active Catalog Browser (with 7 allowed categories) */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-gs-text">
                  {t('admin.content.traits.catalogHeading', { count: traitCatalog.length })}
                </h3>
                <p className="text-xs text-gs-muted mt-0.5">
                  Limited strictly to Talent, Hobby, Skill, Passion, Language, Sport, and Craft.
                  Faith, belief, values, cause, and personality categories are excluded.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 min-w-0 sm:flex-initial">
                  <Search className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Filter catalog or aliases..."
                    className="min-h-11 pl-9 pr-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-full focus:outline-none focus:ring-2 focus:ring-gs-green w-full sm:w-56"
                  />
                </div>
                {catalogCategoryFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCatalogCategoryFilter('all')}
                    className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-bg shrink-0 transition"
                  >
                    All categories
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {TRAIT_CATEGORIES.map((category) => {
                const count = traitCatalog.filter((c) => c.category === category).length;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() =>
                      setCatalogCategoryFilter((prev) => (prev === category ? 'all' : category))
                    }
                    className={`min-h-11 p-3 rounded-xl border text-left transition ${
                      catalogCategoryFilter === category
                        ? 'border-gs-green bg-gs-green text-gs-surface'
                        : 'border-gs-border bg-gs-bg hover:bg-gs-field text-gs-text'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-semibold uppercase tracking-wide ${
                        catalogCategoryFilter === category
                          ? 'text-gs-on-green-label'
                          : 'text-gs-muted'
                      }`}
                    >
                      {TRAIT_CATEGORY_LABELS[category]}
                    </p>
                    <p className="text-xl font-bold mt-0.5 tabular-nums">{count}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredAdminCatalog.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-gs-border bg-gs-bg p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-gs-text">{entry.name}</span>
                      <span className="rounded-full border border-gs-border bg-gs-surface px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gs-muted">
                        {TRAIT_CATEGORY_LABELS[entry.category]}
                      </span>
                    </div>
                    {entry.aliases.length > 0 && (
                      <p className="text-[11px] text-gs-muted mt-1">
                        Aliases: {entry.aliases.join(', ')}
                      </p>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-gs-muted shrink-0">
                    {entry.source === 'starter' ? 'starter' : 'catalog'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Reviewed History */}
          {reviewedTraitSuggestions.length > 0 && (
            <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-3">
              <h3 className="text-base font-bold text-gs-text">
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
          ? `Added "${canonicalName.trim() || suggestion.term}" (${TRAIT_CATEGORY_LABELS[category]}) to the catalog.`
          : mode === 'merge_existing'
            ? `Mapped "${suggestion.term}" as an alias in the catalog.`
            : `Marked suggestion "${suggestion.term}" as not added.`;
      await onReviewed(summaryMsg);
    } catch (err) {
      console.error('Could not save trait review decision:', err);
      setErrMsg("We couldn't save that decision right now. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Tag className="w-4 h-4 text-gs-green shrink-0" />
          <span className="text-sm font-bold text-gs-text">{suggestion.term}</span>
          <span className="rounded-full border border-gs-border bg-gs-surface px-2.5 py-0.5 text-[10px] font-semibold uppercase text-gs-muted">
            Suggested: {TRAIT_CATEGORY_LABELS[suggestion.category]}
          </span>
        </div>
        <span className="text-[11px] text-gs-muted tabular-nums">
          Submitted {new Date(suggestion.createdAt).toLocaleDateString()}
        </span>
      </div>

      {/* Action mode switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMode('approve_new')}
          className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'approve_new'
              ? 'bg-gs-green-tint border-gs-green text-gs-green'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Add to catalog</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('merge_existing')}
          className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'merge_existing'
              ? 'bg-gs-green-tint border-gs-green text-gs-green'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <Link2 className="w-3.5 h-3.5 shrink-0" />
          <span>Map as alias to existing</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('reject')}
          className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'reject'
              ? 'bg-gs-error-bg border-gs-error-fg text-gs-error-fg'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Do not add</span>
        </button>
      </div>

      {mode === 'approve_new' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-gs-text mb-1">
              Canonical name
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
              Allowed category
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
              Extra aliases (comma-separated)
            </label>
            <input
              type="text"
              value={aliasesInput}
              onChange={(e) => setAliasesInput(e.target.value)}
              placeholder="e.g. local name, alternate spelling"
              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>
        </div>
      )}

      {mode === 'merge_existing' && (
        <div>
          <label className="block text-[11px] font-semibold text-gs-text mb-1">
            Add &ldquo;{suggestion.term}&rdquo; as an alias for:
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
          placeholder="Optional admin note..."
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
            ? 'Saving...'
            : mode === 'approve_new'
              ? 'Approve & Add to Catalog'
              : mode === 'merge_existing'
                ? 'Map Alias'
                : 'Reject Suggestion'}
        </button>
      </div>

      {errMsg && (
        <div
          role="alert"
          className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-gs-error-fg shrink-0" />
          <span>{errMsg}</span>
        </div>
      )}
    </form>
  );
};
