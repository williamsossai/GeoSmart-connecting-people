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
  { id: 'membership', label: 'Membership record', hint: 'Resident / extended role or member record' },
  { id: 'directory_entry', label: 'Directory entry', hint: 'Person, organisation, or enterprise register listing' },
  { id: 'verification', label: 'Verification record', hint: 'Submitted community record change or evidence note' },
  { id: 'notice', label: 'Notice board post', hint: 'Accuracy or dispute about a community notice' },
  { id: 'other', label: 'Other community record', hint: 'Any other shared community detail' },
];

const TARGET_TYPE_LABELS: Record<CommunityDisputeTargetType, string> = {
  lineage: 'Lineage claim',
  clan: 'Clan claim',
  land: 'Land claim',
  membership: 'Membership record',
  directory_entry: 'Directory entry',
  verification: 'Verification record',
  notice: 'Notice post',
  other: 'Community record',
};

const OUTCOME_OPTIONS: Array<{
  id: Exclude<CommunityDisputeOutcome, 'pending'>;
  label: string;
  description: string;
}> = [
  {
    id: 'dual_accounts_published',
    label: 'Publish both accounts side by side (Contested)',
    description:
      'Marks the claim as Contested and keeps differing accounts visible side by side without overwriting either.',
  },
  {
    id: 'remains_contested',
    label: 'Keep contested while evidence remains open',
    description:
      'Preserves all accounts side by side as Contested so nothing is silently overwritten.',
  },
  {
    id: 'record_amended',
    label: 'Record amended under community rules',
    description:
      'Records that stewards verified a correction under the rules while keeping the full history intact.',
  },
  {
    id: 'dismissed',
    label: 'Dismiss dispute under community rules',
    description:
      'Closes the flag after review while keeping the reason and full audit trail visible.',
  },
];

function formatDisputeStatusLabel(status: CommunityDisputeStatus): string {
  if (status === 'contested') return 'Contested';
  if (status === 'under_review') return 'Under steward review';
  if (status === 'resolved') return 'Resolved';
  if (status === 'dismissed') return 'Dismissed';
  return 'Open';
}

function formatDisputeStatusClass(status: CommunityDisputeStatus): string {
  if (status === 'contested') return 'text-amber-900';
  if (status === 'under_review') return 'text-sky-900';
  if (status === 'resolved') return 'text-emerald-800';
  if (status === 'dismissed') return 'text-slate-600';
  return 'text-[#05224C]';
}

function formatOutcomeLabel(outcome: CommunityDisputeOutcome): string {
  if (outcome === 'dual_accounts_published') return 'Both accounts published side by side (Contested)';
  if (outcome === 'remains_contested') return 'Remains contested (alternative accounts preserved)';
  if (outcome === 'record_amended') return 'Record amended under community rules';
  if (outcome === 'dismissed') return 'Dismissed under community rules';
  return 'Pending steward decision';
}

