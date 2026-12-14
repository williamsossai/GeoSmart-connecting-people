import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Inbox,
  Lock,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  KIN_SUGGESTION_FACT_LABELS,
  blockRelativeFs,
  listBlockedRelativesFs,
  listIncomingKinSuggestionsFs,
  reviewKinProfileSuggestionFs,
  unblockRelativeFs,
  withdrawKinProfileSuggestionFs,
} from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import { TRAIT_CATEGORY_LABELS } from '../lib/trait-catalog.ts';
import type { BlockedRelativeRecord, KinProfileSuggestionRecord } from '../types.ts';

interface KinSuggestionsInboxProps {
  uid: string;
  onAccepted: () => Promise<void> | void;
}

export const KinSuggestionsInbox: React.FC<KinSuggestionsInboxProps> = ({ uid, onAccepted }) => {
  const [suggestions, setSuggestions] = useState<KinProfileSuggestionRecord[]>([]);
  const [blockedRelatives, setBlockedRelatives] = useState<BlockedRelativeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmBlockTarget, setConfirmBlockTarget] = useState<{
    sugId: string;
    suggesterUid: string;
    suggesterName: string;
  } | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showBlocked, setShowBlocked] = useState(false);

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [incoming, blocked] = await Promise.all([
        listIncomingKinSuggestionsFs(uid),
        listBlockedRelativesFs(uid).catch(() => [] as BlockedRelativeRecord[]),
      ]);
      setSuggestions(incoming);
      setBlockedRelatives(blocked);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not load family suggestions.'));
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  const pendingSuggestions = useMemo(
    () => suggestions.filter((s) => s.status === 'pending'),
    [suggestions],
  );
  const reviewedSuggestions = useMemo(
    () => suggestions.filter((s) => s.status !== 'pending'),
    [suggestions],
  );

  const showTempNotice = (msg: string) => {
    setNoticeMsg(msg);
    window.setTimeout(() => {
      setNoticeMsg((prev) => (prev === msg ? null : prev));
    }, 3600);
  };

  const handleDecision = async (sug: KinProfileSuggestionRecord, decision: 'accept' | 'reject') => {
    setBusyId(sug.id);
    setErrorMsg(null);
    try {
      await reviewKinProfileSuggestionFs(uid, sug.id, decision);
      await loadInbox();
      if (decision === 'accept') {
        await onAccepted();
        showTempNotice(
          `Added suggestion from ${sug.suggesterName} to your profile (your privacy setting was kept).`,
        );
      } else {
        showTempNotice(`Declined suggestion from ${sug.suggesterName}.`);
      }
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not update suggestion.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmBlock = async () => {
    if (!confirmBlockTarget) return;
    setBusyId(confirmBlockTarget.sugId);
    setErrorMsg(null);
    try {
      await blockRelativeFs(uid, {
        blockedUid: confirmBlockTarget.suggesterUid,
        blockedName: confirmBlockTarget.suggesterName,
        reason: 'Blocked from profile suggestions inbox',
      });
      setConfirmBlockTarget(null);
      await loadInbox();
      showTempNotice(
        `You are now silently hidden from ${confirmBlockTarget.suggesterName}. They were not notified.`,
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not hide from this relative.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleUnblock = async (record: BlockedRelativeRecord) => {
    setBusyId(`unblock:${record.id}`);
    setErrorMsg(null);
    try {
      await unblockRelativeFs(uid, record.id || record.blockedUid);
      await loadInbox();
      showTempNotice(`Removed hide & block for ${record.blockedName}.`);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not remove hide & block.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissHistoryItem = async (sug: KinProfileSuggestionRecord) => {
    setBusyId(`del:${sug.id}`);
    setErrorMsg(null);
    try {
      await withdrawKinProfileSuggestionFs(uid, sug.id);
      await loadInbox();
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not remove item.'));
    } finally {
      setBusyId(null);
    }
  };

  if (loading && suggestions.length === 0 && blockedRelatives.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="kin-suggestions-inbox-heading"
      className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
    >
      <div className="px-4 sm:px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <Inbox className="w-5 h-5 text-[#05224C] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2
              id="kin-suggestions-inbox-heading"
              className="text-base font-bold text-[#05224C] flex flex-wrap items-center gap-2"
            >
              <span>Suggestions from Family</span>
              {pendingSuggestions.length > 0 && (
                <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5 tabular-nums">
                  {pendingSuggestions.length} pending
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
              <Lock className="w-3 h-3 shrink-0" />
              <span>
                Visible only to you and the relative who suggested each item until you accept it.
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {reviewedSuggestions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowHistory((prev) => !prev)}
              className="min-h-10 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition whitespace-nowrap"
            >
              <span>History ({reviewedSuggestions.length})</span>
              {showHistory ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
          {blockedRelatives.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBlocked((prev) => !prev)}
              className="min-h-10 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition whitespace-nowrap"
            >
              <span>Blocked ({blockedRelatives.length})</span>
              {showBlocked ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>

      {noticeMsg && (
        <div
          role="status"
          className="mx-4 sm:mx-6 mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 flex items-center gap-2"
        >
          <Check className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mx-4 sm:mx-6 mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
        >
          {errorMsg}
        </div>
      )}

      {pendingSuggestions.length === 0 ? (
        <div className="px-4 sm:px-6 py-4 text-xs text-slate-500">
          No pending trait or fact suggestions from confirmed relatives right now.
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {pendingSuggestions.map((sug) => {
            const isBusy = busyId === sug.id;
            const isBlockingThis = confirmBlockTarget?.sugId === sug.id;
            return (
              <li key={sug.id} className="px-4 sm:px-6 py-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                      <span className="font-semibold text-slate-900">
                        Suggested by {sug.suggesterName}
                      </span>
                      <span>·</span>
                      <span className="capitalize">{sug.relationshipLabel}</span>
                      <span>·</span>
                      <span className="tabular-nums text-slate-400">
                        {new Date(sug.createdAt).toLocaleDateString()}
                      </span>
                    </div>

                    {sug.kind === 'trait' && sug.trait ? (
                      <div className="pt-0.5 flex flex-wrap items-center gap-2">
                        <Tag className="w-4 h-4 text-sky-700 shrink-0" />
                        <span className="text-sm font-semibold text-slate-900">{sug.trait.name}</span>
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 border border-slate-200 bg-slate-50 rounded px-1.5 py-0.5">
                          {TRAIT_CATEGORY_LABELS[sug.trait.category]}
                        </span>
                      </div>
                    ) : sug.factField === 'lifeHighlight' && sug.factHighlight ? (
                      <div className="pt-0.5 space-y-0.5">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-800">
                          <Sparkles className="w-3.5 h-3.5 shrink-0" />
                          <span>Life Highlight</span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900">
                          {sug.factHighlight.title}
                          {sug.factHighlight.period && (
                            <span className="ml-1.5 font-normal text-slate-500">
                              ({sug.factHighlight.period})
                            </span>
                          )}
                        </p>
                        {sug.factHighlight.detail && (
                          <p className="text-xs text-slate-700 leading-relaxed">
                            {sug.factHighlight.detail}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="pt-0.5 space-y-0.5">
                        <span className="block text-xs font-semibold text-sky-800">
                          {sug.factField ? KIN_SUGGESTION_FACT_LABELS[sug.factField] : 'Profile fact'}
                        </span>
                        <p className="text-sm text-slate-900 whitespace-pre-line leading-relaxed">
                          {sug.factValue}
                        </p>
                      </div>
                    )}

                    {sug.note && (
                      <p className="text-xs text-slate-600 italic pt-0.5">
                        Note from {sug.suggesterName}: &ldquo;{sug.note}&rdquo;
                      </p>
                    )}
                  </div>
                </div>

                {isBlockingThis ? (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                    <div className="flex items-start gap-2 text-red-900">
                      <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>
                        Hide from &amp; block <strong>{sug.suggesterName}</strong>? They cannot see, search for, invite, or suggest anything about you. <strong>No notification is sent to them.</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmBlockTarget(null)}
                        className="min-h-11 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleConfirmBlock()}
                        className="min-h-11 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60"
                      >
                        {isBusy ? 'Hiding…' : 'Hide silently'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDecision(sug, 'accept')}
                      className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold whitespace-nowrap transition disabled:opacity-60"
                    >
                      <Check className="w-4 h-4" />
                      <span>{isBusy ? 'Saving…' : 'Accept & add'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDecision(sug, 'reject')}
                      className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold whitespace-nowrap transition disabled:opacity-60"
                    >
                      <X className="w-4 h-4" />
                      <span>Reject</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setConfirmBlockTarget({
                          sugId: sug.id,
                          suggesterUid: sug.suggesterUid,
                          suggesterName: sug.suggesterName,
                        })
                      }
                      className="min-h-11 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-red-700 hover:bg-red-50 text-xs font-medium whitespace-nowrap transition sm:ml-auto"
                    >
                      <UserX className="w-4 h-4" />
                      <span>Hide &amp; block</span>
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {showHistory && reviewedSuggestions.length > 0 && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 sm:px-6 py-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Reviewed Suggestions
          </h3>
          <ul className="divide-y divide-slate-200/80 border border-slate-200 rounded-xl bg-white">
            {reviewedSuggestions.map((sug) => {
              const summary =
                sug.kind === 'trait' && sug.trait
                  ? `${sug.trait.name} (${TRAIT_CATEGORY_LABELS[sug.trait.category]})`
                  : sug.factField === 'lifeHighlight' && sug.factHighlight
                    ? `Life highlight: ${sug.factHighlight.title}`
                    : sug.factField
                      ? `${KIN_SUGGESTION_FACT_LABELS[sug.factField]}: ${sug.factValue}`
                      : sug.factValue;
              return (
                <li
                  key={sug.id}
                  className="px-3.5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-semibold text-slate-900 truncate">
                      {summary}
                    </p>
                    <p className="text-slate-500">
                      Suggested by {sug.suggesterName} ·{' '}
                      <span
                        className={
                          sug.status === 'accepted'
                            ? 'text-emerald-700 font-semibold'
                            : 'text-slate-600 font-medium'
                        }
                      >
                        {sug.status === 'accepted' ? 'Accepted' : 'Rejected'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${summary} from history`}
                    disabled={busyId === `del:${sug.id}`}
                    onClick={() => void handleDismissHistoryItem(sug)}
                    className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700 transition shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {showBlocked && blockedRelatives.length > 0 && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 sm:px-6 py-4 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Hidden &amp; Blocked Relatives
          </h3>
          <p className="text-xs text-slate-500">
            Hidden relatives cannot see, search for, invite, or suggest anything about you. They are never notified.
          </p>
          <ul className="divide-y divide-slate-200/80 border border-slate-200 rounded-xl bg-white">
            {blockedRelatives.map((rel) => {
              const unblocking = busyId === `unblock:${rel.id}`;
              return (
                <li
                  key={rel.id}
                  className="px-3.5 py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{rel.blockedName}</p>
                    <p className="text-slate-500 tabular-nums">
                      Hidden silently on {new Date(rel.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={unblocking}
                    onClick={() => void handleUnblock(rel)}
                    className="min-h-11 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{unblocking ? 'Removing…' : 'Remove hide'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
};
