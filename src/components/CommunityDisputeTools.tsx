import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  MessageSquarePlus,
  Scale,
  ScrollText,
  ShieldAlert,
  SplitSquareHorizontal,
  X,
} from 'lucide-react';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  addDisputeAlternativeAccountFs,
  approveAndExecuteStewardActionFs,
  flagCommunityRecordDisputeFs,
  markDisputeUnderReviewFs,
  proposeStewardActionFs,
  rejectStewardActionFs,
} from '../lib/firestore-repo.ts';
import type {
  CommunityDirectoryEntry,
  CommunityDispute,
  CommunityDisputeOutcome,
  CommunityDisputeStatus,
  CommunityDisputeTargetType,
  CommunityHeritageLink,
  CommunityMembership,
  CommunityNotice,
  CommunityStewardAction,
  CommunityVerification,
} from '../types.ts';

export interface DisputePrefillTarget {
  targetRecordType: CommunityDisputeTargetType;
  targetRecordId: string;
  subjectLabel: string;
}

interface CommunityDisputeToolsProps {
  uid: string;
  communityId: string;
  communityName: string;
  communityRulesText: string;
  isGovSteward: boolean;
  govStewardCount: number;
  disputes: CommunityDispute[];
  pendingDualActions: CommunityStewardAction[];
  allActions: CommunityStewardAction[];
  memberships: CommunityMembership[];
  verifications: CommunityVerification[];
  directoryEntries: CommunityDirectoryEntry[];
  heritageLinks: CommunityHeritageLink[];
  notices: CommunityNotice[];
  memberNameByUid: Map<string, string>;
  prefillTarget: DisputePrefillTarget | null;
  focusDisputeId?: string | null;
  onClearPrefill: () => void;
  onOpenRules: () => void;
  onRefresh: (successMsg?: string) => Promise<void>;
}

const TARGET_TYPE_OPTIONS: Array<{
  id: CommunityDisputeTargetType;
  label: string;
  hint: string;
}> = [
  { id: 'lineage', label: 'Lineage claim', hint: 'Parentage, ancestor order, or family branch link' },
  { id: 'clan', label: 'Clan or kindred claim', hint: 'Compound, clan, or kindred affiliation' },
  { id: 'land', label: 'Land or boundary claim', hint: 'Community ward, compound, or shared land claim' },
  { id: 'membership', label: 'Membership record', hint: 'Resident or extended member record' },
  { id: 'directory_entry', label: 'Directory entry', hint: 'Person, organisation, or enterprise listing' },
  { id: 'verification', label: 'Community record', hint: 'Submitted community record or evidence note' },
  { id: 'notice', label: 'Community update', hint: 'Accuracy or dispute about a community update' },
  { id: 'other', label: 'Other community record', hint: 'Any other shared community detail' },
];

const TARGET_TYPE_LABELS: Record<CommunityDisputeTargetType, string> = {
  lineage: 'Lineage claim',
  clan: 'Clan claim',
  land: 'Land claim',
  membership: 'Membership record',
  directory_entry: 'Directory entry',
  verification: 'Community record',
  notice: 'Community update',
  other: 'Community record',
};

const OUTCOME_OPTIONS: Array<{
  id: Exclude<CommunityDisputeOutcome, 'pending'>;
  label: string;
  description: string;
}> = [
  {
    id: 'dual_accounts_published',
    label: 'Show both accounts side by side (Contested)',
    description:
      'Marks the claim as Contested and keeps differing accounts visible side by side without overwriting either.',
  },
  {
    id: 'remains_contested',
    label: 'Keep contested while more information is gathered',
    description:
      'Preserves all accounts side by side as Contested so nothing is silently overwritten.',
  },
  {
    id: 'record_amended',
    label: 'Record amended under community rules',
    description:
      'Records that community leaders verified a correction under the rules while keeping the full history intact.',
  },
  {
    id: 'dismissed',
    label: 'Dismiss under community rules',
    description:
      'Closes the flag after review while keeping the reason and full record of decisions visible.',
  },
];

function formatDisputeStatusLabel(status: CommunityDisputeStatus): string {
  if (status === 'contested') return 'Contested';
  if (status === 'under_review') return 'Under review';
  if (status === 'resolved') return 'Resolved';
  if (status === 'dismissed') return 'Dismissed';
  return 'Open';
}

function formatDisputeStatusClass(status: CommunityDisputeStatus): string {
  if (status === 'contested') return 'text-gs-warning-fg';
  if (status === 'under_review') return 'text-gs-green';
  if (status === 'resolved') return 'text-gs-success-fg';
  if (status === 'dismissed') return 'text-gs-muted';
  return 'text-gs-text';
}

function formatOutcomeLabel(outcome: CommunityDisputeOutcome): string {
  if (outcome === 'dual_accounts_published') return 'Both accounts shown side by side (Contested)';
  if (outcome === 'remains_contested') return 'Remains contested (alternative accounts kept)';
  if (outcome === 'record_amended') return 'Record amended under community rules';
  if (outcome === 'dismissed') return 'Dismissed under community rules';
  return 'Waiting for decision';
}

function formatAuditActionLabel(action: string): string {
  if (action === 'flagged') return 'Record flagged';
  if (action === 'alternative_account_added') return 'Alternative account added';
  if (action === 'steward_review_started') return 'Leader review started';
  if (action === 'steward_decision_recorded') return 'Two-leader decision recorded';
  return action.replace(/_/g, ' ');
}

