import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, ChevronRight, X } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { OverflowMenu, type OverflowMenuItem } from './OverflowMenu.tsx';
import {
  cancelConnectionRequestFs,
  dismissPersonSuggestionFs,
  getOtherPersonProfileFs,
  ignoreConnectionRequestFs,
  moveSuggestedPersonToFamilyFs,
  removeConnectionFs,
  respondToConnectionRequestFs,
  setMyConnectionLabelFs,
} from '../lib/firestore-repo.ts';
import { formatConnectionLabel } from '../lib/connection-labels.ts';
import {
  PROFILE_SECTION_KEYS,
  PROFILE_SECTION_META,
  isSectionRecordNonEmpty,
} from '../lib/profile-sections.ts';
import type {
  OtherPersonProfileData,
  PlaceTarget,
  ProfileSectionKey,
  ProfileSectionRecord,
  RelationshipType,
} from '../types.ts';
import type { ConnectFlowTarget } from './HowDoYouKnowView.tsx';

export interface PersonProfileTarget {
  uid: string;
  displayName?: string;
  avatarUrl?: string;
  placeName?: string;
  suggestionReasons?: string[];
}

interface PersonProfileViewProps {
  target: PersonProfileTarget;
  onBack: () => void;
  onOpenPlace?: (place: PlaceTarget) => void;
  onOpenMessages?: (target?: import('../types.ts').OpenChatTarget) => void;
  onStartConnect?: (target: ConnectFlowTarget) => void;
  onStartChangeLabel?: (target: ConnectFlowTarget) => void;
  onMovedToFamily?: () => void;
  onConnectionsChanged?: () => void;
  refreshNonce?: number;
}

const RELATIVE_TYPE_OPTIONS: Array<{ id: RelationshipType; label: string }> = [
  { id: 'sibling', label: 'Sibling' },
  { id: 'parent', label: 'Parent' },
  { id: 'child', label: 'Child' },
  { id: 'spouse', label: 'Spouse' },
  { id: 'grandparent', label: 'Grandparent' },
  { id: 'grandchild', label: 'Grandchild' },
  { id: 'relative', label: 'Extended relative (cousin, aunt, uncle)' },
  { id: 'other', label: 'Other relative' },
];

