import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Lock,
  Search,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  KIN_SUGGESTION_FACT_LABELS,
  createKinProfileSuggestionFs,
  getSuggestionEligibilityForRelativeFs,
  listSentKinSuggestionsFs,
  listTraitCatalogFs,
  unblockRelativeFs,
  withdrawKinProfileSuggestionFs,
  type KinSuggestionEligibility,
} from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  STARTER_TRAIT_CATALOG,
  TRAIT_CATEGORIES,
  TRAIT_CATEGORY_LABELS,
  normalizeTraitTerm,
} from '../lib/trait-catalog.ts';
import type {
  FamilyTreeNode,
  KinProfileSuggestionRecord,
  KinSuggestionFactField,
  KinSuggestionKind,
  TraitCatalogEntry,
  TraitCategory,
  UserTraitSelection,
} from '../types.ts';

interface SuggestProfileFactModalProps {
  isOpen: boolean;
  onClose: () => void;
  suggesterUid: string;
  node: FamilyTreeNode;
  onSubmitted?: () => void;
}

const FACT_FIELD_ORDER: KinSuggestionFactField[] = [
  'tagline',
  'occupation',
  'currentCity',
  'originSummary',
  'languages',
  'bio',
  'lifeHighlight',
];

export const SuggestProfileFactModal: React.FC<SuggestProfileFactModalProps> = ({
  isOpen,
  onClose,
  suggesterUid,
  node,
  onSubmitted,
}) => {
  const [loading, setLoading] = useState(true);
  const [eligibility, setEligibility] = useState<KinSuggestionEligibility | null>(null);
  const [sentSuggestions, setSentSuggestions] = useState<KinProfileSuggestionRecord[]>([]);
  const [catalog, setCatalog] = useState<TraitCatalogEntry[]>(STARTER_TRAIT_CATALOG);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [kind, setKind] = useState<KinSuggestionKind>('trait');
  const [selectedTrait, setSelectedTrait] = useState<UserTraitSelection | null>(null);
  const [traitSearch, setTraitSearch] = useState('');
  const [traitCategoryFilter, setTraitCategoryFilter] = useState<'all' | TraitCategory>('all');

  const [factField, setFactField] = useState<KinSuggestionFactField>('occupation');
  const [factValue, setFactValue] = useState('');
  const [hlTitle, setHlTitle] = useState('');
  const [hlPeriod, setHlPeriod] = useState('');
  const [hlDetail, setHlDetail] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busySentId, setBusySentId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [elig, sent, cat] = await Promise.all([
        getSuggestionEligibilityForRelativeFs(suggesterUid, {
          memberDocId: node.memberDocId,
          personId: node.personId,
          linkedUid: node.linkedUid || undefined,
          fallbackName: `${node.firstName} ${node.lastName}`.trim(),
          fallbackRelationship: node.relationshipType,
        }),
        listSentKinSuggestionsFs(suggesterUid),
        listTraitCatalogFs().catch(() => STARTER_TRAIT_CATALOG),
      ]);
      setEligibility(elig);
      setCatalog(cat);
      setSentSuggestions(
        sent.filter((s) =>
          elig.targetMemberId
            ? s.targetMemberId === elig.targetMemberId
            : s.targetName.toLowerCase() === `${node.firstName} ${node.lastName}`.trim().toLowerCase(),
        ),
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not load suggestion eligibility.'));
    } finally {
      setLoading(false);
    }
  }, [suggesterUid, node.memberDocId, node.personId, node.linkedUid, node.firstName, node.lastName, node.relationshipType]);

  useEffect(() => {
    if (!isOpen) return;
    void loadData();
  }, [isOpen, loadData]);

  const filteredCatalog = useMemo(() => {
    const q = normalizeTraitTerm(traitSearch);
    return catalog
      .filter((entry) => {
        if (traitCategoryFilter !== 'all' && entry.category !== traitCategoryFilter) return false;
        if (!q) return true;
        if (normalizeTraitTerm(entry.name).includes(q)) return true;
        return entry.aliases.some((a) => normalizeTraitTerm(a).includes(q));
      })
      .slice(0, 24);
  }, [catalog, traitSearch, traitCategoryFilter]);

  if (!isOpen) return null;

  const targetFullName = `${node.firstName} ${node.lastName}`.trim();
  const isUnjoinedLiving = Boolean(node.isLiving && !node.hasAccount);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eligibility?.eligible) return;
    setErrorMsg(null);
    setNoticeMsg(null);

    if (kind === 'trait' && !selectedTrait) {
      setErrorMsg('Select a trait from one of the allowed categories.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createKinProfileSuggestionFs(suggesterUid, {
        targetMemberId: eligibility.targetMemberId,
        targetPersonId: node.personId,
        targetLinkedUid: node.linkedUid || undefined,
        fallbackName: targetFullName,
        fallbackRelationship: node.relationshipType,
        kind,
        trait: kind === 'trait' && selectedTrait ? selectedTrait : undefined,
        factField: kind === 'fact' ? factField : undefined,
        factValue: kind === 'fact' && factField !== 'lifeHighlight' ? factValue : undefined,
        factHighlight:
          kind === 'fact' && factField === 'lifeHighlight'
            ? { title: hlTitle, period: hlPeriod, detail: hlDetail }
            : undefined,
        note,
      });

      setSentSuggestions((prev) => [created, ...prev]);
      setSelectedTrait(null);
      setFactValue('');
      setHlTitle('');
      setHlPeriod('');
      setHlDetail('');
      setNote('');
      setNoticeMsg(
        created.targetUid
          ? `Sent privately to ${node.firstName}. Only you and ${node.firstName} can see it until accepted.`
          : `Saved privately to your account. It will only be offered to ${node.firstName} after they join GeoSmart.`,
      );
      onSubmitted?.();
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not send this suggestion.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleWithdraw = async (sugId: string) => {
    setBusySentId(sugId);
    setErrorMsg(null);
    try {
      await withdrawKinProfileSuggestionFs(suggesterUid, sugId);
      setSentSuggestions((prev) => prev.filter((s) => s.id !== sugId));
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not withdraw suggestion.'));
    } finally {
      setBusySentId(null);
    }
  };

  const handleUnblockInline = async () => {
    const targetKey = eligibility?.targetUid || eligibility?.targetMemberId;
    if (!targetKey) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await unblockRelativeFs(suggesterUid, targetKey);
      await loadData();
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not remove hide & block.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] bg-gs-text/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="suggest-kin-fact-title"
        className="w-full max-w-lg bg-gs-surface rounded-2xl shadow-2xl border border-gs-border overflow-hidden flex flex-col max-h-[90dvh]"
      >
        <div className="bg-gs-green px-5 py-4 text-gs-surface flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h4 id="suggest-kin-fact-title" className="font-bold text-base truncate">
              Suggest trait or fact for {targetFullName}
            </h4>
            <p className="text-xs text-gs-on-green-label truncate">
              Private between you and {node.firstName} until accepted
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close suggest dialog"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-on-green-label hover:bg-gs-surface/10 hover:text-gs-surface transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1 text-sm text-gs-text">
          {/* Privacy Guard Notice */}
          <div className="rounded-xl border border-gs-border bg-gs-green-tint p-3.5 text-xs text-gs-text flex items-start gap-2.5 leading-relaxed">
            <Lock className="w-4 h-4 text-gs-green shrink-0 mt-0.5" />
            <span>
              {isUnjoinedLiving
                ? `${node.firstName} has not joined GeoSmart yet. Any suggestion you record here stays completely private to you and will only be offered to ${node.firstName} after they join and link their account.`
                : `Visible only to you and ${node.firstName} until accepted. ${node.firstName} keeps full control over whether to add it and who can see it.`}
            </span>
          </div>

          {noticeMsg && (
            <div
              role="status"
              className="rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3 text-xs font-medium text-gs-success-fg flex items-center gap-2"
            >
              <Check className="w-4 h-4 text-gs-success-fg shrink-0" />
              <span>{noticeMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-gs-error-fg/25 bg-gs-error-bg p-3 text-xs font-medium text-gs-error-fg flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-gs-error-fg shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {loading ? (
            <p className="text-xs text-gs-muted py-4 text-center">Checking family permissions…</p>
          ) : !eligibility?.eligible ? (
            <div className="rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg p-4 space-y-3 text-xs text-gs-warning-fg">
              <p className="leading-relaxed">
                {eligibility?.reason || 'You do not currently have permission to suggest additions for this relative.'}
              </p>
              {eligibility?.isBlockedByMe && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleUnblockInline()}
                  className="min-h-11 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gs-green text-gs-surface font-semibold"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Unblock {node.firstName}</span>
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Kind Switch */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-gs-field border border-gs-border">
                <button
                  type="button"
                  onClick={() => setKind('trait')}
                  className={`min-h-11 rounded-lg px-3 text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                    kind === 'trait'
                      ? 'bg-gs-surface text-gs-green shadow-xs'
                      : 'text-gs-muted hover:text-gs-text'
                  }`}
                >
                  <Tag className="w-4 h-4" />
                  <span>Suggest Trait</span>
                </button>
                <button
                  type="button"
                  onClick={() => setKind('fact')}
                  className={`min-h-11 rounded-lg px-3 text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                    kind === 'fact'
                      ? 'bg-gs-surface text-gs-green shadow-xs'
                      : 'text-gs-muted hover:text-gs-text'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Suggest Fact</span>
                </button>
              </div>

              {kind === 'trait' ? (
                <div className="space-y-3">
                  <div>
                    <p className="text-xs text-gs-muted mb-2">
                      Pick from the allowed catalog categories: talent, hobby, skill, passion, language, sport, or craft.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={traitSearch}
                          onChange={(e) => setTraitSearch(e.target.value)}
                          placeholder="Search traits (e.g. Tailoring, Piano, Yoruba)"
                          className="w-full min-h-11 pl-9 pr-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                        />
                      </div>
                      <select
                        aria-label="Filter trait category"
                        value={traitCategoryFilter}
                        onChange={(e) => setTraitCategoryFilter(e.target.value as 'all' | TraitCategory)}
                        className="min-h-11 px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      >
                        <option value="all">All categories</option>
                        {TRAIT_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {TRAIT_CATEGORY_LABELS[cat]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {selectedTrait && (
                    <div className="rounded-lg border border-gs-green/30 bg-gs-green-tint px-3 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-gs-green">
                        Selected: {selectedTrait.name} ({TRAIT_CATEGORY_LABELS[selectedTrait.category]})
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedTrait(null)}
                        className="min-h-11 px-2 text-gs-muted hover:text-gs-text font-medium"
                      >
                        Clear
                      </button>
                    </div>
                  )}

                  <div className="max-h-48 overflow-y-auto border border-gs-border rounded-xl divide-y divide-gs-border bg-gs-surface">
                    {filteredCatalog.length === 0 ? (
                      <p className="p-3 text-xs text-gs-muted text-center">
                        No matching traits in the catalog. Try a simpler word or clear filters.
                      </p>
                    ) : (
                      filteredCatalog.map((item) => {
                        const isPicked = selectedTrait?.id === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() =>
                              setSelectedTrait({
                                id: item.id,
                                name: item.name,
                                category: item.category,
                              })
                            }
                            className={`w-full min-h-11 px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs transition ${
                              isPicked ? 'bg-gs-green-tint text-gs-green font-semibold' : 'hover:bg-gs-bg text-gs-text'
                            }`}
                          >
                            <span>{item.name}</span>
                            <span className="text-[11px] text-gs-muted uppercase tracking-wide">
                              {TRAIT_CATEGORY_LABELS[item.category]}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      Which fact would you like to suggest?
                    </label>
                    <select
                      value={factField}
                      onChange={(e) => setFactField(e.target.value as KinSuggestionFactField)}
                      className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                    >
                      {FACT_FIELD_ORDER.map((field) => (
                        <option key={field} value={field}>
                          {KIN_SUGGESTION_FACT_LABELS[field]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {factField === 'lifeHighlight' ? (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-gs-text mb-1">
                            Milestone or title <span className="text-gs-error-fg">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={120}
                            value={hlTitle}
                            onChange={(e) => setHlTitle(e.target.value)}
                            placeholder="e.g. Opened tailoring workshop"
                            className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gs-text mb-1">
                            Year / period
                          </label>
                          <input
                            type="text"
                            maxLength={40}
                            value={hlPeriod}
                            onChange={(e) => setHlPeriod(e.target.value)}
                            placeholder="e.g. 1998"
                            className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gs-text mb-1">
                          Short detail (optional)
                        </label>
                        <textarea
                          rows={2}
                          maxLength={400}
                          value={hlDetail}
                          onChange={(e) => setHlDetail(e.target.value)}
                          placeholder="Brief context or memory"
                          className="w-full px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                        />
                      </div>
                    </div>
                  ) : factField === 'bio' ? (
                    <div>
                      <label className="block text-xs font-medium text-gs-text mb-1">
                        Suggested bio <span className="text-gs-error-fg">*</span>
                      </label>
                      <textarea
                        rows={3}
                        required
                        maxLength={1500}
                        value={factValue}
                        onChange={(e) => setFactValue(e.target.value)}
                        placeholder={`Write a short bio note ${node.firstName} can review and adopt`}
                        className="w-full px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-medium text-gs-text mb-1">
                        Suggested value <span className="text-gs-error-fg">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={
                          factField === 'tagline'
                            ? 160
                            : factField === 'originSummary'
                              ? 200
                              : factField === 'languages'
                                ? 240
                                : 120
                        }
                        value={factValue}
                        onChange={(e) => setFactValue(e.target.value)}
                        placeholder={
                          factField === 'currentCity'
                            ? 'City or country only (e.g. Lagos, Nigeria)'
                            : factField === 'languages'
                              ? 'Comma-separated (e.g. Igbo, English)'
                              : factField === 'occupation'
                                ? 'e.g. Nurse, Educator, Mason'
                                : factField === 'originSummary'
                                  ? 'e.g. Umuahia, Abia State'
                                  : 'A short one-line intro'
                        }
                        className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                      {factField === 'currentCity' && (
                        <p className="text-[11px] text-gs-muted mt-1">
                          Keep residence at city or country level only.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-gs-text mb-1">
                  Note for {node.firstName} (optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Why you think this fits their profile"
                  className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-lg bg-gs-field text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-xs font-medium text-gs-text hover:bg-gs-bg"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-11 px-5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold disabled:opacity-60 whitespace-nowrap"
                >
                  {submitting
                    ? 'Saving…'
                    : isUnjoinedLiving
                      ? 'Save privately until joined'
                      : `Send to ${node.firstName}`}
                </button>
              </div>
            </form>
          )}

          {/* Suggester's own sent suggestions for this person */}
          {sentSuggestions.length > 0 && (
            <div className="border-t border-gs-border pt-4 space-y-2.5">
              <h5 className="text-xs font-bold uppercase tracking-wide text-gs-muted">
                Your suggestions for {node.firstName}
              </h5>
              <ul className="divide-y divide-gs-border border border-gs-border rounded-xl bg-gs-bg">
                {sentSuggestions.map((sug) => {
                  const summary =
                    sug.kind === 'trait' && sug.trait
                      ? `${sug.trait.name} (${TRAIT_CATEGORY_LABELS[sug.trait.category]})`
                      : sug.factField === 'lifeHighlight' && sug.factHighlight
                        ? `Highlight: ${sug.factHighlight.title}`
                        : sug.factField
                          ? `${KIN_SUGGESTION_FACT_LABELS[sug.factField]}: ${sug.factValue}`
                          : sug.factValue;

                  const statusLabel = !sug.targetUid
                    ? `Private to you until ${node.firstName} joins`
                    : sug.status === 'pending'
                      ? `Waiting for ${node.firstName} to review`
                      : sug.status === 'accepted'
                        ? `Accepted by ${node.firstName}`
                        : `Declined by ${node.firstName}`;

                  return (
                    <li
                      key={sug.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-gs-text truncate">{summary}</p>
                        <p className="text-[11px] text-gs-muted flex items-center gap-1">
                          {!sug.targetUid && <Clock className="w-3 h-3 text-gs-muted shrink-0" />}
                          <span>{statusLabel}</span>
                        </p>
                      </div>
                      {sug.status === 'pending' && (
                        <button
                          type="button"
                          disabled={busySentId === sug.id}
                          onClick={() => void handleWithdraw(sug.id)}
                          aria-label={`Withdraw suggestion ${summary}`}
                          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-error-bg hover:text-gs-error-fg transition shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