function formatDateTime(iso: string): string {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

interface ResolvedTargetSummary {
  title: string;
  detail: string;
  ownerUids: string[];
}

export const CommunityDisputeTools: React.FC<CommunityDisputeToolsProps> = ({
  uid,
  communityId,
  communityName,
  communityRulesText,
  isGovSteward,
  govStewardCount,
  disputes,
  pendingDualActions,
  allActions,
  memberships,
  verifications,
  directoryEntries,
  heritageLinks,
  notices,
  memberNameByUid,
  prefillTarget,
  focusDisputeId,
  onClearPrefill,
  onOpenRules,
  onRefresh,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'involved' | 'open_contested' | 'under_review' | 'decided'>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Flag form state
  const [showFlagForm, setShowFlagForm] = useState(false);
  const [targetType, setTargetType] = useState<CommunityDisputeTargetType>('lineage');
  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [subjectLabel, setSubjectLabel] = useState('');
  const [flagReason, setFlagReason] = useState('');
  const [initialAltAccount, setInitialAltAccount] = useState('');

  // Side-by-side alternative account composer per dispute
  const [altComposerDisputeId, setAltComposerDisputeId] = useState<string | null>(null);
  const [altAccountText, setAltAccountText] = useState('');

  // Audit trail expansion
  const [expandedAuditIds, setExpandedAuditIds] = useState<Record<string, boolean>>({});

  // Steward start review modal
  const [reviewTarget, setReviewTarget] = useState<CommunityDispute | null>(null);
  const [reviewRuleClause, setReviewRuleClause] = useState('Published community rules');

  // Steward dual-approval decision modal
  const [decideTarget, setDecideTarget] = useState<CommunityDispute | null>(null);
  const [decideOutcome, setDecideOutcome] = useState<Exclude<CommunityDisputeOutcome, 'pending'>>('dual_accounts_published');
  const [decideClause, setDecideClause] = useState('Published community rules');
  const [decideNote, setDecideNote] = useState('');

  useEffect(() => {
    if (prefillTarget) {
      setShowFlagForm(true);
      setTargetType(prefillTarget.targetRecordType);
      setSelectedTargetId(prefillTarget.targetRecordId);
      setSubjectLabel(prefillTarget.subjectLabel);
      setFlagReason('');
      setInitialAltAccount('');
      setErrorMsg(null);
    }
  }, [prefillTarget]);

  useEffect(() => {
    if (focusDisputeId) {
      setExpandedAuditIds((prev) => ({ ...prev, [focusDisputeId]: true }));
    }
  }, [focusDisputeId]);

  const actionsById = useMemo(() => {
    const map = new Map<string, CommunityStewardAction>();
    for (const a of allActions) {
      map.set(a.id, a);
    }
    return map;
  }, [allActions]);

  const recordLookup = useMemo(() => {
    const map = new Map<string, ResolvedTargetSummary>();
    for (const m of memberships) {
      map.set(`membership:${m.personUid}`, {
        title: m.personDisplayName,
        detail: `${m.memberType === 'extended' ? 'Extended member' : 'Resident'} · ${m.verificationTier}`,
        ownerUids: [m.personUid],
      });
    }
    for (const d of directoryEntries) {
      const displayName =
        d.listingFields.showDisplayName && d.displayName
          ? d.displayName
          : d.entryKind !== 'person'
            ? d.displayName || 'Listed organisation'
            : 'Listed community member';
      const detailParts: string[] = [];
      if (d.listingFields.showRoleOrCraft && d.roleOrCraft) detailParts.push(d.roleOrCraft);
      if (d.listingFields.showSkills && d.skills) detailParts.push(d.skills);
      if (d.listingFields.showHeritageOrigin && d.heritageOrigin) detailParts.push(d.heritageOrigin);
      map.set(`directory_entry:${d.id}`, {
        title: displayName,
        detail: detailParts.join(' · ') || `Directory listing (${d.verificationTier})`,
        ownerUids: [d.ownerUid].filter(Boolean),
      });
    }
    for (const v of verifications) {
      map.set(`verification:${v.id}`, {
        title: `${v.recordType.replace(/_/g, ' ')} (${v.tier})`,
        detail: v.evidenceNote || 'Community record',
        ownerUids: [v.createdByUid, v.subjectUid].filter(Boolean),
      });
      if (v.recordType === 'lineage') {
        map.set(`lineage:${v.id}`, {
          title: `Lineage note (${v.tier})`,
          detail: v.evidenceNote || 'Community lineage record',
          ownerUids: [v.createdByUid, v.subjectUid].filter(Boolean),
        });
      }
    }
    for (const h of heritageLinks) {
      const originLabel = h.originWardOrArea
        ? `${h.originWardOrArea}, ${h.originPlaceName}`
        : h.originPlaceName;
      const summary = {
        title: `${originLabel} (${h.originCountry})`,
        detail: `${h.linkKind.replace(/_/g, ' ')} · ${h.storyNote || `${h.originLevel} level`}`,
        ownerUids: [h.createdByUid].filter(Boolean),
      };
      map.set(`lineage:${h.id}`, summary);
      map.set(`clan:${h.id}`, summary);
      map.set(`land:${h.id}`, summary);
      map.set(`verification:${h.id}`, summary);
    }
    for (const n of notices) {
      map.set(`notice:${n.id}`, {
        title: n.title,
        detail: `Posted by ${n.authorName} (${n.authorMemberType})`,
        ownerUids: [n.authorUid].filter(Boolean),
      });
    }
    return map;
  }, [memberships, directoryEntries, verifications, heritageLinks, notices]);

  const recordCandidatesForType = useMemo(() => {
    if (targetType === 'membership') {
      return memberships.map((m) => ({
        id: m.personUid,
        label: `${m.personDisplayName} (${m.memberType === 'extended' ? 'Extended' : 'Resident'})`,
      }));
    }
    if (targetType === 'directory_entry') {
      return directoryEntries
        .filter((d) => d.listed)
        .map((d) => ({
          id: d.id,
          label: `${
            d.listingFields.showDisplayName && d.displayName
              ? d.displayName
              : d.entryKind === 'person'
                ? 'Listed member'
                : d.displayName || 'Organisation'
          }${d.listingFields.showRoleOrCraft && d.roleOrCraft ? ` — ${d.roleOrCraft}` : ''}`,
        }));
    }
    if (targetType === 'notice') {
      return notices
        .filter((n) => n.status === 'published' && n.moderationState !== 'removed')
        .map((n) => ({
          id: n.id,
          label: `${n.title} (by ${n.authorName})`,
        }));
    }
    if (targetType === 'verification') {
      return verifications.map((v) => ({
        id: v.id,
        label: `${v.recordType.replace(/_/g, ' ')}: ${v.evidenceNote.slice(0, 60)}`,
      }));
    }
    if (targetType === 'lineage' || targetType === 'clan' || targetType === 'land') {
      const items: Array<{ id: string; label: string }> = [];
      for (const h of heritageLinks) {
        items.push({
          id: h.id,
          label: `Heritage link: ${h.originWardOrArea ? `${h.originWardOrArea}, ` : ''}${h.originPlaceName}`,
        });
      }
      for (const v of verifications) {
        if (v.recordType === 'lineage' || v.recordType === 'place_heritage') {
          items.push({
            id: v.id,
            label: `Record note: ${v.evidenceNote.slice(0, 60)}`,
          });
        }
      }
      return items;
    }
    return [];
  }, [targetType, memberships, directoryEntries, notices, verifications, heritageLinks]);

  const isInvolvedInDispute = (d: CommunityDispute): boolean => {
    if (d.raisedByUid === uid) return true;
    if (d.alternativeAccounts.some((a) => a.authorUid === uid)) return true;
    if (d.stewardApproverUids.includes(uid)) return true;
    const targetInfo =
      recordLookup.get(`${d.targetRecordType}:${d.targetRecordId}`) ||
      recordLookup.get(`verification:${d.targetRecordId}`);
    if (targetInfo && targetInfo.ownerUids.includes(uid)) return true;
    return false;
  };

  const counts = useMemo(() => {
    let involved = 0;
    let openContested = 0;
    let underReview = 0;
    let decided = 0;
    for (const d of disputes) {
      if (isInvolvedInDispute(d)) involved += 1;
      if (d.status === 'open' || d.status === 'contested') openContested += 1;
      if (d.status === 'under_review') underReview += 1;
      if (d.status === 'resolved' || d.status === 'dismissed' || d.outcome !== 'pending') {
        decided += 1;
      }
    }
    return {
      all: disputes.length,
      involved,
      openContested,
      underReview,
      decided,
    };
  }, [disputes, recordLookup, uid]);

  const filteredDisputes = useMemo(() => {
    return disputes.filter((d) => {
      if (filterMode === 'involved') return isInvolvedInDispute(d);
      if (filterMode === 'open_contested') return d.status === 'open' || d.status === 'contested';
      if (filterMode === 'under_review') return d.status === 'under_review';
      if (filterMode === 'decided') {
        return d.status === 'resolved' || d.status === 'dismissed' || d.outcome !== 'pending';
      }
      return true;
    });
  }, [disputes, filterMode, recordLookup, uid]);

  const handleSubmitFlag = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('flag_submit');
    setErrorMsg(null);
    try {
      const selectedCandidate = recordCandidatesForType.find((c) => c.id === selectedTargetId);
      const effectiveLabel = subjectLabel.trim() || selectedCandidate?.label || '';
      await flagCommunityRecordDisputeFs(uid, communityId, {
        targetRecordType: targetType,
        targetRecordId: selectedTargetId || undefined,
        subjectLabel: effectiveLabel,
        reason: flagReason,
        initialAlternativeAccount: initialAltAccount,
      });
      setShowFlagForm(false);
      setSelectedTargetId('');
      setSubjectLabel('');
      setFlagReason('');
      setInitialAltAccount('');
      onClearPrefill();
      await onRefresh(
        initialAltAccount.trim()
          ? 'Record flagged with your alternative account saved side by side (marked Contested).'
          : 'Record flagged for community leaders to review under the published rules.',
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not submit this flag right now.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddAltAccount = async (e: React.FormEvent, disputeId: string) => {
    e.preventDefault();
    setBusyKey(`alt_${disputeId}`);
    setErrorMsg(null);
    try {
      await addDisputeAlternativeAccountFs(uid, communityId, disputeId, altAccountText);
      setAltComposerDisputeId(null);
      setAltAccountText('');
      await onRefresh(
        'Alternative account saved side by side. The record is marked Contested and previous accounts were kept intact.',
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not add alternative account.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleStartReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setBusyKey(`review_${reviewTarget.id}`);
    setErrorMsg(null);
    try {
      await markDisputeUnderReviewFs(uid, communityId, reviewTarget.id, reviewRuleClause);
      setReviewTarget(null);
      setReviewRuleClause('Published community rules');
      await onRefresh('Marked under review with the rule reference logged.');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not start review.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleProposeDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decideTarget) return;
    const cleanDecision = decideNote.trim();
    const cleanClause = decideClause.trim() || 'Published community rules';
    if (cleanDecision.length < 3) {
      setErrorMsg('Enter the decision note (at least 3 characters).');
      return;
    }
    const targetInfo =
      recordLookup.get(`${decideTarget.targetRecordType}:${decideTarget.targetRecordId}`) ||
      recordLookup.get(`verification:${decideTarget.targetRecordId}`);
    const nextStatus =
      decideOutcome === 'remains_contested' || decideOutcome === 'dual_accounts_published'
        ? 'contested'
        : decideOutcome === 'record_amended'
          ? 'resolved'
          : 'dismissed';

    setBusyKey(`propose_decide_${decideTarget.id}`);
    setErrorMsg(null);
    try {
      await proposeStewardActionFs(uid, communityId, {
        actionType: 'resolve_dispute',
        targetCollection: 'disputes',
        targetId: decideTarget.id,
        summary: `Dispute decision (${TARGET_TYPE_LABELS[decideTarget.targetRecordType]}): ${cleanDecision}`,
        rulesClause: cleanClause,
        proposedData: {
          targetName: targetInfo?.title || TARGET_TYPE_LABELS[decideTarget.targetRecordType],
          disputeOutcome: decideOutcome,
          disputeStatus: nextStatus,
          stewardDecision: cleanDecision,
        },
      });
      setDecideTarget(null);
      setDecideNote('');
      await onRefresh(
        'Decision proposed. A second community leader must agree before it takes effect.',
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not propose decision.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleAgreeDecision = async (act: CommunityStewardAction) => {
    setBusyKey(`agree_${act.id}`);
    setErrorMsg(null);
    try {
      await approveAndExecuteStewardActionFs(uid, communityId, act.id);
      await onRefresh('Two-leader decision recorded and logged.');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not apply decision.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectDecision = async (act: CommunityStewardAction) => {
    setBusyKey(`reject_${act.id}`);
    setErrorMsg(null);
    try {
      await rejectStewardActionFs(uid, communityId, act.id);
      await onRefresh('Declined proposed decision.');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not decline proposal.'));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & How Corrections Work */}
      <section className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h2 className="text-[16px] sm:text-[18px] font-bold text-gs-text flex items-center gap-2">
              <Scale className="w-5 h-5 text-gs-green shrink-0" />
              <span>Corrections &amp; disputes</span>
            </h2>
            <p className="text-[13px] text-gs-muted leading-relaxed">
              Any confirmed member can flag a record that needs correction. Where accounts differ, alternative accounts stay recorded side by side and marked{' '}
              <span className="font-semibold text-gs-warning-fg">Contested</span> — never silently overwritten.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenRules}
              className="min-h-11 px-3.5 py-2 rounded-xl border border-gs-border bg-gs-surface hover:bg-gs-bg text-[12px] font-semibold text-gs-text inline-flex items-center gap-1.5"
            >
              <BookOpen className="w-4 h-4 text-gs-green" />
              <span>Community rules</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (showFlagForm) {
                  setShowFlagForm(false);
                  onClearPrefill();
                } else {
                  setShowFlagForm(true);
                  setErrorMsg(null);
                }
              }}
              className="min-h-11 px-4 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Flag className="w-4 h-4" />
              <span>{showFlagForm ? 'Close form' : 'Flag a record'}</span>
            </button>
          </div>
        </div>

        {/* Plain-language guarantees */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[12px]">
          <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-1">
            <p className="font-semibold text-gs-text">1. Side-by-side accounts</p>
            <p className="text-gs-muted">
              Differing lineage, clan, or land accounts stay visible together rather than replacing one another.
            </p>
          </div>
          <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-1">
            <p className="font-semibold text-gs-text">2. Reviewed under rules</p>
            <p className="text-gs-muted">
              Community leaders review flags under {communityName}&rsquo;s rules; two leaders must agree on final decisions.
            </p>
          </div>
          <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-1">
            <p className="font-semibold text-gs-text">3. Permanent decision log</p>
            <p className="text-gs-muted">
              Every step is logged so everyone involved can see the reasoning and outcome.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-gs-error-bg border border-gs-error-fg/20 text-gs-error-fg text-[13px] flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Flag / Raise Correction Form */}
        {showFlagForm && (
          <form
            onSubmit={handleSubmitFlag}
            className="rounded-2xl border border-gs-border bg-gs-bg p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-[15px] font-bold text-gs-text">
                  Flag a record or suggest a correction
                </h3>
                <p className="text-[12px] text-gs-muted mt-0.5">
                  Visible only to confirmed members and leaders of {communityName}.
                </p>
              </div>
              {prefillTarget && (
                <button
                  type="button"
                  onClick={() => {
                    onClearPrefill();
                    setSelectedTargetId('');
                    setSubjectLabel('');
                  }}
                  className="text-[12px] font-semibold text-gs-green underline self-start"
                >
                  Choose a different record
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                  Kind of record
                </label>
                <select
                  value={targetType}
                  onChange={(e) => {
                    setTargetType(e.target.value as CommunityDisputeTargetType);
                    setSelectedTargetId('');
                  }}
                  className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                >
                  {TARGET_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {recordCandidatesForType.length > 0 ? (
                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Specific record (optional)
                  </label>
                  <select
                    value={selectedTargetId}
                    onChange={(e) => setSelectedTargetId(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                  >
                    <option value="">General or not listed below</option>
                    {recordCandidatesForType.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                    Topic or claim name
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={subjectLabel}
                    onChange={(e) => setSubjectLabel(e.target.value)}
                    placeholder="e.g. Umueze compound founder lineage"
                    className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                  />
                </div>
              )}
            </div>

            {recordCandidatesForType.length > 0 && !selectedTargetId && (
              <div>
                <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                  Subject or claim title (optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={subjectLabel}
                  onChange={(e) => setSubjectLabel(e.target.value)}
                  placeholder="Name the person, lineage link, compound, or entry concerned"
                  className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                />
              </div>
            )}

            <div>
              <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                Reason for flagging
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={850}
                value={flagReason}
                onChange={(e) => setFlagReason(e.target.value)}
                placeholder="Explain clearly what needs correction or why accounts differ."
                className="w-full px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-surface text-gs-text"
              />
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                Alternative account to show side by side (optional)
              </label>
              <textarea
                rows={3}
                maxLength={1200}
                value={initialAltAccount}
                onChange={(e) => setInitialAltAccount(e.target.value)}
                placeholder="Share the alternative family or oral history account so both versions are kept side by side."
                className="w-full px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-surface text-gs-text"
              />
              <p className="text-[12px] text-gs-muted mt-1">
                Adding an alternative account marks the record as Contested without deleting or overwriting anything.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowFlagForm(false);
                  onClearPrefill();
                }}
                className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-gs-border bg-gs-surface text-[14px] font-semibold text-gs-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyKey === 'flag_submit'}
                className="w-full sm:flex-1 min-h-11 px-5 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-[14px] font-semibold disabled:opacity-50"
              >
                {busyKey === 'flag_submit' ? 'Submitting…' : 'Submit flag for review'}
              </button>
            </div>
          </form>
        )}

        {/* Filter Bar */}
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label="Filter corrections and disputes"
        >
          {(
            [
              { id: 'all', label: `All (${counts.all})` },
              { id: 'involved', label: `Involving me (${counts.involved})` },
              { id: 'open_contested', label: `Open & Contested (${counts.openContested})` },
              { id: 'under_review', label: `Under review (${counts.underReview})` },
              { id: 'decided', label: `Decided (${counts.decided})` },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilterMode(opt.id)}
              className={`min-h-11 px-3 py-2 rounded-xl border text-[12px] font-semibold transition ${
                filterMode === opt.id
                  ? 'bg-gs-green text-white border-gs-green'
                  : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-bg'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* Disputes List */}
      {filteredDisputes.length === 0 ? (
        <section className="bg-gs-surface rounded-2xl border border-gs-border p-8 text-center space-y-2">
          <Scale className="w-7 h-7 text-gs-muted mx-auto" />
          <p className="text-[14px] font-semibold text-gs-text">
            {disputes.length === 0
              ? 'No flagged records or contested claims right now'
              : 'No items match that filter'}
          </p>
          <p className="text-[13px] text-gs-muted max-w-md mx-auto">
            Confirmed members can flag any record that needs correction or save alternative accounts side by side when histories differ.
          </p>
        </section>
      ) : (
        <div className="space-y-4">
          {filteredDisputes.map((dispute) => {
            const targetInfo =
              recordLookup.get(`${dispute.targetRecordType}:${dispute.targetRecordId}`) ||
              recordLookup.get(`verification:${dispute.targetRecordId}`);
            const involved = isInvolvedInDispute(dispute);
            const isContested =
              dispute.status === 'contested' ||
              dispute.alternativeAccounts.length > 0 ||
              dispute.outcome === 'remains_contested' ||
              dispute.outcome === 'dual_accounts_published';
            const canAddAlt =
              (dispute.status === 'open' ||
                dispute.status === 'contested' ||
                dispute.status === 'under_review') &&
              dispute.alternativeAccounts.length < 10 &&
              dispute.auditTrail.length < 25;
            const pendingResolveProposal = pendingDualActions.find(
              (a) => a.actionType === 'resolve_dispute' && a.targetId === dispute.id,
            );
            const linkedAction = dispute.stewardActionId
              ? actionsById.get(dispute.stewardActionId)
              : undefined;
            const showAudit = Boolean(expandedAuditIds[dispute.id]);
            const canSecondAgree =
              Boolean(isGovSteward && pendingResolveProposal) &&
              pendingResolveProposal!.status === 'proposed' &&
              !pendingResolveProposal!.approverStewardUids.includes(uid);
            const canFinishApproved =
              Boolean(isGovSteward && pendingResolveProposal) &&
              pendingResolveProposal!.status === 'approved' &&
              pendingResolveProposal!.approverStewardUids.includes(uid);

            return (
              <article
                key={dispute.id}
                className={`bg-gs-surface rounded-2xl border p-4 sm:p-5 space-y-4 ${
                  focusDisputeId === dispute.id
                    ? 'border-gs-green ring-1 ring-gs-green'
                    : 'border-gs-border'
                }`}
              >
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-gs-border pb-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                      <span className="font-semibold text-gs-green">
                        {TARGET_TYPE_LABELS[dispute.targetRecordType]}
                      </span>
                      <span className="text-gs-muted">·</span>
                      <span className={`font-semibold ${formatDisputeStatusClass(dispute.status)}`}>
                        {formatDisputeStatusLabel(dispute.status)}
                      </span>
                      {isContested && (
                        <>
                          <span className="text-gs-muted">·</span>
                          <span className="font-semibold text-gs-warning-fg inline-flex items-center gap-1">
                            <SplitSquareHorizontal className="w-3.5 h-3.5" />
                            <span>Side-by-side accounts kept</span>
                          </span>
                        </>
                      )}
                      {involved && (
                        <>
                          <span className="text-gs-muted">·</span>
                          <span className="font-semibold text-gs-success-fg">You are involved</span>
                        </>
                      )}
                    </div>

                    <h3 className="text-[15px] font-bold text-gs-text">
                      {targetInfo?.title || `${TARGET_TYPE_LABELS[dispute.targetRecordType]} dispute`}
                    </h3>
                    <p className="text-[12px] text-gs-muted">
                      Flagged by <span className="font-semibold text-gs-text">{dispute.raisedByName}</span> ·{' '}
                      {formatDateTime(dispute.createdAt)}
                    </p>
                  </div>
                </div>

                {/* Side-by-Side Accounts Comparison (never overwritten) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {/* Left: Flagged Record & Reason */}
                  <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-gs-muted">
                      Original record &amp; concern
                    </p>
                    {targetInfo && (
                      <p className="text-[12px] text-gs-muted bg-gs-surface border border-gs-border rounded-lg p-2.5">
                        <span className="font-semibold text-gs-text">Current record:</span>{' '}
                        {targetInfo.detail}
                      </p>
                    )}
                    <p className="text-[13px] text-gs-text leading-relaxed whitespace-pre-wrap">
                      {dispute.reason}
                    </p>
                  </div>

                  {/* Right: Alternative Accounts Side by Side */}
                  <div
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      isContested
                        ? 'border-gs-warning-fg/25 bg-gs-warning-bg/60'
                        : 'border-gs-border bg-gs-surface'
                    }`}
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wide text-gs-warning-fg">
                      Alternative accounts side by side ({dispute.alternativeAccounts.length})
                    </p>

                    {dispute.alternativeAccounts.length === 0 ? (
                      <p className="text-[12px] text-gs-muted leading-relaxed">
                        No alternative account recorded yet. Any confirmed member can add another account side by side without overwriting the existing claim.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {dispute.alternativeAccounts.map((alt, idx) => (
                          <div
                            key={alt.id}
                            className="rounded-lg border border-gs-border bg-gs-surface p-3 space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-gs-muted">
                              <span className="font-semibold text-gs-text">
                                Account {idx + 1} · {alt.authorName}
                                {alt.authorUid === uid ? ' (You)' : ''}
                              </span>
                              <span>{formatDateTime(alt.recordedAtIso)}</span>
                            </div>
                            <p className="text-[13px] text-gs-text leading-relaxed whitespace-pre-wrap">
                              {alt.accountText}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {canAddAlt && altComposerDisputeId !== dispute.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setAltComposerDisputeId(dispute.id);
                          setAltAccountText('');
                          setErrorMsg(null);
                        }}
                        className="min-h-11 px-3.5 py-2 rounded-xl border border-gs-border bg-gs-surface hover:bg-gs-bg text-[12px] font-semibold text-gs-text inline-flex items-center gap-1.5"
                      >
                        <MessageSquarePlus className="w-4 h-4 text-gs-green" />
                        <span>Add alternative account</span>
                      </button>
                    )}

                    {altComposerDisputeId === dispute.id && (
                      <form
                        onSubmit={(e) => void handleAddAltAccount(e, dispute.id)}
                        className="space-y-2.5 pt-2 border-t border-gs-border"
                      >
                        <textarea
                          rows={3}
                          required
                          minLength={5}
                          maxLength={1200}
                          value={altAccountText}
                          onChange={(e) => setAltAccountText(e.target.value)}
                          placeholder="Share the differing lineage, clan, land, or record account. Existing accounts remain intact."
                          className="w-full px-3 py-2 text-[13px] border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                        />
                        <div className="flex flex-col-reverse sm:flex-row gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAltComposerDisputeId(null);
                              setAltAccountText('');
                            }}
                            className="min-h-11 px-3.5 py-2 rounded-xl border border-gs-border bg-gs-surface text-[12px] font-semibold text-gs-text"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={busyKey === `alt_${dispute.id}`}
                            className="flex-1 min-h-11 px-4 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-[12px] font-semibold disabled:opacity-50"
                          >
                            {busyKey === `alt_${dispute.id}`
                              ? 'Saving…'
                              : 'Save side by side (Mark Contested)'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>

                {/* Leader Outcome */}
                {(dispute.outcome !== 'pending' || dispute.stewardDecision) && (
                  <div
                    className={`rounded-xl border p-3.5 space-y-1.5 ${
                      dispute.status === 'resolved'
                        ? 'border-gs-success-fg/20 bg-gs-success-bg'
                        : dispute.status === 'dismissed'
                          ? 'border-gs-border bg-gs-bg'
                          : 'border-gs-warning-fg/20 bg-gs-warning-bg'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className="font-semibold text-gs-text inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-gs-green shrink-0" />
                        <span>Decision: {formatOutcomeLabel(dispute.outcome)}</span>
                      </span>
                      {linkedAction?.rulesClause && (
                        <span className="text-gs-muted font-medium">
                          Rule: {linkedAction.rulesClause}
                        </span>
                      )}
                    </div>
                    <p className="text-[13px] text-gs-text leading-relaxed whitespace-pre-wrap">
                      {dispute.stewardDecision}
                    </p>
                    {dispute.stewardApproverUids.length > 0 && (
                      <p className="text-[11px] text-gs-muted">
                        Agreed by:{' '}
                        {dispute.stewardApproverUids
                          .map((suid) => memberNameByUid.get(suid) || 'Community leader')
                          .join(', ')}
                      </p>
                    )}
                  </div>
                )}

                {/* Pending Dual-Leader Decision Proposal Banner */}
                {pendingResolveProposal && (
                  <div className="rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg p-3.5 space-y-2.5">
                    <div className="space-y-1">
                      <p className="text-[12px] font-semibold text-gs-warning-fg flex items-center gap-1.5">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>
                          Proposed decision (waiting for a 2nd leader to agree)
                        </span>
                      </p>
                      <p className="text-[12px] text-gs-text">
                        <span className="font-semibold">Proposed outcome:</span>{' '}
                        {formatOutcomeLabel(
                          pendingResolveProposal.proposedData?.disputeOutcome || 'remains_contested',
                        )}
                      </p>
                      {pendingResolveProposal.proposedData?.stewardDecision && (
                        <p className="text-[12px] text-gs-text bg-gs-surface border border-gs-border rounded-lg p-2.5">
                          {pendingResolveProposal.proposedData.stewardDecision}
                        </p>
                      )}
                      <p className="text-[11px] text-gs-muted">
                        Proposed by{' '}
                        {memberNameByUid.get(pendingResolveProposal.initiatorStewardUid) || 'Community leader'} · Rule:{' '}
                        {pendingResolveProposal.rulesClause || 'Published community rules'}
                      </p>
                    </div>

                    {isGovSteward && (
                      <div className="flex flex-wrap gap-2">
                        {canSecondAgree ? (
                          <>
                            <button
                              type="button"
                              disabled={busyKey === `agree_${pendingResolveProposal.id}`}
                              onClick={() => void handleAgreeDecision(pendingResolveProposal)}
                              className="min-h-11 px-4 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-[12px] font-semibold disabled:opacity-50"
                            >
                              {busyKey === `agree_${pendingResolveProposal.id}`
                                ? 'Applying…'
                                : 'Agree & record decision'}
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `reject_${pendingResolveProposal.id}`}
                              onClick={() => void handleRejectDecision(pendingResolveProposal)}
                              className="min-h-11 px-4 py-2 rounded-xl border border-gs-error-fg/25 bg-gs-surface hover:bg-gs-error-bg text-gs-error-fg text-[12px] font-semibold disabled:opacity-50"
                            >
                              {busyKey === `reject_${pendingResolveProposal.id}`
                                ? 'Declining…'
                                : 'Decline'}
                            </button>
                          </>
                        ) : canFinishApproved ? (
                          <button
                            type="button"
                            disabled={busyKey === `agree_${pendingResolveProposal.id}`}
                            onClick={() => void handleAgreeDecision(pendingResolveProposal)}
                            className="min-h-11 px-4 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-[12px] font-semibold disabled:opacity-50"
                          >
                            {busyKey === `agree_${pendingResolveProposal.id}`
                              ? 'Applying…'
                              : 'Apply agreed decision'}
                          </button>
                        ) : (
                          <p className="text-[12px] font-medium text-gs-warning-fg">
                            Proposed by you — waiting for a second leader to agree.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Action Row: Leader Controls & Decision Log Toggle */}
                <div className="pt-2 border-t border-gs-border flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    {isGovSteward &&
                      (dispute.status === 'open' || dispute.status === 'contested') && (
                        <button
                          type="button"
                          onClick={() => {
                            setReviewTarget(dispute);
                            setReviewRuleClause('Published community rules');
                          }}
                          className="min-h-11 px-3.5 py-2 rounded-xl border border-gs-border bg-gs-surface hover:bg-gs-bg text-[12px] font-semibold text-gs-green"
                        >
                          Start review
                        </button>
                      )}

                    {isGovSteward &&
                      (dispute.status === 'open' ||
                        dispute.status === 'contested' ||
                        dispute.status === 'under_review') &&
                      !pendingResolveProposal && (
                        <button
                          type="button"
                          disabled={govStewardCount < 2}
                          onClick={() => {
                            setDecideTarget(dispute);
                            setDecideOutcome(
                              dispute.alternativeAccounts.length > 0
                                ? 'dual_accounts_published'
                                : 'record_amended',
                            );
                            setDecideClause('Published community rules');
                            setDecideNote('');
                          }}
                          className="min-h-11 px-4 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-[12px] font-semibold disabled:opacity-50"
                        >
                          {govStewardCount < 2
                            ? 'Need 2 leaders to decide'
                            : 'Propose decision (2 leaders)'}
                        </button>
                      )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedAuditIds((prev) => ({
                        ...prev,
                        [dispute.id]: !prev[dispute.id],
                      }))
                    }
                    className="min-h-11 px-3.5 py-2 rounded-xl border border-gs-border bg-gs-bg hover:bg-gs-field text-[12px] font-semibold text-gs-text inline-flex items-center gap-1.5"
                  >
                    <ScrollText className="w-4 h-4 text-gs-green" />
                    <span>Record of decisions ({dispute.auditTrail.length})</span>
                    {showAudit ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {/* Full Decision Log */}
                {showAudit && (
                  <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-gs-muted">
                      Record of decisions (permanent)
                    </p>
                    <ol className="space-y-2">
                      {dispute.auditTrail.map((entry) => (
                        <li
                          key={entry.id}
                          className="rounded-lg border border-gs-border bg-gs-surface p-2.5 text-[12px] space-y-0.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-gs-green">
                              {formatAuditActionLabel(entry.action)}
                            </span>
                            <span className="text-[11px] text-gs-muted">
                              {memberNameByUid.get(entry.actorUid) || 'Member'} ·{' '}
                              {formatDateTime(entry.recordedAtIso)}
                            </span>
                          </div>
                          {entry.note && <p className="text-gs-text leading-relaxed">{entry.note}</p>}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* MODAL: Start Review Under Community Rules */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="max-w-md w-full bg-gs-surface rounded-t-2xl sm:rounded-2xl border border-gs-border overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="px-5 py-4 border-b border-gs-border flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-[16px] text-gs-text">Start review under rules</h3>
                <p className="text-[12px] text-gs-muted mt-0.5">
                  Logged permanently in the record of decisions
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setReviewTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl text-gs-muted hover:text-gs-text"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleStartReview} className="p-5 space-y-4 overflow-y-auto">
              <div className="rounded-xl border border-gs-border bg-gs-bg p-3 text-[12px] text-gs-muted space-y-1">
                <p className="font-semibold text-gs-text">Published rules excerpt:</p>
                <p className="line-clamp-4 whitespace-pre-wrap">{communityRulesText}</p>
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                  Rule or section applied
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={reviewRuleClause}
                  onChange={(e) => setReviewRuleClause(e.target.value)}
                  placeholder="e.g. Lineage & contested accounts section"
                  className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-gs-border bg-gs-surface text-[14px] font-semibold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === `review_${reviewTarget.id}`}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-[14px] font-semibold disabled:opacity-50"
                >
                  {busyKey === `review_${reviewTarget.id}` ? 'Saving…' : 'Mark under review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Two-Leader Dispute Decision Proposal */}
      {decideTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="max-w-lg w-full bg-gs-surface rounded-t-2xl sm:rounded-2xl border border-gs-border overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="px-5 py-4 border-b border-gs-border flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-[16px] text-gs-text">Propose decision</h3>
                <p className="text-[12px] text-gs-muted mt-0.5">
                  Requires two community leaders to agree under the rules
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDecideTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl text-gs-muted hover:text-gs-text"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleProposeDecision} className="p-5 space-y-4 overflow-y-auto">
              {govStewardCount < 2 && (
                <div className="rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg p-3 text-[12px] text-gs-warning-fg flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Two active leaders are required before recording a final decision. Add a second leader first.
                  </span>
                </div>
              )}

              <div className="rounded-xl border border-gs-border bg-gs-bg p-3 text-[12px] text-gs-muted space-y-1">
                <p className="font-semibold text-gs-text">Community rules reference:</p>
                <p className="line-clamp-4 whitespace-pre-wrap">{communityRulesText}</p>
              </div>

              <div className="space-y-2">
                <label className="block text-[12px] font-semibold text-gs-muted">
                  Outcome
                </label>
                {OUTCOME_OPTIONS.map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${
                      decideOutcome === opt.id
                        ? 'border-gs-green bg-gs-green-tint/40'
                        : 'border-gs-border bg-gs-surface'
                    }`}
                  >
                    <input
                      type="radio"
                      name="disputeOutcome"
                      checked={decideOutcome === opt.id}
                      onChange={() => setDecideOutcome(opt.id)}
                      className="mt-0.5 w-4 h-4 accent-gs-green"
                    />
                    <div className="text-[12px] space-y-0.5">
                      <span className="font-semibold text-gs-text block">{opt.label}</span>
                      <span className="text-gs-muted">{opt.description}</span>
                    </div>
                  </label>
                ))}
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                  Rule clause applied
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={200}
                  value={decideClause}
                  onChange={(e) => setDecideClause(e.target.value)}
                  placeholder="Cite the community rule clause"
                  className="w-full min-h-11 px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-gs-muted mb-1">
                  Decision &amp; explanation
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  maxLength={1500}
                  value={decideNote}
                  onChange={(e) => setDecideNote(e.target.value)}
                  placeholder="Explain the decision clearly for the people involved and the community record."
                  className="w-full px-3 py-2 text-[14px] border border-gs-border rounded-xl bg-gs-field text-gs-text"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDecideTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-gs-border bg-gs-surface text-[14px] font-semibold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={govStewardCount < 2 || busyKey === `propose_decide_${decideTarget.id}`}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-[14px] font-semibold disabled:opacity-50"
                >
                  {busyKey === `propose_decide_${decideTarget.id}`
                    ? 'Proposing…'
                    : 'Propose for 2nd leader'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