function formatAuditActionLabel(action: string): string {
  if (action === 'flagged') return 'Record flagged';
  if (action === 'alternative_account_added') return 'Alternative account added';
  if (action === 'steward_review_started') return 'Steward review started';
  if (action === 'steward_decision_recorded') return 'Two-steward decision recorded';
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

  // Lookup existing records so disputes display clear human context and know involved UIDs
  const recordLookup = useMemo(() => {
    const map = new Map<string, ResolvedTargetSummary>();
    for (const m of memberships) {
      map.set(`membership:${m.personUid}`, {
        title: m.personDisplayName,
        detail: `${m.memberType === 'extended' ? 'Extended member' : 'Resident'} · Tier: ${m.verificationTier}`,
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
        detail: v.evidenceNote || 'Community verification record',
        ownerUids: [v.createdByUid, v.subjectUid].filter(Boolean),
      });
      if (v.recordType === 'lineage') {
        map.set(`lineage:${v.id}`, {
          title: `Lineage note (${v.tier})`,
          detail: v.evidenceNote || 'Community lineage verification',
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

  // Selectable records for the flag form when user chooses a target type manually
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
          ? 'Record flagged with your alternative account recorded side by side (marked Contested).'
          : 'Record flagged for community steward review under the published rules.',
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
      await onRefresh('Marked under steward review with the rule reference logged.');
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
      setErrorMsg('Enter the steward decision note (at least 3 characters).');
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
        'Decision proposed. A second steward must agree before the decision takes effect.',
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not propose dispute decision.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleAgreeDecision = async (act: CommunityStewardAction) => {
    setBusyKey(`agree_${act.id}`);
    setErrorMsg(null);
    try {
      await approveAndExecuteStewardActionFs(uid, communityId, act.id);
      await onRefresh('Two-steward decision recorded and logged to the dispute audit trail.');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not apply dispute decision.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectDecision = async (act: CommunityStewardAction) => {
    setBusyKey(`reject_${act.id}`);
    setErrorMsg(null);
    try {
      await rejectStewardActionFs(uid, communityId, act.id);
      await onRefresh('Declined proposed dispute decision.');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not decline proposal.'));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & How Disputes Work */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <Scale className="w-5 h-5 text-[#05224C]" />
              <span>Dispute &amp; Correction Tools</span>
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Any confirmed member can flag a membership, lineage link, clan or land claim, directory listing, or notice with a reason. Where accounts differ, alternative accounts stay recorded side by side and marked{' '}
              <span className="font-semibold text-amber-900">Contested</span> — never silently overwritten.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenRules}
              className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
            >
              <BookOpen className="w-4 h-4 text-[#05224C]" />
              <span>Read community rules</span>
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
              className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Flag className="w-4 h-4" />
              <span>{showFlagForm ? 'Close form' : 'Flag a record'}</span>
            </button>
          </div>
        </div>

        {/* Plain-language guarantees */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <p className="font-bold text-slate-900">1. Side-by-side accounts</p>
            <p className="text-slate-600">
              Differing lineage, clan, or land claims stay visible together rather than replacing one another.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <p className="font-bold text-slate-900">2. Review under community rules</p>
            <p className="text-slate-600">
              Stewards review flags under {communityName}&rsquo;s published rules; two stewards must agree on final decisions.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
            <p className="font-bold text-slate-900">3. Full audit trail &amp; outcome</p>
            <p className="text-slate-600">
              Every action is permanently logged so everyone involved can see the reasoning and outcome.
            </p>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs sm:text-sm flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Flag / Raise Dispute Form */}
        {showFlagForm && (
          <form
            onSubmit={handleSubmitFlag}
            className="rounded-xl border border-slate-300 bg-slate-50/80 p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-[#05224C]">
                  Flag a Record or Raise a Correction
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Visible only to confirmed members and stewards of {communityName}.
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
                  className="text-xs font-semibold text-[#05224C] underline self-start"
                >
                  Choose a different record
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  What kind of record?
                </label>
                <select
                  value={targetType}
                  onChange={(e) => {
                    setTargetType(e.target.value as CommunityDisputeTargetType);
                    setSelectedTargetId('');
                  }}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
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
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Specific record (optional)
                  </label>
                  <select
                    value={selectedTargetId}
                    onChange={(e) => setSelectedTargetId(e.target.value)}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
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
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Topic or claim name
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={subjectLabel}
                    onChange={(e) => setSubjectLabel(e.target.value)}
                    placeholder="e.g. Umueze compound founder lineage"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  />
                </div>
              )}
            </div>

            {recordCandidatesForType.length > 0 && !selectedTargetId && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Subject or claim title (optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={subjectLabel}
                  onChange={(e) => setSubjectLabel(e.target.value)}
                  placeholder="Name the person, lineage link, compound, or entry concerned"
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                Reason for flagging (Required)
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={850}
                value={flagReason}
                onChange={(e) => setFlagReason(e.target.value)}
                placeholder="Explain clearly what needs correction or why accounts differ."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                Alternative account to display side by side (Optional)
              </label>
              <textarea
                rows={3}
                maxLength={1200}
                value={initialAltAccount}
                onChange={(e) => setInitialAltAccount(e.target.value)}
                placeholder="For contested lineage, clan, or land claims, share the alternative family or oral history account so both versions are kept side by side."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
              />
              <p className="text-[11px] text-slate-600 mt-1">
                Adding an alternative account marks the record as Contested immediately without deleting or overwriting anything.
              </p>
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowFlagForm(false);
                  onClearPrefill();
                }}
                className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyKey === 'flag_submit'}
                className="w-full sm:flex-1 min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
              >
                {busyKey === 'flag_submit' ? 'Submitting…' : 'Submit flag for steward review'}
              </button>
            </div>
          </form>
        )}

        {/* Filter Bar */}
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Filter disputes and corrections"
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
              className={`min-h-11 px-3.5 py-2 rounded-xl border text-xs font-semibold transition ${
                filterMode === opt.id
                  ? 'bg-[#05224C] text-white border-[#05224C]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      {/* Disputes List */}
      {filteredDisputes.length === 0 ? (
        <section className="bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-2xs space-y-2">
          <Scale className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-bold text-slate-800">
            {disputes.length === 0
              ? 'No flagged records or contested claims right now'
              : 'No disputes match that filter'}
          </p>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Confirmed members can flag any record that needs correction or record alternative accounts side by side when community histories differ.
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
                className={`bg-white rounded-2xl border p-4 sm:p-6 shadow-2xs space-y-4 ${
                  focusDisputeId === dispute.id
                    ? 'border-[#05224C] ring-1 ring-[#05224C]'
                    : 'border-slate-200'
                }`}
              >
                {/* Header */}
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-bold text-[#05224C]">
                        {TARGET_TYPE_LABELS[dispute.targetRecordType]}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className={`font-bold ${formatDisputeStatusClass(dispute.status)}`}>
                        {formatDisputeStatusLabel(dispute.status)}
                      </span>
                      {isContested && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="font-semibold text-amber-900 inline-flex items-center gap-1">
                            <SplitSquareHorizontal className="w-3.5 h-3.5" />
                            <span>Side-by-side accounts kept</span>
                          </span>
                        </>
                      )}
                      {involved && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="font-semibold text-emerald-800">You are involved</span>
                        </>
                      )}
                    </div>

                    <h3 className="text-sm sm:text-base font-bold text-slate-900">
                      {targetInfo?.title || `${TARGET_TYPE_LABELS[dispute.targetRecordType]} dispute`}
                    </h3>
                    <p className="text-xs text-slate-600">
                      Flagged by <span className="font-semibold text-slate-800">{dispute.raisedByName}</span> ·{' '}
                      {formatDateTime(dispute.createdAt)}
                    </p>
                  </div>
                </div>

                {/* Side-by-Side Accounts Comparison (never overwritten) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {/* Left: Flagged Record & Reason */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 sm:p-4 space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Original Record &amp; Flagged Concern
                    </p>
                    {targetInfo && (
                      <p className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg p-2.5">
                        <span className="font-semibold text-slate-900">Current record:</span>{' '}
                        {targetInfo.detail}
                      </p>
                    )}
                    <p className="text-xs sm:text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">
                      {dispute.reason}
                    </p>
                  </div>

                  {/* Right: Alternative Accounts Side by Side */}
                  <div
                    className={`rounded-xl border p-3.5 sm:p-4 space-y-2.5 ${
                      isContested
                        ? 'border-amber-300 bg-amber-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-amber-950">
                        Alternative Accounts Side by Side ({dispute.alternativeAccounts.length})
                      </p>
                    </div>

                    {dispute.alternativeAccounts.length === 0 ? (
                      <p className="text-xs text-slate-600 leading-relaxed">
                        No alternative account recorded yet. Any confirmed member can add another account side by side without overwriting the existing claim.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {dispute.alternativeAccounts.map((alt, idx) => (
                          <div
                            key={alt.id}
                            className="rounded-lg border border-amber-200 bg-white p-3 space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-600">
                              <span className="font-bold text-slate-900">
                                Account {idx + 1} · {alt.authorName}
                                {alt.authorUid === uid ? ' (You)' : ''}
                              </span>
                              <span>{formatDateTime(alt.recordedAtIso)}</span>
                            </div>
                            <p className="text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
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
                        className="min-h-11 px-3.5 py-2 rounded-xl border border-amber-400 bg-white hover:bg-amber-50 text-xs font-semibold text-amber-950 inline-flex items-center gap-1.5"
                      >
                        <MessageSquarePlus className="w-4 h-4" />
                        <span>Add alternative account side by side</span>
                      </button>
                    )}

                    {altComposerDisputeId === dispute.id && (
                      <form
                        onSubmit={(e) => void handleAddAltAccount(e, dispute.id)}
                        className="space-y-2.5 pt-2 border-t border-amber-200"
                      >
                        <textarea
                          rows={3}
                          required
                          minLength={5}
                          maxLength={1200}
                          value={altAccountText}
                          onChange={(e) => setAltAccountText(e.target.value)}
                          placeholder="Share the differing lineage, clan, land, or record account. Existing accounts remain intact."
                          className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-xl bg-white"
                        />
                        <div className="flex flex-col-reverse sm:flex-row gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAltComposerDisputeId(null);
                              setAltAccountText('');
                            }}
                            className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={busyKey === `alt_${dispute.id}`}
                            className="flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold disabled:opacity-50"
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

                {/* Steward Outcome (Visible to everyone involved & confirmed members) */}
                {(dispute.outcome !== 'pending' || dispute.stewardDecision) && (
                  <div
                    className={`rounded-xl border p-3.5 sm:p-4 space-y-1.5 ${
                      dispute.status === 'resolved'
                        ? 'border-emerald-200 bg-emerald-50/60'
                        : dispute.status === 'dismissed'
                          ? 'border-slate-200 bg-slate-50'
                          : 'border-amber-200 bg-amber-50/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-[#05224C] shrink-0" />
                        <span>Steward Outcome: {formatOutcomeLabel(dispute.outcome)}</span>
                      </span>
                      {linkedAction?.rulesClause && (
                        <span className="text-slate-700 font-medium">
                          Rule: {linkedAction.rulesClause}
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {dispute.stewardDecision}
                    </p>
                    {dispute.stewardApproverUids.length > 0 && (
                      <p className="text-[11px] text-slate-600">
                        Agreed by stewards:{' '}
                        {dispute.stewardApproverUids
                          .map((suid) => memberNameByUid.get(suid) || 'Steward')
                          .join(', ')}
                      </p>
                    )}
                  </div>
                )}

                {/* Pending Dual-Steward Decision Proposal Banner */}
                {pendingResolveProposal && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>
                          Proposed steward decision (waiting for two-steward agreement)
                        </span>
                      </p>
                      <p className="text-xs text-slate-800">
                        <span className="font-semibold">Proposed outcome:</span>{' '}
                        {formatOutcomeLabel(
                          pendingResolveProposal.proposedData?.disputeOutcome || 'remains_contested',
                        )}
                      </p>
                      {pendingResolveProposal.proposedData?.stewardDecision && (
                        <p className="text-xs text-slate-800 bg-white border border-amber-200 rounded-lg p-2.5">
                          {pendingResolveProposal.proposedData.stewardDecision}
                        </p>
                      )}
                      <p className="text-[11px] text-slate-600">
                        Proposed by{' '}
                        {memberNameByUid.get(pendingResolveProposal.initiatorStewardUid) || 'Steward'} · Rule:{' '}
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
                              className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold disabled:opacity-50"
                            >
                              {busyKey === `agree_${pendingResolveProposal.id}`
                                ? 'Applying…'
                                : 'Agree & Record Decision'}
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === `reject_${pendingResolveProposal.id}`}
                              onClick={() => void handleRejectDecision(pendingResolveProposal)}
                              className="min-h-11 px-4 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold disabled:opacity-50"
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
                            className="min-h-11 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
                          >
                            {busyKey === `agree_${pendingResolveProposal.id}`
                              ? 'Applying…'
                              : 'Apply agreed decision'}
                          </button>
                        ) : (
                          <p className="text-xs font-medium text-amber-900">
                            Proposed by you — waiting for a second steward to agree.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Action Row: Steward Controls & Audit Trail Toggle */}
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    {isGovSteward &&
                      (dispute.status === 'open' || dispute.status === 'contested') && (
                        <button
                          type="button"
                          onClick={() => {
                            setReviewTarget(dispute);
                            setReviewRuleClause('Published community rules');
                          }}
                          className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C]"
                        >
                          Start review under rules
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
                          className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {govStewardCount < 2
                            ? 'Need 2 stewards to record decision'
                            : 'Propose decision (2 stewards)'}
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
                    className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
                  >
                    <ScrollText className="w-4 h-4 text-[#05224C]" />
                    <span>Audit trail ({dispute.auditTrail.length})</span>
                    {showAudit ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {/* Full Audit Trail */}
                {showAudit && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                      Full Audit Trail (Append-Only)
                    </p>
                    <ol className="space-y-2">
                      {dispute.auditTrail.map((entry) => (
                        <li
                          key={entry.id}
                          className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs space-y-0.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-bold text-[#05224C]">
                              {formatAuditActionLabel(entry.action)}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {memberNameByUid.get(entry.actorUid) || 'Member'} ·{' '}
                              {formatDateTime(entry.recordedAtIso)}
                            </span>
                          </div>
                          {entry.note && <p className="text-slate-700 leading-relaxed">{entry.note}</p>}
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

      {/* MODAL: Steward Start Review Under Community Rules */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">Start Steward Review Under Rules</h3>
                <p className="text-xs text-slate-200 mt-0.5">
                  Logged permanently in the dispute audit trail
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setReviewTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleStartReview} className="p-5 space-y-4 overflow-y-auto">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                <p className="font-bold text-slate-900">Published rules excerpt:</p>
                <p className="line-clamp-4 whitespace-pre-wrap">{communityRulesText}</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Rule or section applied
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={reviewRuleClause}
                  onChange={(e) => setReviewRuleClause(e.target.value)}
                  placeholder="e.g. Lineage & contested accounts section"
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === `review_${reviewTarget.id}`}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === `review_${reviewTarget.id}` ? 'Saving…' : 'Mark Under Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Two-Steward Dispute Decision Proposal */}
      {decideTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">Record Steward Dispute Decision</h3>
                <p className="text-xs text-slate-200 mt-0.5">
                  Requires two stewards to agree under community rules
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDecideTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleProposeDecision} className="p-5 space-y-4 overflow-y-auto">
              {govStewardCount < 2 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Two active stewards are required before recording a final dispute decision. Appoint a second steward first.
                  </span>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                <p className="font-bold text-slate-900">Community rules reference:</p>
                <p className="line-clamp-4 whitespace-pre-wrap">{communityRulesText}</p>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 uppercase">
                  Outcome
                </label>
                {OUTCOME_OPTIONS.map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${
                      decideOutcome === opt.id
                        ? 'border-[#05224C] bg-sky-50/50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="disputeOutcome"
                      checked={decideOutcome === opt.id}
                      onChange={() => setDecideOutcome(opt.id)}
                      className="mt-0.5 w-4 h-4 accent-[#05224C]"
                    />
                    <div className="text-xs space-y-0.5">
                      <span className="font-bold text-slate-900 block">{opt.label}</span>
                      <span className="text-slate-600">{opt.description}</span>
                    </div>
                  </label>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Published rule clause applied
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={200}
                  value={decideClause}
                  onChange={(e) => setDecideClause(e.target.value)}
                  placeholder="Cite the community rule clause"
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Steward decision &amp; explanation (Required)
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  maxLength={1500}
                  value={decideNote}
                  onChange={(e) => setDecideNote(e.target.value)}
                  placeholder="Explain the decision clearly for the people involved and the community record."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setDecideTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={govStewardCount < 2 || busyKey === `propose_decide_${decideTarget.id}`}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === `propose_decide_${decideTarget.id}`
                    ? 'Proposing…'
                    : 'Propose Decision for 2nd Steward'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