export const PersonProfileView: React.FC<PersonProfileViewProps> = ({
  target,
  onBack,
  onOpenPlace,
  onOpenMessages,
  onStartConnect,
  onStartChangeLabel,
  onMovedToFamily,
  onConnectionsChanged,
  refreshNonce = 0,
}) => {
  const { currentUser } = useAuth();
  const [data, setData] = useState<OtherPersonProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [expandedSection, setExpandedSection] = useState<ProfileSectionKey | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmRelativeOpen, setConfirmRelativeOpen] = useState(false);
  const [relativeType, setRelativeType] = useState<RelationshipType>('cousin');

  const loadProfile = useCallback(async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    try {
      const result = await getOtherPersonProfileFs(currentUser.uid, target.uid, {
        displayName: target.displayName,
        avatarUrl: target.avatarUrl,
        placeName: target.placeName,
        suggestionReasons: target.suggestionReasons,
      });
      setData(result);
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't load this profile right now. Check your connection and try again.",
      });
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid, target]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile, refreshNonce]);

  const visibleSections = useMemo<ProfileSectionRecord[]>(() => {
    if (!data) return [];
    const list: ProfileSectionRecord[] = [];
    for (const key of PROFILE_SECTION_KEYS) {
      const sec = data.sections[key];
      if (sec && isSectionRecordNonEmpty(sec)) {
        list.push(sec);
      }
    }
    return list;
  }, [data]);

  const displayName = data?.header?.displayName || target.displayName || 'GeoSmart Member';
  const nameParts = displayName.trim().split(/\s+/);
  const firstName = nameParts[0] || displayName;
  const lastName = nameParts.slice(1).join(' ');
  const placeOriginName =
    data?.sections.places?.originPlace || data?.header?.placeOfOriginName || target.placeName || '';
  const placeOriginCountry =
    data?.sections.places?.originCountry || data?.header?.placeOfOriginCountry || '';
  const privateLabelText = formatConnectionLabel(data?.privateLabel);

  const handleOpenConnectFlow = () => {
    const reason =
      data?.suggestionReasons?.[0] ||
      data?.commonItems?.[0] ||
      (placeOriginName ? `From ${placeOriginName}` : 'GeoSmart member');
    onStartConnect?.({
      uid: target.uid,
      displayName,
      avatarUrl: data?.header?.avatarUrl || target.avatarUrl,
      reason,
      placeName: placeOriginName || undefined,
      initialLabel: data?.privateLabel ?? null,
    });
  };

  const handleOpenChangeLabelFlow = () => {
    const reason =
      data?.connectionRecord?.reason ||
      (placeOriginName ? `From ${placeOriginName}` : 'Connected on GeoSmart');
    onStartChangeLabel?.({
      uid: target.uid,
      displayName,
      avatarUrl: data?.header?.avatarUrl || target.avatarUrl,
      reason,
      placeName: placeOriginName || undefined,
      initialLabel: data?.privateLabel ?? null,
    });
  };

  const handleCancelRequest = async () => {
    if (!currentUser?.uid || !data?.pendingRequest || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      await cancelConnectionRequestFs(currentUser.uid, data.pendingRequest.id);
      await loadProfile();
      onConnectionsChanged?.();
      setFeedback({ kind: 'success', text: 'Connection request cancelled' });
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't cancel that request. Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRespondIncoming = async (decision: 'accept' | 'ignore') => {
    if (!currentUser?.uid || !data?.pendingRequest || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (decision === 'ignore') {
        await ignoreConnectionRequestFs(
          currentUser.uid,
          data.pendingRequest.id,
          data.pendingRequest.fromUid,
        );
      } else {
        await respondToConnectionRequestFs(currentUser.uid, data.pendingRequest.id, 'accept');
      }
      await loadProfile();
      onConnectionsChanged?.();
      setFeedback({
        kind: 'success',
        text: decision === 'accept' ? `Connected with ${displayName}` : 'Request ignored',
      });
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't update that request. Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleNotNow = async () => {
    if (!currentUser?.uid || busy) {
      onBack();
      return;
    }
    setBusy(true);
    try {
      await dismissPersonSuggestionFs(currentUser.uid, target.uid).catch(() => undefined);
      onBack();
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveConnection = async () => {
    if (!currentUser?.uid || !data?.connectionRecord || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      await removeConnectionFs(currentUser.uid, data.connectionRecord.id);
      await setMyConnectionLabelFs(currentUser.uid, target.uid, null).catch(() => undefined);
      setConfirmRemove(false);
      await loadProfile();
      onConnectionsChanged?.();
      setFeedback({ kind: 'success', text: 'Connection removed' });
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't remove that connection. Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRelative = async () => {
    if (!currentUser?.uid || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      await moveSuggestedPersonToFamilyFs(currentUser.uid, {
        targetUid: target.uid,
        displayName,
        relationshipType: relativeType,
        placeName: placeOriginName || undefined,
        placeCountry: placeOriginCountry || undefined,
      });
      setConfirmRelativeOpen(false);
      onConnectionsChanged?.();
      setFeedback({ kind: 'success', text: `${displayName} moved to Family` });
      onMovedToFamily?.();
    } catch {
      setFeedback({
        kind: 'error',
        text: "We couldn't add this person to Family right now. Check your connection and try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  const overflowItems: OverflowMenuItem[] = useMemo(() => {
    if (data?.relationStatus === 'connected') {
      return [
        {
          id: 'change-label',
          label: 'Change label',
          onClick: handleOpenChangeLabelFlow,
        },
        {
          id: 'confirm-relative',
          label: 'Move to Family (relative)',
          onClick: () => {
            setConfirmRemove(false);
            setConfirmRelativeOpen(true);
          },
        },
        {
          id: 'remove-connection',
          label: 'Remove connection',
          danger: true,
          onClick: () => {
            setConfirmRelativeOpen(false);
            setConfirmRemove(true);
          },
        },
      ];
    }
    if (data?.relationStatus !== 'family') {
      return [
        {
          id: 'confirm-relative',
          label: 'This person is a relative',
          onClick: () => {
            setConfirmRemove(false);
            setConfirmRelativeOpen(true);
          },
        },
      ];
    }
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.relationStatus, data?.privateLabel, displayName, placeOriginName]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-4 space-y-3">
        <div className="h-36 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
        <div className="h-24 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
        <div className="h-44 w-full animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
      </div>
    );
  }

  if (!data || !data.header) {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-6">
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
          <h1 className="text-[18px] font-bold text-gs-text">Profile unavailable</h1>
          <p className="text-[14px] text-gs-muted">
            This person has not shared their profile with you.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface"
          >
            Go back
          </button>
        </section>
      </div>
    );
  }

  const isConnectedOrFamily =
    data.relationStatus === 'connected' || data.relationStatus === 'family';

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13px] font-medium ${
            feedback.kind === 'success'
              ? 'bg-gs-success-bg text-gs-success-fg'
              : 'bg-gs-error-bg text-gs-error-fg'
          }`}
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1">{feedback.text}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setFeedback(null)}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 1. HEADER CARD */}
      <section className="relative rounded-2xl border border-gs-border bg-gs-surface p-3.5">
        {overflowItems.length > 0 && (
          <div className="absolute right-1.5 top-1.5">
            <OverflowMenu
              label="More options"
              items={overflowItems}
              buttonClassName="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
            />
          </div>
        )}

        <div className="flex items-center gap-3.5">
          <UserAvatar
            firstName={firstName}
            lastName={lastName}
            avatarUrl={data.header.avatarUrl || null}
            avatarStyle={data.header.avatarStyle}
            size="lg"
            className="!h-[72px] !w-[72px] shrink-0"
            fallbackClassName="bg-gs-green text-gs-surface font-bold text-[24px]"
          />
          <div className={`min-w-0 flex-1 ${overflowItems.length > 0 ? 'pr-8' : ''}`}>
            <h1 className="text-[20px] font-bold leading-snug text-gs-text break-words">
              {displayName}
            </h1>
            {data.header.tagline && (
              <p className="mt-0.5 text-[14px] text-gs-muted break-words">
                {data.header.tagline}
              </p>
            )}

            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {data.relationStatus === 'connected' && (
                <span className="inline-flex items-center gap-1 rounded-xl bg-gs-success-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-success-fg">
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Connected</span>
                </span>
              )}
              {data.relationStatus === 'family' && (
                <span className="inline-flex items-center rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
                  Family
                </span>
              )}
              {data.relationStatus !== 'family' && data.sharedFamilyBranchContext && (
                <span className="inline-flex items-center rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
                  Shared family branch
                </span>
              )}
              {placeOriginName &&
                (onOpenPlace ? (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPlace({
                        name: placeOriginName,
                        country: placeOriginCountry || undefined,
                      })
                    }
                    className="inline-flex items-center rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green hover:underline"
                  >
                    {placeOriginName}
                  </button>
                ) : (
                  <span className="inline-flex items-center rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green">
                    {placeOriginName}
                  </span>
                ))}
            </div>
          </div>
        </div>

        {/* Private label line (visible ONLY to the current user) */}
        {data.relationStatus === 'connected' && (
          <p className="mt-2.5 text-[13px] text-gs-muted">
            {privateLabelText ? (
              <>
                Your label: <strong className="font-bold text-gs-text">{privateLabelText}</strong>.
                Only you can see this.
              </>
            ) : (
              <>
                No label set.{' '}
                <button
                  type="button"
                  onClick={handleOpenChangeLabelFlow}
                  className="font-semibold text-gs-green underline underline-offset-2"
                >
                  Add a private label
                </button>
              </>
            )}
          </p>
        )}

        {data.relationStatus === 'requested_outgoing' && privateLabelText && (
          <p className="mt-2.5 text-[13px] text-gs-muted">
            Your label: <strong className="font-bold text-gs-text">{privateLabelText}</strong>.
            Only you can see this.
          </p>
        )}

        {data.relationStatus === 'requested_incoming' && data.pendingRequest?.message && (
          <p className="mt-2.5 rounded-xl bg-gs-bg px-3 py-2 text-[13px] leading-relaxed text-gs-text break-words">
            “{data.pendingRequest.message}”
          </p>
        )}

        {data.relationStatus !== 'family' && data.sharedFamilyBranchContext && (
          <div className="mt-2.5 rounded-xl border border-gs-border bg-gs-green-tint/70 px-3 py-2.5 space-y-2">
            <p className="text-[13px] leading-relaxed text-gs-text">
              In <strong>{data.sharedFamilyBranchContext.ownerName}</strong>&apos;s shared family
              branch ({data.sharedFamilyBranchContext.branchLabel}).
              {data.relationStatus === 'connected'
                ? ` Since ${firstName} is part of your shared family, you can move them from Connections to Family.`
                : ` Add ${firstName} to your own Family tree and invite them to confirm the family link.`}
            </p>
            {data.relationStatus === 'connected' && !confirmRelativeOpen && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmRemove(false);
                  setConfirmRelativeOpen(true);
                }}
                className="min-h-11 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
              >
                Move to Family
              </button>
            )}
          </div>
        )}

        {/* Main action */}
        <div className="mt-3 space-y-1">
          {isConnectedOrFamily ? (
            <button
              type="button"
              onClick={() =>
                onOpenMessages?.({
                  kind: 'direct',
                  uid: target.uid,
                  displayName,
                  avatarUrl: data.header?.avatarUrl || target.avatarUrl || undefined,
                  subtitle:
                    privateLabelText ||
                    (data.relationStatus === 'family' ? 'Family' : undefined),
                })
              }
              className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface transition hover:opacity-95"
            >
              Message
            </button>
          ) : data.relationStatus === 'requested_outgoing' ? (
            <div className="space-y-1">
              <button
                type="button"
                disabled
                className="min-h-11 w-full rounded-[22px] bg-gs-field px-5 text-[15px] font-bold text-gs-muted"
              >
                Requested
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancelRequest()}
                className="flex min-h-11 w-full items-center justify-center text-[14px] font-semibold text-gs-muted hover:text-gs-text"
              >
                Cancel request
              </button>
            </div>
          ) : data.relationStatus === 'requested_incoming' ? (
            <div className="space-y-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRespondIncoming('accept')}
                className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface disabled:opacity-60"
              >
                {busy ? 'Saving…' : 'Accept'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRespondIncoming('ignore')}
                className="flex min-h-11 w-full items-center justify-center text-[14px] font-semibold text-gs-muted hover:text-gs-text"
              >
                Ignore
              </button>
              <p className="text-center text-[12px] text-gs-muted">
                People you ignore are not told.
              </p>
            </div>
          ) : data.sharedFamilyBranchContext ? (
            <div className="space-y-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirmRemove(false);
                  setConfirmRelativeOpen(true);
                }}
                className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
              >
                Add to my Family
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleNotNow()}
                className="flex min-h-11 w-full items-center justify-center text-[14px] font-semibold text-gs-muted hover:text-gs-text"
              >
                Not now
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              <button
                type="button"
                disabled={busy}
                onClick={handleOpenConnectFlow}
                className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-gs-surface transition hover:opacity-95 disabled:opacity-60"
              >
                Connect
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleNotNow()}
                className="flex min-h-11 w-full items-center justify-center text-[14px] font-semibold text-gs-muted hover:text-gs-text"
              >
                Not now
              </button>
            </div>
          )}
        </div>

        {/* Inline remove-connection confirmation */}
        {confirmRemove && (
          <div className="mt-3 rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5">
            <p className="text-[13px] text-gs-text">
              Remove {displayName} from your connections? They will no longer see sections shared
              only with connections.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-semibold text-gs-text"
              >
                Keep
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRemoveConnection()}
                className="min-h-11 rounded-[22px] bg-gs-error-bg px-4 text-[13px] font-bold text-gs-error-fg disabled:opacity-60"
              >
                {busy ? 'Removing…' : 'Remove connection'}
              </button>
            </div>
          </div>
        )}

        {/* Inline "Confirm as relative" flow -> moves person to Family instead of Connections */}
        {confirmRelativeOpen && (
          <div className="mt-3 rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-3">
            <div className="space-y-1">
              <p className="text-[14px] font-bold text-gs-text">
                Move {firstName} to your Family?
              </p>
              <p className="text-[13px] leading-relaxed text-gs-muted">
                {data.relationStatus === 'connected'
                  ? `Relatives belong in Family, not Connections. Moving ${firstName} will remove them from Connections, add them to your Family tree, and open Family Invitations so you can invite them to confirm.`
                  : `Relatives belong in Family, not Connections. Choose how ${firstName} is related to you — then send a family invitation so they can confirm the link.`}
              </p>
            </div>
            <label className="block space-y-1">
              <span className="text-[13px] font-semibold text-gs-text">Relationship</span>
              <select
                value={relativeType}
                onChange={(e) => setRelativeType(e.target.value as RelationshipType)}
                className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text focus:border-gs-green focus:outline-none"
              >
                {RELATIVE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRelativeOpen(false)}
                className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-semibold text-gs-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmRelative()}
                className="min-h-11 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-gs-surface disabled:opacity-60"
              >
                {busy ? 'Moving…' : 'Move to Family'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 2. CONTEXT CARD: "In common with you" OR "Why we suggested <Name>" */}
      {isConnectedOrFamily && data.commonItems.length > 0 && (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
          <h2 className="text-[15px] font-bold text-gs-text">In common with you</h2>
          <div className="flex flex-wrap gap-2">
            {data.commonItems.map((item) => (
              <span
                key={item}
                className="inline-flex items-center rounded-2xl border border-gs-green/25 bg-gs-green-tint px-3 py-1.5 text-[13px] font-semibold text-gs-green"
              >
                {item}
              </span>
            ))}
          </div>
        </section>
      )}

      {!isConnectedOrFamily && data.suggestionReasons.length > 0 && (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
          <h2 className="text-[15px] font-bold text-gs-text">Why we suggested {firstName}</h2>
          <div className="flex flex-wrap gap-2">
            {data.suggestionReasons.map((reason) => (
              <span
                key={reason}
                className="inline-flex items-center rounded-2xl border border-gs-green/25 bg-gs-green-tint px-3 py-1.5 text-[13px] font-semibold text-gs-green"
              >
                {reason}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* 3. ALLOWED SECTIONS ONLY (disallowed sections are never shown) */}
      {visibleSections.length > 0 && (
        <section
          aria-label={`${firstName}'s shared sections`}
          className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border"
        >
          {visibleSections.map((sec) => {
            const meta = PROFILE_SECTION_META[sec.sectionKey];
            const isOpen = expandedSection === sec.sectionKey;
            return (
              <div key={sec.sectionKey}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setExpandedSection((prev) => (prev === sec.sectionKey ? null : sec.sectionKey))
                  }
                  className="flex min-h-[52px] w-full items-center gap-2 py-2 text-left"
                >
                  <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                    {meta.otherPersonTitle}
                  </span>
                  <ChevronRight
                    className={`h-[18px] w-[18px] shrink-0 text-gs-muted transition-transform ${
                      isOpen ? 'rotate-90' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {isOpen && (
                  <div className="pb-3.5 pt-0.5 space-y-2 text-[14px] leading-relaxed text-gs-text">
                    {sec.sectionKey === 'about' && (
                      <>
                        {sec.bio && <p className="whitespace-pre-line break-words">{sec.bio}</p>}
                        {sec.languages.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {sec.languages.map((lang) => (
                              <span
                                key={lang}
                                className="inline-flex items-center rounded-2xl bg-gs-field px-2.5 py-1 text-[12px] font-semibold text-gs-text"
                              >
                                {lang}
                              </span>
                            ))}
                          </div>
                        )}
                      </>
                    )}

                    {sec.sectionKey === 'places' && (
                      <div className="space-y-1.5">
                        {sec.originPlace && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[13px] text-gs-muted">Place of origin:</span>
                            {onOpenPlace ? (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenPlace({
                                    name: sec.originPlace,
                                    country: sec.originCountry || undefined,
                                  })
                                }
                                className="inline-flex items-center rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green hover:underline"
                              >
                                {[sec.originPlace, sec.originCountry].filter(Boolean).join(', ')}
                              </button>
                            ) : (
                              <span className="font-semibold text-gs-text">
                                {[sec.originPlace, sec.originCountry].filter(Boolean).join(', ')}
                              </span>
                            )}
                          </div>
                        )}
                        {sec.currentCity && (
                          <p>
                            <span className="text-[13px] text-gs-muted">Lives in: </span>
                            {sec.currentCity}
                          </p>
                        )}
                      </div>
                    )}

                    {(sec.sectionKey === 'family' || sec.sectionKey === 'connections') && (
                      <ul className="space-y-1">
                        {sec.items.map((item) => (
                          <li key={item} className="text-[14px] font-medium text-gs-text">
                            {item}
                          </li>
                        ))}
                      </ul>
                    )}

                    {(sec.sectionKey === 'communities' || sec.sectionKey === 'traits') && (
                      <div className="flex flex-wrap gap-2">
                        {sec.items.map((item) => (
                          <span
                            key={item}
                            className="inline-flex items-center rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green"
                          >
                            {item}
                          </span>
                        ))}
                      </div>
                    )}

                    {sec.sectionKey === 'highlights' && (
                      <div className="space-y-1.5">
                        {sec.work && (
                          <p className="break-words">
                            <span className="text-[13px] text-gs-muted">Work: </span>
                            {sec.work}
                          </p>
                        )}
                        {sec.school && (
                          <p className="break-words">
                            <span className="text-[13px] text-gs-muted">School: </span>
                            {sec.school}
                          </p>
                        )}
                        {sec.items.length > 0 && (
                          <ul className="space-y-1 pt-0.5">
                            {sec.items.map((item) => (
                              <li key={item} className="text-[14px] text-gs-text break-words">
                                {item}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Honest visibility note */}
      <p className="px-1 text-[13px] leading-snug text-gs-muted">
        {data.relationStatus === 'family'
          ? `You see only the sections ${firstName} chose to show to family.`
          : data.relationStatus === 'connected'
            ? `You see only the sections ${firstName} chose to show to connections.`
            : `You see only what ${firstName} shows to everyone. Connect to see more.`}
      </p>
    </div>
  );
};
