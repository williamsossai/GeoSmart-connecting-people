import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Flag,
  Globe2,
  Landmark,
  Lock,
  Megaphone,
  Plus,
  Scale,
  ScrollText,
  Search,
  ShieldAlert,
  ShieldCheck,
  SplitSquareHorizontal,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import type {
  CommunityDirectoryEntry,
  CommunityDirectoryListingFields,
  CommunityMembership,
  CommunityNotice,
  CommunityNoticeModerationState,
  CommunitySteward,
  CommunityStewardAction,
  CommunityStewardActionStatus,
  CommunityStewardActionType,
  CommunityStewardGroup,
  CommunityStewardRole,
  CommunityVerification,
  CommunityVerificationRecordType,
  CommunityVerificationTier,
} from '../types.ts';
import {
  approveAndExecuteStewardActionFs,
  communityConfirmVerificationFs,
  createStewardDirectoryOrgFs,
  executeFormingSingleStewardActionFs,
  getCommunityWorkspaceFs,
  hideMyCommunityDirectoryListingFs,
  proposeStewardActionFs,
  rejectStewardActionFs,
  saveMyCommunityDirectoryEntryFs,
  stepDownAsStewardFs,
  stewardModerateNoticeFs,
  submitCommunityVerificationFs,
  toggleStewardOrgVisibilityFs,
  updateMyStewardGroupFs,
  updateStewardOrgVerificationFs,
  verifyWithEvidenceNoteFs,
  vouchForPendingMemberFs,
  withdrawMyCommunityDirectoryListingFs,
  withdrawStewardOrgEntryFs,
  type CommunityWorkspaceData,
} from '../lib/firestore-repo.ts';
import {
  CommunityDisputeTools,
  type DisputePrefillTarget,
} from './CommunityDisputeTools.tsx';
import { CommunityHeritageMap } from './CommunityHeritageMap.tsx';
import { CommunityNoticeBoard } from './CommunityNoticeBoard.tsx';
import { CommunityProfileView } from './CommunityProfileView.tsx';

interface CommunityWorkspaceProps {
  uid: string;
  communityId: string;
  initialTab?: WorkspaceTab;
  onBack: () => void;
  onChanged: () => Promise<void> | void;
}

export type WorkspaceTab =
  | 'overview'
  | 'profile'
  | 'heritage_map'
  | 'directory'
  | 'notices'
  | 'disputes'
  | 'rules'
  | 'steward_tools';

const GROUP_LABELS: Record<CommunityStewardGroup, string> = {
  elders: 'Elders',
  women: 'Women',
  youth: 'Youth',
  general: 'General community',
};

const GROUP_OPTIONS: Array<{ id: CommunityStewardGroup; label: string; hint: string }> = [
  { id: 'elders', label: 'Elders', hint: 'Brings community history and elder counsel' },
  { id: 'women', label: 'Women', hint: 'Represents women and family households' },
  { id: 'youth', label: 'Youth', hint: 'Represents younger adults and rising leaders' },
  { id: 'general', label: 'General community', hint: 'General member stewardship' },
];

const ACTION_TYPE_LABELS: Record<CommunityStewardActionType, string> = {
  activate_community: 'Activate community',
  confirm_member: 'Approve member join request',
  remove_member: 'Remove member from community',
  appoint_steward: 'Appoint steward',
  remove_steward: 'Steward role change',
  approve_verification: 'Verify community record',
  moderate_notice: 'Moderate notice',
  resolve_dispute: 'Dispute decision',
  update_rules: 'Update published rules',
  cross_community_share: 'Cross-community sharing',
};

const VERIFICATION_TYPE_LABELS: Record<CommunityVerificationRecordType, string> = {
  membership: 'Membership record',
  lineage: 'Family lineage note',
  place_heritage: 'Place or heritage record',
  directory_entry: 'Directory details',
  organisation: 'Community group note',
  custom_claim: 'Rule or community suggestion',
};

const TIER_LABELS: Record<CommunityVerificationTier, string> = {
  'self-reported': 'Self-reported',
  'community-confirmed': 'Community-confirmed',
  verified: 'Verified',
};

function formatTierTextClass(tier: CommunityVerificationTier): string {
  if (tier === 'verified') return 'text-emerald-800';
  if (tier === 'community-confirmed') return 'text-sky-800';
  return 'text-slate-700';
}

function formatVerifierRoleLabel(role: '' | CommunityStewardRole): string {
  if (role === 'field_agent') return 'Approved field agent';
  if (role === 'elder_advisor') return 'Elder advisor';
  if (role === 'founding_steward') return 'Founding steward';
  if (role === 'steward') return 'Steward';
  return 'Steward or approved field agent';
}

function formatVouchCountText(tier: CommunityVerificationTier, count: number): string {
  if (tier === 'verified') {
    return count > 0 ? `Includes ${count} member ${count === 1 ? 'vouch' : 'vouches'}` : 'Verified with evidence note';
  }
  if (tier === 'community-confirmed') {
    return `Confirmed by ${count} ${count === 1 ? 'member' : 'members'}`;
  }
  return `${count} of 2 member vouches needed`;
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

function formatActionStatus(status: CommunityStewardActionStatus): string {
  if (status === 'executed') return 'Completed';
  if (status === 'approved') return 'Agreed (ready to apply)';
  if (status === 'rejected') return 'Declined';
  return 'Waiting for 2nd steward';
}

export const CommunityWorkspace: React.FC<CommunityWorkspaceProps> = ({
  uid,
  communityId,
  initialTab,
  onBack,
  onChanged,
}) => {
  const [data, setData] = useState<CommunityWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTab || 'overview');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Action log filter
  const [logFilter, setLogFilter] = useState<'all' | 'proposed' | 'executed' | 'rejected'>('all');

  // Appoint Steward modal
  const [showAppointModal, setShowAppointModal] = useState(false);
  const [appointMemberUid, setAppointMemberUid] = useState('');
  const [appointRole, setAppointRole] = useState<'steward' | 'elder_advisor' | 'field_agent'>('steward');
  const [appointGroup, setAppointGroup] = useState<CommunityStewardGroup>('elders');
  const [appointClause, setAppointClause] = useState('Community steward balance & shared leadership');

  // Verify with Evidence Note modal (Steward or Approved Field Agent)
  const [verifyTarget, setVerifyTarget] = useState<{
    targetCollection: 'memberships' | 'verifications';
    targetId: string;
    title: string;
    currentTier: CommunityVerificationTier;
    vouchCount: number;
  } | null>(null);
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Rules Edit modal (stewards — threshold is admin-only)
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [editRulesText, setEditRulesText] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editRulesSummary, setEditRulesSummary] = useState('');

  // Opt-in Personal Directory Entry Editor state (personal listings only; default off)
  const [showDirectoryEditor, setShowDirectoryEditor] = useState(false);
  const [dirListed, setDirListed] = useState(false);
  const [dirFields, setDirFields] = useState<CommunityDirectoryListingFields>({
    showDisplayName: false,
    showMemberType: false,
    showRoleOrCraft: false,
    showSkills: false,
    showLocality: false,
    showHeritageOrigin: false,
    showBio: false,
    showLanguages: false,
    showContactNote: false,
  });
  const [dirDisplayName, setDirDisplayName] = useState('');
  const [dirSkills, setDirSkills] = useState('');
  const [dirRoleOrCraft, setDirRoleOrCraft] = useState('');
  const [dirLocality, setDirLocality] = useState('');
  const [dirHeritageOrigin, setDirHeritageOrigin] = useState('');
  const [dirBio, setDirBio] = useState('');
  const [dirLanguagesText, setDirLanguagesText] = useState('');
  const [dirContactNote, setDirContactNote] = useState('');

  // Directory Search & Kind Filter (searches strictly opted-in fields; no counts/stats)
  const [dirSearchText, setDirSearchText] = useState('');
  const [dirKindFilter, setDirKindFilter] = useState<'all' | 'person' | 'organisation' | 'enterprise'>('all');

  // Steward Organisation & Enterprise Register form state
  const [showOrgForm, setShowOrgForm] = useState(false);
  const [orgKind, setOrgKind] = useState<'organisation' | 'enterprise'>('organisation');
  const [orgListed, setOrgListed] = useState(true);
  const [orgDisplayName, setOrgDisplayName] = useState('');
  const [orgSkills, setOrgSkills] = useState('');
  const [orgRoleOrCraft, setOrgRoleOrCraft] = useState('');
  const [orgLocality, setOrgLocality] = useState('');
  const [orgBio, setOrgBio] = useState('');
  const [orgContactNote, setOrgContactNote] = useState('');
  const [orgTier, setOrgTier] = useState<CommunityVerificationTier>('self-reported');
  const [orgEvidenceNote, setOrgEvidenceNote] = useState('');
  const [editingOrgTierId, setEditingOrgTierId] = useState<string | null>(null);
  const [editingOrgTierValue, setEditingOrgTierValue] = useState<CommunityVerificationTier>('verified');
  const [editingOrgTierNote, setEditingOrgTierNote] = useState('');

  // Notice Board Moderation state (Steward Tools)
  const [moderateTarget, setModerateTarget] = useState<CommunityNotice | null>(null);
  const [moderateDecision, setModerateDecision] = useState<CommunityNoticeModerationState>('removed');
  const [moderateClause, setModerateClause] = useState('Published community rules');
  const [moderateNote, setModerateNote] = useState('');

  // Remove Member / Remove Steward modal
  const [removeKind, setRemoveKind] = useState<'member' | 'steward' | null>(null);
  const [removeTargetUid, setRemoveTargetUid] = useState('');
  const [removeReason, setRemoveReason] = useState('');

  // Step down modal
  const [showStepDownModal, setShowStepDownModal] = useState(false);
  const [stepDownReason, setStepDownReason] = useState('');

  // Submit record change / rule suggestion form
  const [showClaimModal, setShowClaimModal] = useState(false);
  const [claimType, setClaimType] = useState<CommunityVerificationRecordType>('lineage');
  const [claimNote, setClaimNote] = useState('');

  // Disputes & corrections prefill / focus
  const [disputePrefill, setDisputePrefill] = useState<DisputePrefillTarget | null>(null);
  const [focusDisputeId, setFocusDisputeId] = useState<string | null>(null);

  const syncDirectoryDraftFromWorkspace = (ws: CommunityWorkspaceData) => {
    const entry = ws.myDirectoryEntry;
    if (entry) {
      setDirListed(entry.listed);
      setDirFields({ ...entry.listingFields });
      setDirDisplayName(entry.displayName || ws.myMembership.personDisplayName);
      setDirSkills(entry.skills || '');
      setDirRoleOrCraft(entry.roleOrCraft || '');
      setDirLocality(entry.locality || '');
      setDirHeritageOrigin(entry.heritageOrigin || '');
      setDirBio(entry.bio || '');
      setDirLanguagesText((entry.languages || []).join(', '));
      setDirContactNote(entry.contactNote || '');
    } else {
      setDirListed(false);
      setDirFields({
        showDisplayName: false,
        showMemberType: false,
        showRoleOrCraft: false,
        showSkills: false,
        showLocality: false,
        showHeritageOrigin: false,
        showBio: false,
        showLanguages: false,
        showContactNote: false,
      });
      setDirDisplayName(ws.myMembership.personDisplayName);
      setDirSkills('');
      setDirRoleOrCraft('');
      setDirLocality('');
      setDirHeritageOrigin('');
      setDirBio('');
      setDirLanguagesText('');
      setDirContactNote('');
    }
  };

  const loadWorkspace = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const ws = await getCommunityWorkspaceFs(uid, communityId);
      setData(ws);
      syncDirectoryDraftFromWorkspace(ws);
    } catch (err) {
      setLoadError(formatFirestoreUiError(err, 'Could not open this community right now.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWorkspace();
  }, [uid, communityId]);

  const isVerifierRole = data?.mySteward?.status === 'active';
  const isFieldAgent = isVerifierRole && data?.mySteward?.role === 'field_agent';
  const isGovSteward = isVerifierRole && !isFieldAgent;
  const canVerifyRecords = isGovSteward || isFieldAgent;

  useEffect(() => {
    if (data && initialTab === 'steward_tools' && canVerifyRecords) {
      setActiveTab('steward_tools');
    } else if (data && activeTab === 'steward_tools' && !canVerifyRecords) {
      setActiveTab('overview');
    } else if (data && initialTab && initialTab !== 'steward_tools') {
      setActiveTab(initialTab);
    }
  }, [data?.mySteward?.status, data?.mySteward?.role, canVerifyRecords, initialTab]);

  const showSuccess = (msg: string) => {
    setActionError(null);
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 6000);
  };

  const refreshAll = async (successMsg?: string) => {
    await loadWorkspace();
    await onChanged();
    if (successMsg) showSuccess(successMsg);
  };

  const activeStewards = useMemo(
    () => (data?.stewards || []).filter((s) => s.status === 'active'),
    [data?.stewards],
  );

  const govStewards = useMemo(
    () => activeStewards.filter((s) => s.role !== 'field_agent'),
    [activeStewards],
  );

  const approvedFieldAgents = useMemo(
    () => activeStewards.filter((s) => s.role === 'field_agent'),
    [activeStewards],
  );

  const stewardUidSet = useMemo(
    () => new Set(activeStewards.map((s) => s.personUid)),
    [activeStewards],
  );

  const memberNameByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of data?.memberships || []) {
      map.set(m.personUid, m.personDisplayName);
    }
    for (const s of data?.stewards || []) {
      map.set(s.personUid, s.personDisplayName);
    }
    return map;
  }, [data?.memberships, data?.stewards]);

  const groupCoverage = useMemo(() => {
    const counts: Record<CommunityStewardGroup, number> = {
      elders: 0,
      women: 0,
      youth: 0,
      general: 0,
    };
    for (const s of govStewards) {
      const grp = s.stewardGroup || 'general';
      counts[grp] = (counts[grp] || 0) + 1;
    }
    const missingEncouraged = (['elders', 'women', 'youth'] as const).filter((g) => counts[g] === 0);
    return { counts, missingEncouraged };
  }, [govStewards]);

  const pendingJoinRequests = useMemo(
    () => (data?.memberships || []).filter((m) => m.status === 'pending'),
    [data?.memberships],
  );

  const confirmedMembers = useMemo(
    () => (data?.memberships || []).filter((m) => m.status === 'confirmed'),
    [data?.memberships],
  );

  const nonStewardConfirmedMembers = useMemo(
    () => confirmedMembers.filter((m) => !stewardUidSet.has(m.personUid)),
    [confirmedMembers, stewardUidSet],
  );

  const pendingDualActions = useMemo(
    () => (data?.actions || []).filter((a) => a.status === 'proposed' || a.status === 'approved'),
    [data?.actions],
  );

  const pendingVerifications = useMemo(
    () => (data?.verifications || []).filter((v) => v.tier !== 'verified'),
    [data?.verifications],
  );

  const listedDirectoryEntries = useMemo(
    () => (data?.directoryEntries || []).filter((entry) => entry.listed),
    [data?.directoryEntries],
  );

  const hiddenOrgEntries = useMemo(
    () =>
      (data?.directoryEntries || []).filter(
        (entry) => !entry.listed && entry.entryKind !== 'person',
      ),
    [data?.directoryEntries],
  );

  const filteredListedDirectoryEntries = useMemo(() => {
    const q = dirSearchText.trim().toLowerCase();
    return listedDirectoryEntries.filter((entry) => {
      if (dirKindFilter !== 'all' && entry.entryKind !== dirKindFilter) return false;
      if (!q) return true;
      const lf = entry.listingFields;
      const visibleParts: string[] = [];
      if (lf.showDisplayName && entry.displayName) visibleParts.push(entry.displayName);
      if (lf.showSkills && entry.skills) visibleParts.push(entry.skills);
      if (lf.showRoleOrCraft && entry.roleOrCraft) visibleParts.push(entry.roleOrCraft);
      if (lf.showContactNote && entry.contactNote) visibleParts.push(entry.contactNote);
      if (lf.showLocality && entry.locality) visibleParts.push(entry.locality);
      if (lf.showHeritageOrigin && entry.heritageOrigin) visibleParts.push(entry.heritageOrigin);
      if (lf.showLanguages && entry.languages.length > 0) visibleParts.push(entry.languages.join(' '));
      if (lf.showBio && entry.bio) visibleParts.push(entry.bio);
      if (lf.showMemberType && entry.memberTypeLabel) {
        visibleParts.push(entry.memberTypeLabel === 'extended' ? 'extended member' : 'resident');
      }
      return visibleParts.join(' ').toLowerCase().includes(q);
    });
  }, [listedDirectoryEntries, dirKindFilter, dirSearchText]);

  const pendingNotices = useMemo(
    () =>
      (data?.notices || []).filter(
        (n) =>
          n.status !== 'draft' &&
          n.moderationState !== 'removed' &&
          (n.reportCount > 0 || n.moderationState === 'pending' || n.moderationState === 'flagged'),
      ),
    [data?.notices],
  );

  const activeDisputes = useMemo(
    () =>
      (data?.disputes || []).filter(
        (d) => d.status === 'open' || d.status === 'contested' || d.status === 'under_review',
      ),
    [data?.disputes],
  );

  const disputedRecordIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of data?.disputes || []) {
      if (
        d.status === 'open' ||
        d.status === 'contested' ||
        d.status === 'under_review' ||
        d.outcome === 'remains_contested' ||
        d.outcome === 'dual_accounts_published'
      ) {
        if (d.targetRecordId) ids.add(d.targetRecordId);
      }
    }
    return ids;
  }, [data?.disputes]);

  const filteredLogActions = useMemo(() => {
    const list = data?.actions || [];
    if (logFilter === 'all') return list;
    if (logFilter === 'proposed') return list.filter((a) => a.status === 'proposed' || a.status === 'approved');
    return list.filter((a) => a.status === logFilter);
  }, [data?.actions, logFilter]);

  const formingSingleStewardMode =
    data?.community.status === 'forming' && (data?.community.stewardCount ?? 1) < 2;

  const openDisputeFlagFor = (target: DisputePrefillTarget) => {
    setFocusDisputeId(null);
    setDisputePrefill(target);
    setActiveTab('disputes');
  };

  const openExistingDisputeForRecord = (recordId: string) => {
    const match = (data?.disputes || []).find((d) => d.targetRecordId === recordId);
    setDisputePrefill(null);
    setFocusDisputeId(match ? match.id : null);
    setActiveTab('disputes');
  };

  // Handlers
  const handleApproveJoin = async (member: CommunityMembership) => {
    if (!data) return;
    setBusyKey(`join_${member.personUid}`);
    setActionError(null);
    try {
      if (formingSingleStewardMode) {
        await executeFormingSingleStewardActionFs(uid, communityId, {
          actionType: 'confirm_member',
          targetUid: member.personUid,
          rulesClause: 'Founding steward membership review',
        });
        await refreshAll(`${member.personDisplayName} is now a confirmed member.`);
      } else {
        const existingProposal = pendingDualActions.find(
          (a) => a.actionType === 'confirm_member' && a.targetId === member.personUid,
        );
        if (existingProposal && !existingProposal.approverStewardUids.includes(uid)) {
          await approveAndExecuteStewardActionFs(uid, communityId, existingProposal.id);
          await refreshAll(`${member.personDisplayName} is now a confirmed member (two stewards agreed).`);
        } else if (existingProposal) {
          showSuccess(`Approval for ${member.personDisplayName} is already waiting for another steward.`);
        } else {
          await proposeStewardActionFs(uid, communityId, {
            actionType: 'confirm_member',
            targetCollection: 'memberships',
            targetId: member.personUid,
            summary: `Approve ${member.personDisplayName} as ${member.memberType === 'extended' ? 'extended member' : 'resident'}`,
            rulesClause: 'Member admission approval',
            proposedData: { targetName: member.personDisplayName },
          });
          await refreshAll(
            `Proposed confirming ${member.personDisplayName}. Waiting for a second steward to agree.`,
          );
        }
      }
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not approve join request.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleVouchMember = async (member: CommunityMembership) => {
    setBusyKey(`vouch_${member.personUid}`);
    setActionError(null);
    try {
      await vouchForPendingMemberFs(uid, communityId, member.personUid);
      const nextCount = member.vouchers.length + 1;
      await refreshAll(
        nextCount >= 2 && member.verificationTier !== 'verified'
          ? `You vouched for ${member.personDisplayName}. Their membership is now Community-confirmed.`
          : `You vouched for ${member.personDisplayName} (${nextCount} of 2 vouches needed for Community-confirmed).`,
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not record your vouch.'));
    } finally {
      setBusyKey(null);
    }
  };

  const openVerifyModal = (target: {
    targetCollection: 'memberships' | 'verifications';
    targetId: string;
    title: string;
    currentTier: CommunityVerificationTier;
    vouchCount: number;
  }) => {
    setVerifyTarget(target);
    setVerifyNote('');
    setVerifyError(null);
  };

  const handleSubmitVerifyWithNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget) return;
    const cleanNote = verifyNote.trim();
    if (cleanNote.length < 3) {
      setVerifyError('Please enter an evidence note (at least 3 characters) explaining how you confirmed this.');
      return;
    }
    setBusyKey(`verify_${verifyTarget.targetCollection}_${verifyTarget.targetId}`);
    setVerifyError(null);
    setActionError(null);
    try {
      await verifyWithEvidenceNoteFs(uid, communityId, {
        targetCollection: verifyTarget.targetCollection,
        targetId: verifyTarget.targetId,
        evidenceNote: cleanNote,
      });
      const verifiedTitle = verifyTarget.title;
      setVerifyTarget(null);
      setVerifyNote('');
      await refreshAll(`${verifiedTitle} is now marked Verified with your evidence note.`);
    } catch (err) {
      setVerifyError(formatFirestoreUiError(err, 'Could not complete verification.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleAgreeAction = async (action: CommunityStewardAction) => {
    setBusyKey(`agree_${action.id}`);
    setActionError(null);
    try {
      await approveAndExecuteStewardActionFs(uid, communityId, action.id);
      await refreshAll(`Agreed and completed: ${action.summary}`);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not complete this steward action.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectAction = async (action: CommunityStewardAction) => {
    setBusyKey(`reject_${action.id}`);
    setActionError(null);
    try {
      await rejectStewardActionFs(uid, communityId, action.id);
      await refreshAll(`Declined proposal: ${action.summary}`);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not decline this proposal.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleChangeMyGroup = async (nextGroup: CommunityStewardGroup) => {
    setBusyKey('my_group');
    setActionError(null);
    try {
      await updateMyStewardGroupFs(uid, communityId, nextGroup);
      await refreshAll(`Updated your steward group to ${GROUP_LABELS[nextGroup]}.`);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not update your steward group.'));
    } finally {
      setBusyKey(null);
    }
  };

  const openAppointModal = () => {
    const firstEligible = nonStewardConfirmedMembers[0];
    setAppointMemberUid(firstEligible?.personUid || '');
    setAppointRole('steward');
    const suggestedGroup = groupCoverage.missingEncouraged[0] || 'general';
    setAppointGroup(suggestedGroup);
    setAppointClause('Community steward balance & shared leadership');
    setShowAppointModal(true);
  };

  const handleSubmitAppoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appointMemberUid) return;
    const targetName = memberNameByUid.get(appointMemberUid) || 'Member';
    const roleLabel =
      appointRole === 'field_agent'
        ? 'approved field agent'
        : appointRole === 'elder_advisor'
          ? 'elder advisor'
          : 'steward';
    setBusyKey('appoint');
    setActionError(null);
    try {
      if (formingSingleStewardMode) {
        await executeFormingSingleStewardActionFs(uid, communityId, {
          actionType: 'appoint_steward',
          targetUid: appointMemberUid,
          role: appointRole,
          stewardGroup: appointGroup,
          rulesClause: appointClause,
        });
        setShowAppointModal(false);
        await refreshAll(
          appointRole === 'field_agent'
            ? `${targetName} is now an approved field agent who can verify records with an evidence note.`
            : `${targetName} is now a steward (${GROUP_LABELS[appointGroup]}). Sensitive actions now require two stewards to agree.`,
        );
      } else {
        await proposeStewardActionFs(uid, communityId, {
          actionType: 'appoint_steward',
          targetCollection: 'stewards',
          targetId: appointMemberUid,
          summary: `Appoint ${targetName} as ${roleLabel} (${GROUP_LABELS[appointGroup]})`,
          rulesClause: appointClause,
          proposedData: {
            role: appointRole,
            stewardGroup: appointGroup,
            targetName,
          },
        });
        setShowAppointModal(false);
        await refreshAll(`Proposed appointing ${targetName} as ${roleLabel}. Waiting for a second steward to agree.`);
      }
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not appoint role.'));
    } finally {
      setBusyKey(null);
    }
  };

  const openRulesEditModal = () => {
    if (!data) return;
    setEditRulesText(data.community.rulesText);
    setEditDescription(data.community.description);
    setEditRulesSummary('');
    setShowRulesModal(true);
  };

  const handleSubmitRulesProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    const cleanRules = editRulesText.trim();
    if (!cleanRules) {
      setActionError('Published rules text cannot be empty.');
      return;
    }

    setBusyKey('rules_propose');
    setActionError(null);
    try {
      await proposeStewardActionFs(uid, communityId, {
        actionType: 'update_rules',
        targetCollection: 'communities',
        targetId: communityId,
        summary:
          editRulesSummary.trim() || 'Update published community rules and charter',
        rulesClause: 'Published community rules amendment',
        proposedData: {
          rulesText: cleanRules,
          description: editDescription.trim(),
        },
      });
      setShowRulesModal(false);
      setActiveTab('steward_tools');
      await refreshAll(
        'Rules update proposed. A second steward must agree before the published rules change.',
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not propose rules update.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitRemoveMemberOrSteward = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!removeKind || !removeTargetUid) return;
    const targetName = memberNameByUid.get(removeTargetUid) || 'Member';
    const cleanReason = removeReason.trim();
    if (!cleanReason) {
      setActionError('Please enter a short reason for this sensitive action.');
      return;
    }
    setBusyKey('remove_sensitive');
    setActionError(null);
    try {
      await proposeStewardActionFs(uid, communityId, {
        actionType: removeKind === 'steward' ? 'remove_steward' : 'remove_member',
        targetCollection: removeKind === 'steward' ? 'stewards' : 'memberships',
        targetId: removeTargetUid,
        summary:
          removeKind === 'steward'
            ? `Remove steward role from ${targetName}: ${cleanReason}`
            : `Remove ${targetName} from community: ${cleanReason}`,
        rulesClause:
          removeKind === 'steward' ? 'Steward removal under community rules' : 'Member removal under community rules',
        proposedData: {
          targetName,
          reason: cleanReason,
        },
      });
      setRemoveKind(null);
      setRemoveTargetUid('');
      setRemoveReason('');
      await refreshAll(
        `Sensitive action proposed for ${targetName}. Two stewards must agree before it takes effect.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not submit proposal.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleProposeActivateCommunity = async () => {
    if (!data) return;
    setBusyKey('activate');
    setActionError(null);
    try {
      await proposeStewardActionFs(uid, communityId, {
        actionType: 'activate_community',
        targetCollection: 'communities',
        targetId: communityId,
        summary: `Activate ${data.community.name} (threshold of ${data.community.activationThreshold} confirmed members reached)`,
        rulesClause: 'Community activation threshold',
      });
      await refreshAll(
        'Activation proposed. When a second steward agrees, the community will move from Forming to Active.',
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not propose activation.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitStepDown = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('step_down');
    setActionError(null);
    try {
      await stepDownAsStewardFs(uid, communityId, stepDownReason);
      setShowStepDownModal(false);
      setStepDownReason('');
      setActiveTab('overview');
      await refreshAll('You have stepped down as steward. The action has been logged.');
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not step down right now.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimNote.trim()) return;
    setBusyKey('claim');
    setActionError(null);
    try {
      await submitCommunityVerificationFs(uid, communityId, {
        recordType: claimType,
        evidenceNote: claimNote.trim(),
      });
      setShowClaimModal(false);
      setClaimNote('');
      await refreshAll('Submitted to the community record queue.');
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not submit record note.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCommunityConfirmVerification = async (verif: CommunityVerification) => {
    setBusyKey(`confirm_verif_${verif.id}`);
    setActionError(null);
    try {
      await communityConfirmVerificationFs(uid, communityId, verif.id);
      const nextCount = verif.confirmedByUids.length + 1;
      await refreshAll(
        nextCount >= 2
          ? 'Added your vouch. This record is now Community-confirmed.'
          : `Added your vouch (${nextCount} of 2 vouches needed for Community-confirmed).`,
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not record your vouch.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveDirectoryEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('save_directory');
    setActionError(null);
    try {
      const langs = dirLanguagesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await saveMyCommunityDirectoryEntryFs(uid, communityId, {
        entryKind: 'person',
        listed: dirListed,
        listingFields: dirFields,
        displayName: dirDisplayName,
        skills: dirSkills,
        roleOrCraft: dirRoleOrCraft,
        locality: dirLocality,
        heritageOrigin: dirHeritageOrigin,
        bio: dirBio,
        languages: langs,
        contactNote: dirContactNote,
      });
      setShowDirectoryEditor(false);
      await refreshAll(
        dirListed
          ? 'Your directory preferences and opt-in fields were saved.'
          : 'Your listing is currently hidden from the community directory.',
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not save your directory settings.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleHideMyDirectoryListing = async () => {
    setBusyKey('hide_my_dir');
    setActionError(null);
    try {
      await hideMyCommunityDirectoryListingFs(uid, communityId);
      setShowDirectoryEditor(false);
      await refreshAll('Your directory listing was hidden immediately.');
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not hide your directory listing.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleWithdrawMyDirectoryListing = async () => {
    setBusyKey('withdraw_my_dir');
    setActionError(null);
    try {
      await withdrawMyCommunityDirectoryListingFs(uid, communityId);
      setShowDirectoryEditor(false);
      await refreshAll('Your directory listing was withdrawn completely.');
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not withdraw your directory listing.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateOrgOrEnterprise = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('create_org_entry');
    setActionError(null);
    try {
      await createStewardDirectoryOrgFs(uid, communityId, {
        entryKind: orgKind,
        listed: orgListed,
        listingFields: {
          showDisplayName: true,
          showMemberType: false,
          showSkills: Boolean(orgSkills.trim()),
          showRoleOrCraft: Boolean(orgRoleOrCraft.trim()),
          showLocality: Boolean(orgLocality.trim()),
          showHeritageOrigin: false,
          showBio: Boolean(orgBio.trim()),
          showLanguages: false,
          showContactNote: Boolean(orgContactNote.trim()),
        },
        displayName: orgDisplayName,
        skills: orgSkills,
        roleOrCraft: orgRoleOrCraft,
        locality: orgLocality,
        heritageOrigin: '',
        bio: orgBio,
        languages: [],
        contactNote: orgContactNote,
        verificationTier: orgTier,
        evidenceNote: orgEvidenceNote,
      });
      const addedName = orgDisplayName.trim();
      setOrgDisplayName('');
      setOrgSkills('');
      setOrgRoleOrCraft('');
      setOrgLocality('');
      setOrgBio('');
      setOrgContactNote('');
      setOrgTier('self-reported');
      setOrgEvidenceNote('');
      setOrgListed(true);
      setShowOrgForm(false);
      await refreshAll(`Added ${orgKind} "${addedName}" to the community register.`);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not add organisation or enterprise.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleOrgVisibility = async (entry: CommunityDirectoryEntry, nextListed: boolean) => {
    setBusyKey(`org_vis_${entry.id}`);
    setActionError(null);
    try {
      await toggleStewardOrgVisibilityFs(uid, communityId, entry.id, nextListed);
      await refreshAll(
        nextListed
          ? `Restored "${entry.displayName || 'Listing'}" to the community register.`
          : `Hid "${entry.displayName || 'Listing'}" from the community register immediately.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not update listing visibility.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveOrgTier = async (e: React.FormEvent, entry: CommunityDirectoryEntry) => {
    e.preventDefault();
    setBusyKey(`org_tier_${entry.id}`);
    setActionError(null);
    try {
      await updateStewardOrgVerificationFs(
        uid,
        communityId,
        entry.id,
        editingOrgTierValue,
        editingOrgTierNote,
      );
      setEditingOrgTierId(null);
      setEditingOrgTierNote('');
      await refreshAll(
        `Updated verification tier for "${entry.displayName || 'Listing'}" to ${TIER_LABELS[editingOrgTierValue]}.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not update verification tier.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleWithdrawOrgEntry = async (entry: CommunityDirectoryEntry) => {
    setBusyKey(`org_withdraw_${entry.id}`);
    setActionError(null);
    try {
      await withdrawStewardOrgEntryFs(uid, communityId, entry.id);
      if (editingOrgTierId === entry.id) {
        setEditingOrgTierId(null);
      }
      await refreshAll(`Withdrew "${entry.displayName || 'Listing'}" from the community register.`);
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not withdraw listing.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitModerateNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moderateTarget) return;
    setBusyKey(`mod_notice_${moderateTarget.id}`);
    setActionError(null);
    try {
      const targetDecision: 'approved' | 'flagged' | 'removed' =
        moderateDecision === 'removed' || moderateDecision === 'flagged'
          ? moderateDecision
          : 'approved';
      await stewardModerateNoticeFs(uid, communityId, moderateTarget.id, {
        decision: targetDecision,
        rulesClause: moderateClause,
        reasonNote: moderateNote,
      });
      const title = moderateTarget.title;
      setModerateTarget(null);
      setModerateNote('');
      await refreshAll(
        targetDecision === 'removed'
          ? `Removed "${title}" under community rules and logged the action for all stewards.`
          : `Updated notice "${title}" and logged the review for all stewards.`,
      );
    } catch (err) {
      setActionError(formatFirestoreUiError(err, 'Could not complete notice moderation.'));
    } finally {
      setBusyKey(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-8">
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Loading community workspace…
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-8 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-[#05224C]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to My Communities</span>
        </button>
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
          <AlertCircle className="w-7 h-7 text-red-600 mx-auto" />
          <p className="text-sm font-semibold text-red-900">{loadError || 'Community unavailable.'}</p>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="min-h-11 rounded-xl bg-[#05224C] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  const { community, myMembership, mySteward, counters, vouchAnomalies } = data;
  const totalConfirmedCount =
    counters !== null
      ? counters.residentConfirmedCount + counters.extendedConfirmedCount
      : confirmedMembers.length;
  const queueTotalCount = isGovSteward
    ? pendingJoinRequests.length +
      pendingDualActions.length +
      pendingVerifications.length +
      pendingNotices.length +
      vouchAnomalies.length
    : pendingJoinRequests.length + pendingVerifications.length;
  const pendingRulesAction = pendingDualActions.find((a) => a.actionType === 'update_rules');
  const progressPct = Math.max(
    0,
    Math.min(100, community.activationProgressPercent ?? (community.status === 'active' ? 100 : 0)),
  );
  const bothGroupCountsVisible =
    community.status === 'active' &&
    community.residentDisplayCount !== null &&
    community.extendedDisplayCount !== null;

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5">
      {/* Top Bar */}
      <div className="space-y-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-11 items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#05224C] transition"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to all communities</span>
        </button>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-2xs space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <h1 className="text-xl sm:text-2xl font-bold text-[#05224C] leading-tight">
                {community.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600">
                {[community.village, community.district, community.region, community.country]
                  .filter(Boolean)
                  .join(', ')}{' '}
                · {community.status === 'active' ? 'Active community' : 'Forming'}
              </p>
              <p className="text-xs text-slate-600">
                Your membership:{' '}
                <span className="font-semibold text-slate-900">
                  {myMembership.memberType === 'extended' ? 'Extended member' : 'Resident'}
                </span>
                {canVerifyRecords && mySteward && (
                  <>
                    {' '}
                    ·{' '}
                    <span className="font-semibold text-[#05224C]">
                      {formatVerifierRoleLabel(mySteward.role)}
                      {!isFieldAgent ? ` (${GROUP_LABELS[mySteward.stewardGroup || 'general']})` : ''}
                    </span>
                  </>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {community.status === 'forming' ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>
                    Directory, notice board &amp; counts locked until {community.activationThreshold} members ({progressPct}%)
                  </span>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Active — Directory &amp; Notice Board unlocked</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Feedback & Errors */}
      {feedback && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{feedback}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs sm:text-sm flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{actionError}</span>
        </div>
      )}

      {/* Workspace Tabs */}
      <div
        role="tablist"
        aria-label="Community sections"
        className="flex flex-wrap gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          onClick={() => setActiveTab('overview')}
          className={`min-h-11 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            activeTab === 'overview'
              ? 'bg-[#05224C] text-white border-[#05224C]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4 shrink-0" />
          <span>Overview ({govStewards.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'profile'}
          onClick={() => setActiveTab('profile')}
          className={`min-h-11 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            activeTab === 'profile'
              ? 'bg-[#05224C] text-white border-[#05224C]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Landmark className="w-4 h-4 shrink-0" />
          <span>Profile</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'heritage_map'}
          onClick={() => setActiveTab('heritage_map')}
          className={`min-h-11 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            activeTab === 'heritage_map'
              ? 'bg-[#05224C] text-white border-[#05224C]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Globe2 className="w-4 h-4 shrink-0" />
          <span>Heritage Map ({data.heritageLinks.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'directory'}
          onClick={() => setActiveTab('directory')}
          className={`min-h-11 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            activeTab === 'directory'
              ? 'bg-[#05224C] text-white border-[#05224C]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          {community.status === 'forming' ? (
            <Lock className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <FileText className="w-4 h-4 shrink-0" />
          )}
          <span>Directory &amp; Register</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'notices'}
          onClick={() => setActiveTab('notices')}
          className={`min-h-11 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            activeTab === 'notices'
              ? 'bg-[#05224C] text-white border-[#05224C]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          {community.status === 'forming' ? (
            <Lock className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Megaphone className="w-4 h-4 shrink-0" />
          )}
          <span>Notice Board</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'disputes'}
          onClick={() => setActiveTab('disputes')}
          className={`min-h-11 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            activeTab === 'disputes'
              ? 'bg-[#05224C] text-white border-[#05224C]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Scale className="w-4 h-4 shrink-0" />
          <span>
            Disputes{activeDisputes.length > 0 ? ` (${activeDisputes.length})` : ''}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'rules'}
          onClick={() => setActiveTab('rules')}
          className={`min-h-11 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            activeTab === 'rules'
              ? 'bg-[#05224C] text-white border-[#05224C]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span>Rules</span>
        </button>

        {canVerifyRecords && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'steward_tools'}
            onClick={() => setActiveTab('steward_tools')}
            className={`min-h-11 px-3.5 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
              activeTab === 'steward_tools'
                ? 'bg-[#05224C] text-white border-[#05224C]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              {isGovSteward ? 'Stewards' : 'Verify'}
              {queueTotalCount > 0 ? ` (${queueTotalCount})` : ''}
            </span>
          </button>
        )}
      </div>

      {/* TAB: COMMUNITY PROFILE PAGE */}
      {activeTab === 'profile' && (
        <CommunityProfileView
          mode="member"
          community={community}
          stewards={data.stewards}
          heritageLinks={data.heritageLinks}
          verifications={data.verifications}
          pendingActions={pendingDualActions}
          publicProfile={data.publicProfile}
          uid={uid}
          isGovSteward={isGovSteward}
          isStewardOrAgent={canVerifyRecords}
          mySteward={mySteward}
          onOpenHeritageMap={() => setActiveTab('heritage_map')}
          onOpenRulesTab={() => setActiveTab('rules')}
          onOpenStewardTools={() => setActiveTab('steward_tools')}
          onVerifyHeritageLink={(target) => openVerifyModal(target)}
          onRefresh={refreshAll}
        />
      )}

      {/* TAB: COMMUNITY HERITAGE MAP */}
      {activeTab === 'heritage_map' && (
        <CommunityHeritageMap
          communityName={community.name}
          communityLocationLabel={[
            community.village,
            community.district,
            community.region,
            community.country,
          ]
            .filter(Boolean)
            .join(', ')}
          links={data.heritageLinks}
          verifications={data.verifications}
          currentUid={uid}
          communityId={communityId}
          canVerify={canVerifyRecords}
          isGovSteward={isGovSteward}
          disputedIds={disputedRecordIds}
          onFlagHeritageLink={(link) =>
            openDisputeFlagFor({
              targetRecordType: 'lineage',
              targetRecordId: link.id,
              subjectLabel: `${link.originPlaceName} (${link.originCountry})`,
            })
          }
          onOpenDisputeForRecord={openExistingDisputeForRecord}
          onRefresh={refreshAll}
          onOpenVerifyModal={(target) => openVerifyModal(target)}
        />
      )}

      {/* TAB 1: OVERVIEW & STEWARDS */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* Activation Progress & Separate Privacy-Gated Group Counts */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-1">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Activation Progress &amp; Privacy Threshold
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  A community stays Forming until confirmed, consenting members reach {community.activationThreshold} (editable by platform admin only, never below {community.minGroupSize}).
                </p>
              </div>
              <span className="text-xs sm:text-sm font-bold text-[#05224C] tabular-nums shrink-0">
                {progressPct}% toward activation
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Community activation progress"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-3 w-full rounded-sm bg-slate-200 overflow-hidden"
            >
              <div
                className="h-full bg-[#05224C] transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {community.status === 'forming' ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                <div className="space-y-1 leading-relaxed">
                  <p className="font-semibold text-slate-900">
                    Forming stage: member names, directory, notice board, and small counts are locked
                  </p>
                  <p>
                    This bar shows overall progress without exposing who has joined. When fewer than {community.minGroupSize} members have joined, progress displays at 0%. Residents and extended members stay counted separately and hidden until active and both groups reach at least {community.minGroupSize}.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-600">Confirmed Residents</p>
                    <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                      {bothGroupCountsVisible
                        ? community.residentDisplayCount
                        : `Hidden (< ${community.minGroupSize})`}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                    <p className="text-xs font-semibold text-slate-600">Confirmed Extended Members</p>
                    <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                      {bothGroupCountsVisible
                        ? community.extendedDisplayCount
                        : `Hidden (< ${community.minGroupSize})`}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-600">
                  Residents and extended members are counted separately and never merged. Both counts remain hidden unless each group has at least {community.minGroupSize} confirmed members.
                </p>
              </div>
            )}
          </section>

          {/* Steward Balance & Group Diversity */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Community Stewards &amp; Shared Leadership
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  A community needs several stewards, drawn from elders, women, and youth so decisions represent the whole community. Sensitive actions require two stewards to agree.
                </p>
              </div>
              {isGovSteward && (
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={nonStewardConfirmedMembers.length === 0}
                    onClick={openAppointModal}
                    className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition disabled:opacity-50"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Appoint steward or agent</span>
                  </button>
                </div>
              )}
            </div>

            {/* Diversity Breakdown Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {GROUP_OPTIONS.map((grp) => {
                const count = groupCoverage.counts[grp.id];
                const needsAttention = grp.id !== 'general' && count === 0;
                return (
                  <div
                    key={grp.id}
                    className={`rounded-xl border p-3 space-y-1 ${
                      needsAttention ? 'border-amber-200 bg-amber-50/50' : 'border-slate-200 bg-slate-50/60'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900">{grp.label}</p>
                    <p className="text-lg font-bold text-[#05224C] tabular-nums">
                      {count} {count === 1 ? 'steward' : 'stewards'}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {needsAttention ? 'Not yet represented' : grp.hint}
                    </p>
                  </div>
                );
              })}
            </div>

            {govStewards.length < 2 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  This community currently has only 1 steward. Two stewards are required before activating the community or making sensitive decisions like editing published rules or removing members.
                </span>
              </div>
            )}

            {govStewards.length >= 2 && groupCoverage.missingEncouraged.length > 0 && (
              <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5 text-xs text-slate-800">
                <span className="font-semibold text-[#05224C]">Encouraged balance:</span> Consider appointing stewards representing{' '}
                {groupCoverage.missingEncouraged.map((g) => GROUP_LABELS[g]).join(', ')} as more members join.
              </div>
            )}

            {/* My Steward Group Perspective Selector / Field Agent Step Down */}
            {canVerifyRecords && mySteward && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      {isFieldAgent ? 'Approved Field Agent Role' : 'Your Steward Group Perspective'}
                    </p>
                    <p className="text-[11px] text-slate-600">
                      {isFieldAgent
                        ? 'You can verify memberships and community records by adding an evidence note.'
                        : 'Choose which part of the community you represent as a steward.'}
                    </p>
                  </div>
                  {(isFieldAgent ||
                    (community.stewardCount >= 2 && (community.status !== 'active' || community.stewardCount >= 3))) && (
                    <button
                      type="button"
                      onClick={() => setShowStepDownModal(true)}
                      className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-xs font-semibold text-slate-700 shrink-0"
                    >
                      {isFieldAgent ? 'Step down as field agent' : 'Step down as steward'}
                    </button>
                  )}
                </div>
                {!isFieldAgent && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {GROUP_OPTIONS.map((grp) => {
                      const selected = (mySteward.stewardGroup || 'general') === grp.id;
                      return (
                        <button
                          key={grp.id}
                          type="button"
                          disabled={busyKey === 'my_group'}
                          onClick={() => void handleChangeMyGroup(grp.id)}
                          className={`min-h-11 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                            selected
                              ? 'bg-[#05224C] text-white border-[#05224C]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {grp.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Active Stewards List */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Active Stewards ({govStewards.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {govStewards.map((stew) => (
                  <div
                    key={stew.personUid}
                    className="rounded-xl border border-slate-200 p-3.5 bg-white flex items-start justify-between gap-2"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-sm font-bold text-slate-900">
                        {stew.personDisplayName}
                        {stew.personUid === uid ? ' (You)' : ''}
                      </p>
                      <p className="text-xs text-slate-600">
                        {formatVerifierRoleLabel(stew.role)} · Group:{' '}
                        <span className="font-semibold text-slate-800">
                          {GROUP_LABELS[stew.stewardGroup || 'general']}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Appointed {formatDateTime(stew.appointedAtIso || stew.createdAt)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {approvedFieldAgents.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Approved Field Agents ({approvedFieldAgents.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {approvedFieldAgents.map((agent) => (
                    <div
                      key={agent.personUid}
                      className="rounded-xl border border-slate-200 p-3.5 bg-slate-50/50 space-y-1"
                    >
                      <p className="text-sm font-bold text-slate-900">
                        {agent.personDisplayName}
                        {agent.personUid === uid ? ' (You)' : ''}
                      </p>
                      <p className="text-xs text-slate-600">
                        Approved field agent · Can verify records with an evidence note
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Appointed {formatDateTime(agent.appointedAtIso || agent.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Memberships & Verification Tiers */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Memberships &amp; Verification Tiers
              </h2>
              <p className="text-xs sm:text-sm text-slate-600">
                Every membership and community record shows its verification tier. You cannot vouch for yourself or vouch twice for the same person or record.
              </p>
            </div>

            {/* Plain-language Tier Guide */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1">
                <p className="font-bold text-slate-800">1. Self-reported</p>
                <p className="text-slate-600">Added by the member before community vouches reach 2.</p>
              </div>
              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 space-y-1">
                <p className="font-bold text-sky-900">2. Community-confirmed</p>
                <p className="text-slate-700">At least 2 existing confirmed members have vouched for it.</p>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-1">
                <p className="font-bold text-emerald-900">3. Verified</p>
                <p className="text-slate-700">A steward or approved field agent confirms with an evidence note.</p>
              </div>
            </div>

            {/* Your Own Membership Record */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-900">
                  Your Membership ({myMembership.personDisplayName})
                </span>
                <span className={`font-bold ${formatTierTextClass(myMembership.verificationTier)}`}>
                  {TIER_LABELS[myMembership.verificationTier]}
                </span>
              </div>
              <p className="text-xs text-slate-600">
                {myMembership.memberType === 'extended' ? 'Extended member' : 'Resident'} ·{' '}
                {formatVouchCountText(myMembership.verificationTier, myMembership.vouchers.length)}
              </p>
              {myMembership.verificationTier === 'verified' && myMembership.verificationEvidenceNote && (
                <p className="text-xs text-emerald-900 bg-white border border-emerald-200 rounded-lg p-2.5">
                  Evidence note ({formatVerifierRoleLabel(myMembership.verifiedByRole)}):{' '}
                  {myMembership.verificationEvidenceNote}
                </p>
              )}
            </div>

            {!canVerifyRecords ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                  <span>
                    {community.status === 'forming'
                      ? `The member register stays locked until ${community.activationThreshold} confirmed members join and the community becomes active. Your personal and family records stay yours.`
                      : 'Confirmed member details stay private by default. Visit the Directory & Register tab to see only the fields other members choose to share.'}
                  </span>
                </div>
                {community.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('directory')}
                    className="min-h-11 px-4 py-2 rounded-xl border border-[#05224C] text-[#05224C] hover:bg-sky-50 text-xs font-semibold shrink-0 transition"
                  >
                    Open Directory &amp; Register
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Confirmed Members ({confirmedMembers.length})
                </h3>
                <div className="space-y-2.5">
                  {confirmedMembers.map((mem) => {
                    const isSelf = mem.personUid === uid;
                    const hasVouched = mem.vouchers.includes(uid);
                    const canVouch = !isSelf && !hasVouched && mem.verificationTier !== 'verified';
                    const canVerify = canVerifyRecords && !isSelf && mem.verificationTier !== 'verified';

                    return (
                      <div
                        key={mem.personUid}
                        className="rounded-xl border border-slate-200 p-3.5 sm:p-4 bg-white flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm">
                            <span className="font-bold text-slate-900">
                              {mem.personDisplayName}
                              {isSelf ? ' (You)' : ''}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className={`font-bold ${formatTierTextClass(mem.verificationTier)}`}>
                              {TIER_LABELS[mem.verificationTier]}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            {mem.memberType === 'extended' ? 'Extended member' : 'Resident'} ·{' '}
                            {formatVouchCountText(mem.verificationTier, mem.vouchers.length)}
                          </p>
                          {mem.verificationTier === 'verified' && mem.verificationEvidenceNote && (
                            <p className="text-xs text-slate-700 bg-emerald-50/50 border border-emerald-200 rounded-lg p-2 mt-1">
                              <span className="font-semibold text-emerald-900">
                                {formatVerifierRoleLabel(mem.verifiedByRole)} note:
                              </span>{' '}
                              {mem.verificationEvidenceNote}
                              {mem.verifiedAtIso ? ` (${formatDateTime(mem.verifiedAtIso)})` : ''}
                            </p>
                          )}
                          {isSelf && mem.verificationTier !== 'verified' && (
                            <p className="text-[11px] text-slate-500">
                              Other confirmed members can vouch for you; you cannot vouch for yourself.
                            </p>
                          )}
                          {!isSelf && hasVouched && mem.verificationTier !== 'verified' && (
                            <p className="text-[11px] text-sky-800 font-medium">
                              You already vouched for this member.
                            </p>
                          )}
                          {disputedRecordIds.has(mem.personUid) && (
                            <p className="text-xs font-semibold text-amber-900 flex flex-wrap items-center gap-2 pt-0.5">
                              <span className="inline-flex items-center gap-1">
                                <SplitSquareHorizontal className="w-3.5 h-3.5" />
                                <span>Contested membership record</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => openExistingDisputeForRecord(mem.personUid)}
                                className="underline text-[#05224C] font-bold"
                              >
                                View dispute
                              </button>
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2 shrink-0">
                          {canVouch && (
                            <button
                              type="button"
                              disabled={busyKey === `vouch_${mem.personUid}`}
                              onClick={() => void handleVouchMember(mem)}
                              className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#05224C] disabled:opacity-50"
                            >
                              {busyKey === `vouch_${mem.personUid}` ? 'Saving…' : 'Vouch'}
                            </button>
                          )}
                          {canVerify && (
                            <button
                              type="button"
                              onClick={() =>
                                openVerifyModal({
                                  targetCollection: 'memberships',
                                  targetId: mem.personUid,
                                  title: mem.personDisplayName,
                                  currentTier: mem.verificationTier,
                                  vouchCount: mem.vouchers.length,
                                })
                              }
                              className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold"
                            >
                              Verify with note
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openDisputeFlagFor({
                                targetRecordType: 'membership',
                                targetRecordId: mem.personUid,
                                subjectLabel: `Membership: ${mem.personDisplayName}`,
                              })
                            }
                            className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                          >
                            <Flag className="w-3.5 h-3.5" />
                            <span>Flag</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Community Record Changes & Verifications */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Community Record Changes &amp; Suggestions
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Share lineage notes, place heritage corrections, or suggestions. Your private family tree stays private unless you choose to share.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowClaimModal(true)}
                className="min-h-11 px-4 py-2 rounded-xl border border-[#05224C] text-[#05224C] hover:bg-sky-50 text-xs sm:text-sm font-semibold shrink-0 transition"
              >
                Submit a record change
              </button>
            </div>

            {data.verifications.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-600">
                No community record changes submitted yet.
              </div>
            ) : (
              <div className="space-y-3">
                {data.verifications.map((verif) => {
                  const isOwnRecord = verif.createdByUid === uid || verif.subjectUid === uid;
                  const alreadyVouched = verif.confirmedByUids.includes(uid);
                  const canCommunityConfirm =
                    !isOwnRecord && verif.tier !== 'verified' && !alreadyVouched;
                  const canVerify = canVerifyRecords && !isOwnRecord && verif.tier !== 'verified';
                  const verifierName = verif.verifiedByUid
                    ? memberNameByUid.get(verif.verifiedByUid)
                    : '';

                  return (
                    <div
                      key={verif.id}
                      className="rounded-xl border border-slate-200 p-4 bg-white flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-slate-900">
                            {VERIFICATION_TYPE_LABELS[verif.recordType]}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span className={`font-bold ${formatTierTextClass(verif.tier)}`}>
                            {TIER_LABELS[verif.tier]}
                          </span>
                        </div>
                        <p className="text-xs sm:text-sm text-slate-800 leading-relaxed">
                          {verif.evidenceNote}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatVouchCountText(verif.tier, verif.confirmedByUids.length)} · Submitted{' '}
                          {formatDateTime(verif.createdAt)}
                        </p>
                        {verif.tier === 'verified' && (
                          <p className="text-[11px] text-emerald-800 font-medium">
                            Verified by {formatVerifierRoleLabel(verif.verifiedByRole)}
                            {verifierName ? ` (${verifierName})` : ''}
                            {verif.verifiedAtIso ? ` · ${formatDateTime(verif.verifiedAtIso)}` : ''}
                          </p>
                        )}
                        {isOwnRecord && verif.tier !== 'verified' && (
                          <p className="text-[11px] text-slate-500">
                            Your submission (cannot vouch for or verify your own record).
                          </p>
                        )}
                        {!isOwnRecord && alreadyVouched && verif.tier !== 'verified' && (
                          <p className="text-[11px] text-sky-800 font-medium">
                            You already vouched for this record.
                          </p>
                        )}
                        {disputedRecordIds.has(verif.id) && (
                          <p className="text-xs font-semibold text-amber-900 flex flex-wrap items-center gap-2 pt-0.5">
                            <span className="inline-flex items-center gap-1">
                              <SplitSquareHorizontal className="w-3.5 h-3.5" />
                              <span>Contested — alternative accounts recorded</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => openExistingDisputeForRecord(verif.id)}
                              className="underline text-[#05224C] font-bold"
                            >
                              View dispute
                            </button>
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        {canCommunityConfirm && (
                          <button
                            type="button"
                            disabled={busyKey === `confirm_verif_${verif.id}`}
                            onClick={() => void handleCommunityConfirmVerification(verif)}
                            className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] disabled:opacity-50"
                          >
                            {busyKey === `confirm_verif_${verif.id}` ? 'Saving…' : 'Vouch'}
                          </button>
                        )}
                        {canVerify && (
                          <button
                            type="button"
                            onClick={() =>
                              openVerifyModal({
                                targetCollection: 'verifications',
                                targetId: verif.id,
                                title: VERIFICATION_TYPE_LABELS[verif.recordType],
                                currentTier: verif.tier,
                                vouchCount: verif.confirmedByUids.length,
                              })
                            }
                            className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold"
                          >
                            Verify with note
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openDisputeFlagFor({
                              targetRecordType: verif.recordType === 'lineage' ? 'lineage' : 'verification',
                              targetRecordId: verif.id,
                              subjectLabel: `${VERIFICATION_TYPE_LABELS[verif.recordType]}: ${verif.evidenceNote.slice(0, 60)}`,
                            })
                          }
                          className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          <span>Flag / Dispute</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: COMMUNITY DIRECTORY & MEMBER REGISTER (LOCKED UNTIL ACTIVE) */}
      {activeTab === 'directory' && (
        <div className="space-y-5">
          {community.status === 'forming' ? (
            <section className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-2xs text-center space-y-4">
              <div className="w-12 h-12 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center mx-auto">
                <Lock className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-lg mx-auto">
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Directory &amp; Member Register Locked Until Activation
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  The community directory stays locked while this community is Forming. It unlocks once {community.activationThreshold} confirmed, consenting members join and at least 2 stewards confirm activation.
                </p>
              </div>
              <div className="max-w-md mx-auto space-y-1.5 text-left">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-700">Activation progress</span>
                  <span className="font-bold text-[#05224C] tabular-nums">{progressPct}%</span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Community activation progress"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2.5 w-full rounded-sm bg-slate-200 overflow-hidden"
                >
                  <div className="h-full bg-[#05224C] transition-all" style={{ width: `${progressPct}%` }} />
                </div>
              </div>
            </section>
          ) : (
            <>
              {/* Personal Opt-in Field-by-Field Listing Settings */}
              <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h2 className="text-base sm:text-lg font-bold text-slate-900">
                      Your Opt-in Register Listing
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-600">
                      Listing is opt-in, field by field. Everything is off by default, your personal and family tree records stay private, and you can hide or withdraw your listing instantly.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {dirListed && (
                      <button
                        type="button"
                        disabled={busyKey === 'hide_my_dir'}
                        onClick={() => void handleHideMyDirectoryListing()}
                        className="min-h-11 px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                      >
                        <EyeOff className="w-4 h-4 shrink-0" />
                        <span>{busyKey === 'hide_my_dir' ? 'Hiding…' : 'Hide instantly'}</span>
                      </button>
                    )}
                    {data.myDirectoryEntry && (
                      <button
                        type="button"
                        disabled={busyKey === 'withdraw_my_dir'}
                        onClick={() => void handleWithdrawMyDirectoryListing()}
                        className="min-h-11 px-4 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>{busyKey === 'withdraw_my_dir' ? 'Withdrawing…' : 'Withdraw listing'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowDirectoryEditor((prev) => !prev)}
                      className="min-h-11 px-4 py-2 rounded-xl border border-[#05224C] text-[#05224C] hover:bg-sky-50 text-xs sm:text-sm font-semibold transition"
                    >
                      {showDirectoryEditor
                        ? 'Close editor'
                        : data.myDirectoryEntry
                          ? 'Edit opt-in fields'
                          : 'Opt in to register'}
                    </button>
                  </div>
                </div>

                {!showDirectoryEditor && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                    {dirListed ? (
                      <p>
                        <span className="font-bold text-emerald-800">Listed:</span> Confirmed members of {community.name} can see only the fields you chose to share.
                      </p>
                    ) : data.myDirectoryEntry ? (
                      <p>
                        <span className="font-bold text-slate-900">Hidden:</span> Your saved preferences are paused and hidden from other members. Tap Edit opt-in fields to show them again, or Withdraw listing to remove them.
                      </p>
                    ) : (
                      <p>
                        <span className="font-bold text-slate-900">Not listed:</span> None of your information is listed in the member register unless you opt in field by field.
                      </p>
                    )}
                  </div>
                )}

                {showDirectoryEditor && (
                  <form onSubmit={handleSaveDirectoryEntry} className="space-y-4 pt-2 border-t border-slate-100">
                    <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer min-h-11">
                      <input
                        type="checkbox"
                        checked={dirListed}
                        onChange={(e) => setDirListed(e.target.checked)}
                        className="mt-0.5 w-5 h-5 accent-[#05224C] shrink-0"
                      />
                      <div className="text-xs sm:text-sm">
                        <span className="font-bold text-slate-900 block">
                          Show my opted-in fields in the {community.name} directory
                        </span>
                        <span className="text-slate-600 text-xs">
                          Visible only to confirmed members of this community. Turn off anytime or tap Hide instantly.
                        </span>
                      </div>
                    </label>

                    <div className="space-y-3">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Core register fields (all off by default)
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                            <input
                              type="checkbox"
                              checked={dirFields.showDisplayName}
                              onChange={(e) =>
                                setDirFields((prev) => ({ ...prev, showDisplayName: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#05224C]"
                            />
                            <span>Display name</span>
                          </label>
                          {dirFields.showDisplayName && (
                            <input
                              type="text"
                              maxLength={120}
                              value={dirDisplayName}
                              onChange={(e) => setDirDisplayName(e.target.value)}
                              placeholder="Name shown in register"
                              className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                            />
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                            <input
                              type="checkbox"
                              checked={dirFields.showSkills}
                              onChange={(e) =>
                                setDirFields((prev) => ({ ...prev, showSkills: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#05224C]"
                            />
                            <span>Skills</span>
                          </label>
                          {dirFields.showSkills && (
                            <input
                              type="text"
                              maxLength={240}
                              value={dirSkills}
                              onChange={(e) => setDirSkills(e.target.value)}
                              placeholder="e.g. Tailoring, Farming, Solar repair"
                              className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                            />
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                            <input
                              type="checkbox"
                              checked={dirFields.showRoleOrCraft}
                              onChange={(e) =>
                                setDirFields((prev) => ({ ...prev, showRoleOrCraft: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#05224C]"
                            />
                            <span>Role in the community</span>
                          </label>
                          {dirFields.showRoleOrCraft && (
                            <input
                              type="text"
                              maxLength={120}
                              value={dirRoleOrCraft}
                              onChange={(e) => setDirRoleOrCraft(e.target.value)}
                              placeholder="e.g. Youth mentor, Health volunteer, Elder"
                              className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                            />
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                            <input
                              type="checkbox"
                              checked={dirFields.showContactNote}
                              onChange={(e) =>
                                setDirFields((prev) => ({ ...prev, showContactNote: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#05224C]"
                            />
                            <span>Contact preference</span>
                          </label>
                          {dirFields.showContactNote && (
                            <input
                              type="text"
                              maxLength={200}
                              value={dirContactNote}
                              onChange={(e) => setDirContactNote(e.target.value)}
                              placeholder="e.g. Reach me at village meetings or via elder council"
                              className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                            />
                          )}
                        </div>
                      </div>

                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500 pt-2">
                        Additional optional details (all off by default)
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                            <input
                              type="checkbox"
                              checked={dirFields.showMemberType}
                              onChange={(e) =>
                                setDirFields((prev) => ({ ...prev, showMemberType: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#05224C]"
                            />
                            <span>Resident / extended connection</span>
                          </label>
                          {dirFields.showMemberType && (
                            <p className="text-xs text-slate-600">
                              Will show: {myMembership.memberType === 'extended' ? 'Extended member' : 'Resident'}
                            </p>
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                            <input
                              type="checkbox"
                              checked={dirFields.showLocality}
                              onChange={(e) =>
                                setDirFields((prev) => ({ ...prev, showLocality: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#05224C]"
                            />
                            <span>City / area</span>
                          </label>
                          {dirFields.showLocality && (
                            <input
                              type="text"
                              maxLength={120}
                              value={dirLocality}
                              onChange={(e) => setDirLocality(e.target.value)}
                              placeholder="e.g. Umuahia or Lagos"
                              className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                            />
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                            <input
                              type="checkbox"
                              checked={dirFields.showHeritageOrigin}
                              onChange={(e) =>
                                setDirFields((prev) => ({ ...prev, showHeritageOrigin: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#05224C]"
                            />
                            <span>Family compound / kindred</span>
                          </label>
                          {dirFields.showHeritageOrigin && (
                            <input
                              type="text"
                              maxLength={160}
                              value={dirHeritageOrigin}
                              onChange={(e) => setDirHeritageOrigin(e.target.value)}
                              placeholder="e.g. Umueze compound"
                              className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                            />
                          )}
                        </div>

                        <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                            <input
                              type="checkbox"
                              checked={dirFields.showLanguages}
                              onChange={(e) =>
                                setDirFields((prev) => ({ ...prev, showLanguages: e.target.checked }))
                              }
                              className="w-4 h-4 accent-[#05224C]"
                            />
                            <span>Languages</span>
                          </label>
                          {dirFields.showLanguages && (
                            <input
                              type="text"
                              maxLength={200}
                              value={dirLanguagesText}
                              onChange={(e) => setDirLanguagesText(e.target.value)}
                              placeholder="e.g. Igbo, English"
                              className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                            />
                          )}
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                        <label className="flex items-center gap-2.5 text-xs font-bold text-slate-900 cursor-pointer min-h-9">
                          <input
                            type="checkbox"
                            checked={dirFields.showBio}
                            onChange={(e) =>
                              setDirFields((prev) => ({ ...prev, showBio: e.target.checked }))
                            }
                            className="w-4 h-4 accent-[#05224C]"
                          />
                          <span>Short introduction</span>
                        </label>
                        {dirFields.showBio && (
                          <textarea
                            rows={2}
                            maxLength={500}
                            value={dirBio}
                            onChange={(e) => setDirBio(e.target.value)}
                            placeholder="A brief note for fellow confirmed members."
                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowDirectoryEditor(false)}
                        className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busyKey === 'save_directory'}
                        className="w-full sm:flex-1 min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                      >
                        {busyKey === 'save_directory' ? 'Saving…' : 'Save register preferences'}
                      </button>
                    </div>
                  </form>
                )}
              </section>

              {/* Steward Panel: Add Community Organisations & Enterprises */}
              {isGovSteward && (
                <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-[#05224C]" />
                        <span>Community Organisations &amp; Enterprises (Stewards)</span>
                      </h2>
                      <p className="text-xs sm:text-sm text-slate-600">
                        Stewards can add local associations, cooperatives, schools, or enterprises with a verification tier, and hide or withdraw them anytime.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowOrgForm((prev) => !prev)}
                      className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shrink-0 transition"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{showOrgForm ? 'Close form' : 'Add organisation / enterprise'}</span>
                    </button>
                  </div>

                  {showOrgForm && (
                    <form onSubmit={handleCreateOrgOrEnterprise} className="space-y-4 pt-3 border-t border-slate-100">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Listing Type
                          </label>
                          <select
                            value={orgKind}
                            onChange={(e) =>
                              setOrgKind(e.target.value === 'enterprise' ? 'enterprise' : 'organisation')
                            }
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                          >
                            <option value="organisation">Community Organisation / Association</option>
                            <option value="enterprise">Local Enterprise / Co-op / Business</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Verification Tier
                          </label>
                          <select
                            value={orgTier}
                            onChange={(e) => setOrgTier(e.target.value as CommunityVerificationTier)}
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                          >
                            <option value="self-reported">Self-reported</option>
                            <option value="community-confirmed">Community-confirmed</option>
                            <option value="verified">Verified (steward evidence note required)</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Name (Required)
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={120}
                            value={orgDisplayName}
                            onChange={(e) => setOrgDisplayName(e.target.value)}
                            placeholder="e.g. Women Farmers Cooperative"
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Role in Community (Optional)
                          </label>
                          <input
                            type="text"
                            maxLength={120}
                            value={orgRoleOrCraft}
                            onChange={(e) => setOrgRoleOrCraft(e.target.value)}
                            placeholder="e.g. Agricultural cooperative, Mutual aid"
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Skills / Services Offered (Optional)
                          </label>
                          <input
                            type="text"
                            maxLength={240}
                            value={orgSkills}
                            onChange={(e) => setOrgSkills(e.target.value)}
                            placeholder="e.g. Grain milling, micro-grants, training"
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Contact Preference (Optional)
                          </label>
                          <input
                            type="text"
                            maxLength={200}
                            value={orgContactNote}
                            onChange={(e) => setOrgContactNote(e.target.value)}
                            placeholder="e.g. Visit market hall Tuesdays 9am–2pm"
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Area / Location (Optional)
                          </label>
                          <input
                            type="text"
                            maxLength={120}
                            value={orgLocality}
                            onChange={(e) => setOrgLocality(e.target.value)}
                            placeholder="e.g. Central market square"
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Short Description (Optional)
                          </label>
                          <input
                            type="text"
                            maxLength={500}
                            value={orgBio}
                            onChange={(e) => setOrgBio(e.target.value)}
                            placeholder="How this organisation or enterprise serves the community"
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                      </div>

                      {orgTier === 'verified' && (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                            Steward Verification Evidence Note (Required for Verified)
                          </label>
                          <input
                            type="text"
                            required
                            minLength={3}
                            maxLength={300}
                            value={orgEvidenceNote}
                            onChange={(e) => setOrgEvidenceNote(e.target.value)}
                            placeholder="e.g. Registered at town assembly meeting and confirmed by elders"
                            className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                          />
                        </div>
                      )}

                      <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer min-h-10">
                        <input
                          type="checkbox"
                          checked={orgListed}
                          onChange={(e) => setOrgListed(e.target.checked)}
                          className="w-4 h-4 accent-[#05224C]"
                        />
                        <span>Publish immediately in the community directory</span>
                      </label>

                      <div className="flex flex-col-reverse sm:flex-row gap-2">
                        <button
                          type="button"
                          onClick={() => setShowOrgForm(false)}
                          className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={busyKey === 'create_org_entry'}
                          className="w-full sm:flex-1 min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                        >
                          {busyKey === 'create_org_entry' ? 'Adding…' : 'Add to community register'}
                        </button>
                      </div>
                    </form>
                  )}

                  {hiddenOrgEntries.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        Hidden Organisations &amp; Enterprises (Steward View Only)
                      </p>
                      <div className="space-y-2">
                        {hiddenOrgEntries.map((entry) => (
                          <div
                            key={entry.id}
                            className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-bold text-slate-900">
                                {entry.displayName || 'Unnamed entry'}
                              </p>
                              <p className="text-xs text-slate-600">
                                {entry.entryKind === 'enterprise' ? 'Enterprise' : 'Organisation'} ·{' '}
                                <span className={`font-semibold ${formatTierTextClass(entry.verificationTier)}`}>
                                  {TIER_LABELS[entry.verificationTier]}
                                </span>{' '}
                                · Hidden
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={busyKey === `org_vis_${entry.id}`}
                                onClick={() => void handleToggleOrgVisibility(entry, true)}
                                className="min-h-11 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#05224C] inline-flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Restore listing</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `org_withdraw_${entry.id}`}
                                onClick={() => void handleWithdrawOrgEntry(entry)}
                                className="min-h-11 px-3 py-1.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Withdraw</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Community Directory & Member Register (Zero Exports, Zero Statistics) */}
              <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    Community Directory &amp; Member Register
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Shows only confirmed members who opted in (and only their chosen fields), plus community organisations and enterprises added by stewards. No member data exports or group statistics are shown here.
                  </p>
                </div>

                {/* Search & Kind Filter (searches visible opted-in fields only) */}
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={dirSearchText}
                      onChange={(e) => setDirSearchText(e.target.value)}
                      placeholder="Search visible names, skills, roles, or organisations"
                      aria-label="Search community directory"
                      className="w-full min-h-11 pl-10 pr-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter register by listing type">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'person', label: 'Members' },
                        { id: 'organisation', label: 'Organisations' },
                        { id: 'enterprise', label: 'Enterprises' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDirKindFilter(opt.id)}
                        className={`min-h-11 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                          dirKindFilter === opt.id
                            ? 'bg-[#05224C] text-white border-[#05224C]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredListedDirectoryEntries.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
                    {listedDirectoryEntries.length === 0
                      ? 'No members, organisations, or enterprises are currently listed in this register.'
                      : 'No listed entries match that search.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {filteredListedDirectoryEntries.map((entry: CommunityDirectoryEntry) => {
                      const lf = entry.listingFields;
                      const isOwnPerson = entry.entryKind === 'person' && entry.ownerUid === uid;
                      const isOrgOrEnterprise = entry.entryKind !== 'person';
                      const kindLabel =
                        entry.entryKind === 'enterprise'
                          ? 'Enterprise'
                          : entry.entryKind === 'organisation'
                            ? 'Organisation'
                            : 'Member';
                      const isEditingThisTier = editingOrgTierId === entry.id;

                      return (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-slate-200 p-4 bg-white space-y-2.5 flex flex-col justify-between"
                        >
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div className="min-w-0">
                                <h3 className="text-sm font-bold text-slate-900">
                                  {lf.showDisplayName && entry.displayName
                                    ? entry.displayName
                                    : entry.entryKind === 'enterprise'
                                      ? 'Listed enterprise'
                                      : entry.entryKind === 'organisation'
                                        ? 'Listed organisation'
                                        : 'Confirmed member'}
                                </h3>
                                <p className="text-xs text-slate-600 mt-0.5">
                                  {kindLabel} ·{' '}
                                  <span className={`font-bold ${formatTierTextClass(entry.verificationTier)}`}>
                                    {TIER_LABELS[entry.verificationTier]}
                                  </span>
                                </p>
                              </div>
                            </div>

                            {lf.showMemberType && entry.memberTypeLabel && (
                              <p className="text-xs text-slate-700">
                                <span className="font-semibold">Connection:</span>{' '}
                                {entry.memberTypeLabel === 'extended' ? 'Extended member' : 'Resident'}
                              </p>
                            )}
                            {lf.showSkills && entry.skills && (
                              <p className="text-xs text-slate-800">
                                <span className="font-semibold">Skills:</span> {entry.skills}
                              </p>
                            )}
                            {lf.showRoleOrCraft && entry.roleOrCraft && (
                              <p className="text-xs text-slate-800">
                                <span className="font-semibold">Role in community:</span> {entry.roleOrCraft}
                              </p>
                            )}
                            {lf.showLocality && entry.locality && (
                              <p className="text-xs text-slate-700">
                                <span className="font-semibold">Area:</span> {entry.locality}
                              </p>
                            )}
                            {lf.showHeritageOrigin && entry.heritageOrigin && (
                              <p className="text-xs text-slate-700">
                                <span className="font-semibold">Compound / Kindred:</span> {entry.heritageOrigin}
                              </p>
                            )}
                            {lf.showLanguages && entry.languages.length > 0 && (
                              <p className="text-xs text-slate-700">
                                <span className="font-semibold">Languages:</span> {entry.languages.join(', ')}
                              </p>
                            )}
                            {lf.showBio && entry.bio && (
                              <p className="text-xs text-slate-700 leading-relaxed pt-0.5">{entry.bio}</p>
                            )}
                            {lf.showContactNote && entry.contactNote && (
                              <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                                <span className="font-semibold text-slate-900">Contact preference:</span>{' '}
                                {entry.contactNote}
                              </p>
                            )}
                            {disputedRecordIds.has(entry.id) && (
                              <p className="text-xs font-semibold text-amber-900 bg-amber-50/70 border border-amber-200 rounded-lg p-2 flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5">
                                  <SplitSquareHorizontal className="w-3.5 h-3.5 shrink-0" />
                                  <span>Contested listing</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => openExistingDisputeForRecord(entry.id)}
                                  className="underline text-[#05224C] font-bold"
                                >
                                  View dispute
                                </button>
                              </p>
                            )}
                          </div>

                          <div className="pt-2 border-t border-slate-100 flex flex-wrap gap-2">
                            {isOwnPerson && (
                              <>
                                <button
                                  type="button"
                                  disabled={busyKey === 'hide_my_dir'}
                                  onClick={() => void handleHideMyDirectoryListing()}
                                  className="min-h-11 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <EyeOff className="w-3.5 h-3.5" />
                                  <span>Hide instantly</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busyKey === 'withdraw_my_dir'}
                                  onClick={() => void handleWithdrawMyDirectoryListing()}
                                  className="min-h-11 px-3 py-1.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Withdraw listing</span>
                                </button>
                              </>
                            )}
                            {!isOwnPerson && (
                              <button
                                type="button"
                                onClick={() =>
                                  openDisputeFlagFor({
                                    targetRecordType: 'directory_entry',
                                    targetRecordId: entry.id,
                                    subjectLabel:
                                      lf.showDisplayName && entry.displayName
                                        ? entry.displayName
                                        : kindLabel,
                                  })
                                }
                                className="min-h-11 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
                              >
                                <Flag className="w-3.5 h-3.5" />
                                <span>Flag entry</span>
                              </button>
                            )}
                          </div>

                          {isGovSteward && isOrgOrEnterprise && (
                            <div className="pt-2 border-t border-slate-100 space-y-2">
                              {isEditingThisTier ? (
                                <form
                                  onSubmit={(e) => void handleSaveOrgTier(e, entry)}
                                  className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3"
                                >
                                  <label className="block text-[11px] font-bold uppercase text-slate-600">
                                    Verification Tier
                                  </label>
                                  <select
                                    value={editingOrgTierValue}
                                    onChange={(e) =>
                                      setEditingOrgTierValue(e.target.value as CommunityVerificationTier)
                                    }
                                    className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                                  >
                                    <option value="self-reported">Self-reported</option>
                                    <option value="community-confirmed">Community-confirmed</option>
                                    <option value="verified">Verified</option>
                                  </select>
                                  <input
                                    type="text"
                                    maxLength={300}
                                    required={editingOrgTierValue === 'verified'}
                                    value={editingOrgTierNote}
                                    onChange={(e) => setEditingOrgTierNote(e.target.value)}
                                    placeholder={
                                      editingOrgTierValue === 'verified'
                                        ? 'Evidence note (required for Verified)'
                                        : 'Optional steward note'
                                    }
                                    className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
                                  />
                                  <div className="flex gap-2">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingOrgTierId(null);
                                        setEditingOrgTierNote('');
                                      }}
                                      className="min-h-11 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={busyKey === `org_tier_${entry.id}`}
                                      className="flex-1 min-h-11 px-3 py-1.5 rounded-xl bg-[#05224C] text-white text-xs font-semibold disabled:opacity-50"
                                    >
                                      Save tier
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingOrgTierId(entry.id);
                                      setEditingOrgTierValue(entry.verificationTier);
                                      setEditingOrgTierNote('');
                                    }}
                                    className="min-h-11 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C]"
                                  >
                                    Set tier
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyKey === `org_vis_${entry.id}`}
                                    onClick={() => void handleToggleOrgVisibility(entry, false)}
                                    className="min-h-11 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                  >
                                    <EyeOff className="w-3.5 h-3.5" />
                                    <span>Hide instantly</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyKey === `org_withdraw_${entry.id}`}
                                    onClick={() => void handleWithdrawOrgEntry(entry)}
                                    className="min-h-11 px-3 py-1.5 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Withdraw</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* TAB: NOTICE BOARD (LOCKED UNTIL ACTIVE) */}
      {activeTab === 'notices' && (
        <CommunityNoticeBoard
          uid={uid}
          communityId={communityId}
          communityName={community.name}
          communityRulesText={community.rulesText}
          communityStatus={community.status}
          activationThreshold={community.activationThreshold}
          progressPct={progressPct}
          myMemberType={data.myMembership.memberType}
          isGovSteward={isGovSteward}
          notices={data.notices}
          disputedNoticeIds={disputedRecordIds}
          onDisputeNotice={(notice) =>
            openDisputeFlagFor({
              targetRecordType: 'notice',
              targetRecordId: notice.id,
              subjectLabel: notice.title,
            })
          }
          onOpenDisputeForRecord={openExistingDisputeForRecord}
          onOpenRules={() => setActiveTab('rules')}
          onRefresh={refreshAll}
        />
      )}

      {/* TAB: DISPUTE & CORRECTION TOOLS */}
      {activeTab === 'disputes' && (
        <CommunityDisputeTools
          uid={uid}
          communityId={communityId}
          communityName={community.name}
          communityRulesText={community.rulesText}
          isGovSteward={isGovSteward}
          govStewardCount={govStewards.length}
          disputes={data.disputes}
          pendingDualActions={pendingDualActions}
          allActions={data.actions}
          memberships={data.memberships}
          verifications={data.verifications}
          directoryEntries={data.directoryEntries}
          heritageLinks={data.heritageLinks}
          notices={data.notices}
          memberNameByUid={memberNameByUid}
          prefillTarget={disputePrefill}
          focusDisputeId={focusDisputeId}
          onClearPrefill={() => setDisputePrefill(null)}
          onOpenRules={() => setActiveTab('rules')}
          onRefresh={refreshAll}
        />
      )}

      {/* TAB 2: PUBLISHED RULES PAGE */}
      {activeTab === 'rules' && (
        <div className="space-y-5">
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <h2 className="text-lg sm:text-xl font-bold text-[#05224C]">
                  Published Community Rules
                </h2>
                <p className="text-xs sm:text-sm text-slate-600">
                  Every steward acts under these published rules, and every steward action is logged for other stewards to review.
                </p>
              </div>
              {isGovSteward ? (
                <button
                  type="button"
                  onClick={openRulesEditModal}
                  className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold shrink-0 transition"
                >
                  Propose rules edit
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setClaimType('custom_claim');
                    setClaimNote('');
                    setShowClaimModal(true);
                  }}
                  className="min-h-11 px-4 py-2 rounded-xl border border-[#05224C] text-[#05224C] hover:bg-sky-50 text-xs sm:text-sm font-semibold shrink-0 transition"
                >
                  Suggest a rule change
                </button>
              )}
            </div>

            {isGovSteward && pendingRulesAction && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
                <div>
                  <p className="font-bold">A rules edit proposal is waiting in Steward Tools</p>
                  <p className="mt-0.5">{pendingRulesAction.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('steward_tools')}
                  className="min-h-10 px-3.5 py-2 rounded-lg bg-amber-900 text-white font-semibold shrink-0"
                >
                  Review in Approvals Queue
                </button>
              </div>
            )}

            {community.description && (
              <div className="space-y-1">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Community Purpose
                </h3>
                <p className="text-sm text-slate-800 leading-relaxed">{community.description}</p>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Community Charter &amp; Rules
              </h3>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 text-sm text-slate-900 whitespace-pre-wrap leading-relaxed">
                {community.rulesText}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-xl border border-slate-200 p-3.5 bg-white">
                <p className="text-xs font-bold text-slate-500 uppercase">Activation Threshold</p>
                <p className="text-base font-bold text-slate-900 mt-1 tabular-nums">
                  {community.activationThreshold} confirmed members
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Minimum privacy group size: {community.minGroupSize} per group · Editable by platform admin only.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3.5 bg-white">
                <p className="text-xs font-bold text-slate-500 uppercase">How Rules Change</p>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  Editing published rules is a sensitive action: one steward proposes the change, and a second steward must review and agree before it takes effect.
                </p>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: FIELD AGENT VERIFICATION QUEUE */}
      {activeTab === 'steward_tools' && isFieldAgent && (
        <div className="space-y-5">
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Approved Field Agent Verification Queue
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                You can verify pending or confirmed memberships and community records by adding an evidence note. Community governance rules and member removals remain handled by stewards.
              </p>
            </div>

            {/* Pending Join Requests to Verify / Vouch */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Join Requests ({pendingJoinRequests.length})
              </h3>
              {pendingJoinRequests.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  No pending join requests waiting right now.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pendingJoinRequests.map((mem) => {
                    const hasVouched = mem.vouchers.includes(uid);
                    const isSelf = mem.personUid === uid;
                    return (
                      <div
                        key={mem.personUid}
                        className="rounded-xl border border-slate-200 p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                            <span className="font-bold text-slate-900">{mem.personDisplayName}</span>
                            <span className="text-slate-400">·</span>
                            <span className={`font-bold ${formatTierTextClass(mem.verificationTier)}`}>
                              {TIER_LABELS[mem.verificationTier]}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            {mem.memberType === 'extended' ? 'Extended member' : 'Resident'} ·{' '}
                            {formatVouchCountText(mem.verificationTier, mem.vouchers.length)}
                          </p>
                        </div>
                        {!isSelf && mem.verificationTier !== 'verified' && (
                          <div className="flex flex-wrap gap-2 shrink-0">
                            {!hasVouched && (
                              <button
                                type="button"
                                disabled={busyKey === `vouch_${mem.personUid}`}
                                onClick={() => void handleVouchMember(mem)}
                                className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                              >
                                {busyKey === `vouch_${mem.personUid}` ? 'Saving…' : 'Vouch'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                openVerifyModal({
                                  targetCollection: 'memberships',
                                  targetId: mem.personUid,
                                  title: mem.personDisplayName,
                                  currentTier: mem.verificationTier,
                                  vouchCount: mem.vouchers.length,
                                })
                              }
                              className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold"
                            >
                              Verify with note
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Community Record Changes to Verify */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Records Waiting Verification ({pendingVerifications.length})
              </h3>
              {pendingVerifications.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  No unverified community records waiting right now.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pendingVerifications.map((verif) => {
                    const isSelf = verif.createdByUid === uid || verif.subjectUid === uid;
                    const alreadyVouched = verif.confirmedByUids.includes(uid);
                    return (
                      <div
                        key={verif.id}
                        className="rounded-xl border border-slate-200 p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-[#05224C]">
                              {VERIFICATION_TYPE_LABELS[verif.recordType]}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className={`font-bold ${formatTierTextClass(verif.tier)}`}>
                              {TIER_LABELS[verif.tier]}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-800">{verif.evidenceNote}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatVouchCountText(verif.tier, verif.confirmedByUids.length)}
                          </p>
                        </div>
                        {!isSelf && (
                          <div className="flex flex-wrap gap-2 shrink-0">
                            {!alreadyVouched && (
                              <button
                                type="button"
                                disabled={busyKey === `confirm_verif_${verif.id}`}
                                onClick={() => void handleCommunityConfirmVerification(verif)}
                                className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                              >
                                {busyKey === `confirm_verif_${verif.id}` ? 'Saving…' : 'Vouch'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                openVerifyModal({
                                  targetCollection: 'verifications',
                                  targetId: verif.id,
                                  title: VERIFICATION_TYPE_LABELS[verif.recordType],
                                  currentTier: verif.tier,
                                  vouchCount: verif.confirmedByUids.length,
                                })
                              }
                              className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold"
                            >
                              Verify with note
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: STEWARD TOOLS (APPROVALS QUEUE + UNUSUAL VOUCH FLAGS + SENSITIVE ACTIONS + STEWARD ACTION LOG) */}
      {activeTab === 'steward_tools' && isGovSteward && (
        <div className="space-y-5">
          {/* Steward Summary Bar & Sensitive Actions */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Steward Overview &amp; Sensitive Decisions
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Residents and extended members are always counted separately. Sensitive decisions need two stewards to agree.
                </p>
              </div>
            </div>

            {counters && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-slate-500">Confirmed Residents</p>
                  <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                    {counters.residentConfirmedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-slate-500">Confirmed Extended Members</p>
                  <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                    {counters.extendedConfirmedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <p className="text-xs font-semibold text-slate-500">Activation Progress</p>
                  <p className="text-xl font-bold text-[#05224C] mt-1 tabular-nums">
                    {totalConfirmedCount} / {community.activationThreshold}
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 pt-1">
              {community.status === 'forming' && (
                <button
                  type="button"
                  disabled={
                    busyKey === 'activate' ||
                    community.stewardCount < 2 ||
                    totalConfirmedCount < community.activationThreshold
                  }
                  onClick={() => void handleProposeActivateCommunity()}
                  className="min-h-11 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {community.stewardCount < 2
                      ? 'Need 2 stewards to activate'
                      : totalConfirmedCount < community.activationThreshold
                        ? `Need ${community.activationThreshold - totalConfirmedCount} more members to activate`
                        : 'Propose activating community'}
                  </span>
                </button>
              )}

              <button
                type="button"
                disabled={nonStewardConfirmedMembers.length === 0 || community.stewardCount < 2}
                onClick={() => {
                  setRemoveKind('member');
                  setRemoveTargetUid(nonStewardConfirmedMembers[0]?.personUid || '');
                  setRemoveReason('');
                }}
                className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-xs sm:text-sm font-semibold text-slate-700 inline-flex items-center gap-2 transition disabled:opacity-50"
              >
                <UserX className="w-4 h-4" />
                <span>Propose removing member</span>
              </button>

              {community.stewardCount >= 2 && (activeStewards.some((s) => s.personUid !== uid && (s.role === 'field_agent' || community.stewardCount >= 3))) && (
                <button
                  type="button"
                  onClick={() => {
                    const removable = activeStewards.find(
                      (s) => s.personUid !== uid && (s.role === 'field_agent' || community.stewardCount >= 3),
                    );
                    setRemoveKind('steward');
                    setRemoveTargetUid(removable?.personUid || '');
                    setRemoveReason('');
                  }}
                  className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-red-50 hover:border-red-200 hover:text-red-700 text-xs sm:text-sm font-semibold text-slate-700 inline-flex items-center gap-2 transition"
                >
                  <ShieldAlert className="w-4 h-4" />
                  <span>Propose removing steward or agent</span>
                </button>
              )}
            </div>
          </section>

          {/* Unusual Vouch Patterns Flagged for Review */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-amber-700" />
                  <span>Unusual Vouch Patterns to Review ({vouchAnomalies.length})</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Automatically flags vouches from accounts created in the last 14 days, rapid 15-minute bursts, high-volume vouching (4+ in 24 hours), or two members vouching for each other.
                </p>
              </div>
            </div>

            {vouchAnomalies.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                No unusual vouch patterns detected right now.
              </div>
            ) : (
              <div className="space-y-2.5">
                {vouchAnomalies.map((anom) => (
                  <div
                    key={anom.id}
                    className={`rounded-xl border p-3.5 space-y-1 ${
                      anom.severity === 'warning'
                        ? 'border-amber-300 bg-amber-50/70 text-amber-950'
                        : 'border-sky-200 bg-sky-50/50 text-slate-900'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold">{anom.targetLabel}</span>
                      <span
                        className={`font-semibold ${
                          anom.severity === 'warning' ? 'text-amber-900' : 'text-sky-900'
                        }`}
                      >
                        {anom.severity === 'warning' ? 'Warning — check carefully' : 'Notice'}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed">{anom.message}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Approvals Queue: Join Requests & Record Changes / Sensitive Proposals */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-5">
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Approvals Queue</h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                Review join requests, verification tiers, record changes, and sensitive decisions requiring a second steward&rsquo;s agreement.
              </p>
            </div>

            {/* 1. Join Requests */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Join Requests ({pendingJoinRequests.length})
              </h3>
              {pendingJoinRequests.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  No join requests waiting right now.
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingJoinRequests.map((mem) => {
                    const isSelf = mem.personUid === uid;
                    const hasVouched = mem.vouchers.includes(uid);
                    const pendingProposal = pendingDualActions.find(
                      (a) => a.actionType === 'confirm_member' && a.targetId === mem.personUid,
                    );
                    const iAlreadyProposed = pendingProposal?.approverStewardUids.includes(uid);

                    return (
                      <div
                        key={mem.personUid}
                        className="rounded-xl border border-slate-200 p-4 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <UserCheck className="w-4 h-4 text-[#05224C] shrink-0" />
                            <p className="text-sm font-bold text-slate-900">{mem.personDisplayName}</p>
                            <span className="text-slate-400">·</span>
                            <span className={`text-xs font-bold ${formatTierTextClass(mem.verificationTier)}`}>
                              {TIER_LABELS[mem.verificationTier]}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            Requested as{' '}
                            <span className="font-semibold text-slate-800">
                              {mem.memberType === 'extended' ? 'Extended member' : 'Resident'}
                            </span>{' '}
                            · {formatVouchCountText(mem.verificationTier, mem.vouchers.length)} · Requested{' '}
                            {formatDateTime(mem.createdAt)}
                          </p>
                          {mem.verificationTier === 'verified' && mem.verificationEvidenceNote && (
                            <p className="text-xs text-emerald-800">
                              Evidence ({formatVerifierRoleLabel(mem.verifiedByRole)}): {mem.verificationEvidenceNote}
                            </p>
                          )}
                          {pendingProposal && (
                            <p className="text-xs font-semibold text-amber-800">
                              {iAlreadyProposed
                                ? 'Proposed by you — waiting for a second steward to agree'
                                : 'Proposed by another steward — ready for your agreement'}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2 shrink-0">
                          {!isSelf && !hasVouched && mem.verificationTier !== 'verified' && (
                            <button
                              type="button"
                              disabled={busyKey === `vouch_${mem.personUid}`}
                              onClick={() => void handleVouchMember(mem)}
                              className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700"
                            >
                              {busyKey === `vouch_${mem.personUid}` ? 'Saving…' : 'Vouch'}
                            </button>
                          )}
                          {!isSelf && mem.verificationTier !== 'verified' && (
                            <button
                              type="button"
                              onClick={() =>
                                openVerifyModal({
                                  targetCollection: 'memberships',
                                  targetId: mem.personUid,
                                  title: mem.personDisplayName,
                                  currentTier: mem.verificationTier,
                                  vouchCount: mem.vouchers.length,
                                })
                              }
                              className="min-h-11 px-3.5 py-2 rounded-xl border border-[#05224C] bg-white hover:bg-sky-50 text-xs sm:text-sm font-semibold text-[#05224C]"
                            >
                              Verify with note
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={
                              busyKey === `join_${mem.personUid}` || Boolean(iAlreadyProposed)
                            }
                            onClick={() => void handleApproveJoin(mem)}
                            className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold disabled:opacity-50"
                          >
                            {busyKey === `join_${mem.personUid}`
                              ? 'Processing…'
                              : formingSingleStewardMode
                                ? 'Approve member'
                                : pendingProposal
                                  ? iAlreadyProposed
                                    ? 'Waiting for 2nd steward'
                                    : 'Agree & Approve'
                                  : 'Propose approval'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Dual-Steward Proposals Waiting */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Two-Steward Decisions Waiting ({pendingDualActions.length})
              </h3>
              {pendingDualActions.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  No pending steward proposals right now.
                </div>
              ) : (
                <div className="space-y-3">
                  {pendingDualActions.map((act) => {
                    const canSecondAgree =
                      act.status === 'proposed' && !act.approverStewardUids.includes(uid);
                    const canFinishApproved =
                      act.status === 'approved' && act.approverStewardUids.includes(uid);
                    const initiatorName = memberNameByUid.get(act.initiatorStewardUid) || 'Steward';

                    return (
                      <div
                        key={act.id}
                        className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          <div className="space-y-1 min-w-0">
                            <p className="text-xs font-bold uppercase tracking-wide text-amber-900">
                              {ACTION_TYPE_LABELS[act.actionType]}
                            </p>
                            <p className="text-sm font-bold text-slate-900">{act.summary}</p>
                            <p className="text-xs text-slate-600">
                              Proposed by <span className="font-semibold">{initiatorName}</span> · Rule:{' '}
                              {act.rulesClause || 'Community rules'} · {formatDateTime(act.createdAt)}
                            </p>
                          </div>

                          <span className="text-xs font-semibold text-amber-900 shrink-0">
                            {formatActionStatus(act.status)}
                          </span>
                        </div>

                        {act.actionType === 'update_rules' && act.proposedData?.rulesText && (
                          <div className="rounded-lg border border-amber-200 bg-white p-3 space-y-1.5 text-xs">
                            <p className="font-bold text-slate-700">Proposed rules text:</p>
                            <p className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                              {act.proposedData.rulesText}
                            </p>
                          </div>
                        )}

                        {act.actionType === 'moderate_notice' && act.proposedData?.moderationState && (
                          <div className="rounded-lg border border-amber-200 bg-white p-3 space-y-1 text-xs">
                            <p className="font-bold text-slate-700">
                              Proposed decision:{' '}
                              <span className="capitalize">{act.proposedData.moderationState}</span>
                            </p>
                            {act.proposedData.moderationNote && (
                              <p className="text-slate-700">Note: {act.proposedData.moderationNote}</p>
                            )}
                          </div>
                        )}

                        {act.actionType === 'cross_community_share' &&
                          act.proposedData?.publicProfileSettings && (
                            <div className="rounded-lg border border-amber-200 bg-white p-3 space-y-1 text-xs">
                              <p className="font-bold text-slate-700">
                                Proposed non-member profile visibility:{' '}
                                {act.proposedData.publicProfileSettings.visibleToNonMembers
                                  ? 'Shared (selected fields only)'
                                  : 'Community-only (hidden from non-members)'}
                              </p>
                              {act.proposedData.publicProfileSettings.visibleToNonMembers && (
                                <p className="text-slate-700">
                                  Fields shown:{' '}
                                  {[
                                    act.proposedData.publicProfileSettings.showName ? 'Name' : '',
                                    act.proposedData.publicProfileSettings.showLocation ? 'Location' : '',
                                    act.proposedData.publicProfileSettings.showDescription
                                      ? 'Description'
                                      : '',
                                    act.proposedData.publicProfileSettings.showRules ? 'Published rules' : '',
                                    act.proposedData.publicProfileSettings.showNamedStewards
                                      ? 'Named stewards'
                                      : '',
                                    act.proposedData.publicProfileSettings.showMemberCounts
                                      ? 'Member counts (if above minimum)'
                                      : '',
                                    act.proposedData.publicProfileSettings.showHeritageMap
                                      ? 'Heritage map'
                                      : '',
                                  ]
                                    .filter(Boolean)
                                    .join(', ') || 'None'}
                                </p>
                              )}
                            </div>
                          )}

                        {act.actionType === 'resolve_dispute' && act.proposedData?.stewardDecision && (
                          <div className="rounded-lg border border-amber-200 bg-white p-3 space-y-1 text-xs">
                            <p className="font-bold text-slate-700">
                              Proposed dispute outcome:{' '}
                              <span>
                                {(act.proposedData.disputeOutcome || 'remains_contested').replace(/_/g, ' ')}
                              </span>
                            </p>
                            <p className="text-slate-700 whitespace-pre-wrap">
                              {act.proposedData.stewardDecision}
                            </p>
                          </div>
                        )}

                        {act.proposedData?.reason && (
                          <p className="text-xs text-slate-700 bg-white border border-slate-200 rounded-lg p-2.5">
                            Reason: {act.proposedData.reason}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2 pt-1">
                          {canSecondAgree ? (
                            <>
                              <button
                                type="button"
                                disabled={busyKey === `agree_${act.id}`}
                                onClick={() => void handleAgreeAction(act)}
                                className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs sm:text-sm font-semibold disabled:opacity-50"
                              >
                                {busyKey === `agree_${act.id}` ? 'Applying…' : 'Agree & Apply'}
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `reject_${act.id}`}
                                onClick={() => void handleRejectAction(act)}
                                className="min-h-11 px-4 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs sm:text-sm font-semibold disabled:opacity-50"
                              >
                                {busyKey === `reject_${act.id}` ? 'Declining…' : 'Decline'}
                              </button>
                            </>
                          ) : canFinishApproved ? (
                            <button
                              type="button"
                              disabled={busyKey === `agree_${act.id}`}
                              onClick={() => void handleAgreeAction(act)}
                              className="min-h-11 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold disabled:opacity-50"
                            >
                              {busyKey === `agree_${act.id}` ? 'Applying…' : 'Apply agreed action'}
                            </button>
                          ) : (
                            <p className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-amber-700" />
                              <span>Waiting for a second steward to review and agree.</span>
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. Record Changes Queue */}
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Record Changes &amp; Suggestions ({pendingVerifications.length})
              </h3>
              {pendingVerifications.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  No unverified record changes waiting right now.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pendingVerifications.map((verif) => {
                    const isSelf = verif.createdByUid === uid || verif.subjectUid === uid;
                    return (
                      <div
                        key={verif.id}
                        className="rounded-xl border border-slate-200 p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-[#05224C]">
                              {VERIFICATION_TYPE_LABELS[verif.recordType]}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className={`font-bold ${formatTierTextClass(verif.tier)}`}>
                              {TIER_LABELS[verif.tier]}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-800">{verif.evidenceNote}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatVouchCountText(verif.tier, verif.confirmedByUids.length)}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2 shrink-0">
                          {verif.recordType === 'custom_claim' && (
                            <button
                              type="button"
                              onClick={openRulesEditModal}
                              className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                            >
                              Draft rules update
                            </button>
                          )}
                          {!isSelf ? (
                            <button
                              type="button"
                              onClick={() =>
                                openVerifyModal({
                                  targetCollection: 'verifications',
                                  targetId: verif.id,
                                  title: VERIFICATION_TYPE_LABELS[verif.recordType],
                                  currentTier: verif.tier,
                                  vouchCount: verif.confirmedByUids.length,
                                })
                              }
                              className="min-h-11 px-3.5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold"
                            >
                              Verify with note
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-500 self-center">
                              Needs another steward or agent
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 4. Notice Board Moderation & Reports Queue (only when community active) */}
            {community.status === 'active' && (
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Reported &amp; Flagged Notices ({pendingNotices.length})
                </h3>
                {pendingNotices.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                    No reported or flagged notices waiting for steward review.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {pendingNotices.map((notice) => (
                      <div
                        key={notice.id}
                        className="rounded-xl border border-slate-200 p-3.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-slate-900">{notice.title}</span>
                            <span className="text-slate-400">·</span>
                            <span className="font-semibold text-slate-700 capitalize">
                              {notice.category}
                            </span>
                            {notice.reportCount > 0 && (
                              <>
                                <span className="text-slate-400">·</span>
                                <span className="font-bold text-red-700">
                                  {notice.reportCount}{' '}
                                  {notice.reportCount === 1 ? 'report' : 'reports'}
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-xs text-slate-700 line-clamp-2">{notice.text}</p>
                          <p className="text-[11px] text-slate-500">
                            By {notice.authorName} (
                            {notice.authorMemberType === 'extended' ? 'Extended member' : 'Resident'}
                            ) · {formatDateTime(notice.createdAt)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setModerateTarget(notice);
                            setModerateDecision('removed');
                            setModerateClause('Published community rules');
                            setModerateNote('');
                          }}
                          className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold shrink-0"
                        >
                          Review &amp; moderate
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Steward Action Log (Visible to All Stewards) */}
          <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                  <ScrollText className="w-5 h-5 text-[#05224C]" />
                  <span>Steward Action Log</span>
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Every steward action is recorded permanently and visible to all stewards of this community.
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                {data.actions.length} {data.actions.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Filter steward action log">
              {([
                { id: 'all', label: 'All entries' },
                { id: 'proposed', label: 'Waiting' },
                { id: 'executed', label: 'Completed' },
                { id: 'rejected', label: 'Declined' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLogFilter(opt.id)}
                  className={`min-h-11 px-3 py-2 rounded-xl border text-xs font-semibold transition ${
                    logFilter === opt.id
                      ? 'bg-[#05224C] text-white border-[#05224C]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {filteredLogActions.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-600">
                No steward log entries match this filter yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredLogActions.map((act) => {
                  const initiator = memberNameByUid.get(act.initiatorStewardUid) || 'Steward';
                  const approverNames = act.approverStewardUids
                    .map((id) => memberNameByUid.get(id) || id.slice(0, 6))
                    .join(', ');
                  const rejecterName = act.rejectedByUid
                    ? memberNameByUid.get(act.rejectedByUid) || 'Steward'
                    : '';

                  return (
                    <div
                      key={act.id}
                      className="rounded-xl border border-slate-200 p-3.5 bg-white space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-[#05224C]">
                          {ACTION_TYPE_LABELS[act.actionType]}
                        </span>
                        <span
                          className={`font-semibold ${
                            act.status === 'executed'
                              ? 'text-emerald-700'
                              : act.status === 'rejected'
                                ? 'text-red-700'
                                : 'text-amber-800'
                          }`}
                        >
                          {formatActionStatus(act.status)}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-900 font-medium">{act.summary}</p>
                      <p className="text-[11px] text-slate-600">
                        Started by <span className="font-semibold">{initiator}</span> · Agreed by:{' '}
                        <span className="font-semibold">{approverNames}</span>
                        {rejecterName ? ` · Declined by ${rejecterName}` : ''} ·{' '}
                        {formatDateTime(act.updatedAt || act.createdAt)}
                      </p>
                      {act.rulesClause && (
                        <p className="text-[11px] text-slate-500">Rules clause: {act.rulesClause}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODAL: Appoint Steward */}
      {showAppointModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">Appoint a Steward</h3>
                <p className="text-xs text-slate-200 mt-0.5">
                  Encourage balanced leadership across elders, women, and youth
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowAppointModal(false)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitAppoint} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Confirmed Member
                </label>
                <select
                  required
                  value={appointMemberUid}
                  onChange={(e) => setAppointMemberUid(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {nonStewardConfirmedMembers.map((m) => (
                    <option key={m.personUid} value={m.personUid}>
                      {m.personDisplayName} ({m.memberType === 'extended' ? 'Extended member' : 'Resident'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Role
                </label>
                <select
                  value={appointRole}
                  onChange={(e) =>
                    setAppointRole(e.target.value as 'steward' | 'elder_advisor' | 'field_agent')
                  }
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  <option value="steward">Steward (shared leadership)</option>
                  <option value="elder_advisor">Elder advisor (shared leadership)</option>
                  <option value="field_agent">Approved field agent (verify records only)</option>
                </select>
                {appointRole === 'field_agent' && (
                  <p className="text-[11px] text-slate-600 mt-1">
                    Approved field agents can verify memberships and community records with an evidence note, without editing community rules or governance counts.
                  </p>
                )}
              </div>

              {appointRole !== 'field_agent' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Group Perspective Represented
                  </label>
                  <select
                    value={appointGroup}
                    onChange={(e) => setAppointGroup(e.target.value as CommunityStewardGroup)}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {GROUP_OPTIONS.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label} — {g.hint}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Rule or Reason Note
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={appointClause}
                  onChange={(e) => setAppointClause(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowAppointModal(false)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'appoint' || !appointMemberUid}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === 'appoint'
                    ? 'Saving…'
                    : formingSingleStewardMode
                      ? 'Appoint steward now'
                      : 'Propose appointment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Propose Rules Edit */}
      {showRulesModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">Propose Published Rules Edit</h3>
                <p className="text-xs text-slate-200 mt-0.5">
                  Requires two stewards to agree before taking effect
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowRulesModal(false)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitRulesProposal} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Summary of Change
                </label>
                <input
                  type="text"
                  required
                  maxLength={250}
                  value={editRulesSummary}
                  onChange={(e) => setEditRulesSummary(e.target.value)}
                  placeholder="e.g. Clarify steward rotation and member vouching"
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Published Community Rules Text
                </label>
                <textarea
                  rows={6}
                  required
                  maxLength={5000}
                  value={editRulesText}
                  onChange={(e) => setEditRulesText(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Community Description
                </label>
                <textarea
                  rows={2}
                  maxLength={1500}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1">
                <p className="font-bold text-slate-900">
                  Activation threshold: {community.activationThreshold} confirmed members
                </p>
                <p className="leading-relaxed">
                  Only a platform admin can edit the activation threshold, and it can never be set below the minimum privacy group size ({community.minGroupSize}).
                </p>
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowRulesModal(false)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'rules_propose'}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === 'rules_propose' ? 'Proposing…' : 'Send to Approvals Queue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Propose Removing Member or Steward */}
      {removeKind && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-red-700 px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">
                  {removeKind === 'steward' ? 'Propose Removing Steward' : 'Propose Removing Member'}
                </h3>
                <p className="text-xs text-red-100 mt-0.5">
                  Needs a second steward to agree. Personal family records remain untouched.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setRemoveKind(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-red-100 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitRemoveMemberOrSteward} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  {removeKind === 'steward' ? 'Steward' : 'Confirmed Member'}
                </label>
                <select
                  required
                  value={removeTargetUid}
                  onChange={(e) => setRemoveTargetUid(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  {(removeKind === 'steward'
                    ? activeStewards.filter(
                        (s) => s.personUid !== uid && (s.role === 'field_agent' || community.stewardCount >= 3),
                      )
                    : nonStewardConfirmedMembers
                  ).map((item) => (
                    <option key={item.personUid} value={item.personUid}>
                      {item.personDisplayName}
                      {'role' in item && item.role === 'field_agent' ? ' (Approved field agent)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Reason (Logged for Stewards)
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={400}
                  value={removeReason}
                  onChange={(e) => setRemoveReason(e.target.value)}
                  placeholder="Explain why this step is being proposed under the community rules."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRemoveKind(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'remove_sensitive' || !removeTargetUid}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === 'remove_sensitive' ? 'Submitting…' : 'Propose removal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Step down as steward */}
      {showStepDownModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white rounded-2xl p-5 shadow-xl border border-slate-200 space-y-4">
            <h3 className="font-bold text-slate-900 text-base">
              {isFieldAgent ? 'Step down as approved field agent?' : 'Step down as steward?'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              {isFieldAgent
                ? 'You will remain a confirmed community member.'
                : 'You will remain a confirmed community member. Stepping down is recorded in the steward action log.'}
            </p>
            <form onSubmit={handleSubmitStepDown} className="space-y-3">
              {!isFieldAgent && (
                <input
                  type="text"
                  maxLength={200}
                  value={stepDownReason}
                  onChange={(e) => setStepDownReason(e.target.value)}
                  placeholder="Optional note (e.g. rotating role to new steward)"
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              )}
              <div className="flex flex-col-reverse sm:flex-row gap-2">
                <button
                  type="button"
                  onClick={() => setShowStepDownModal(false)}
                  className="flex-1 min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'step_down'}
                  className="flex-1 min-h-11 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === 'step_down' ? 'Saving…' : 'Step down'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Submit record change or rule suggestion */}
      {showClaimModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">Submit Record Change</h3>
                <p className="text-xs text-slate-200 mt-0.5">
                  Other members can confirm and stewards can verify it
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowClaimModal(false)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitClaim} className="p-5 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Record Category
                </label>
                <select
                  value={claimType}
                  onChange={(e) => setClaimType(e.target.value as CommunityVerificationRecordType)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  <option value="lineage">Family lineage note</option>
                  <option value="place_heritage">Place or heritage correction</option>
                  <option value="custom_claim">Rule or governance suggestion</option>
                  <option value="organisation">Community group update</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Details &amp; Evidence Note
                </label>
                <textarea
                  rows={4}
                  required
                  maxLength={800}
                  value={claimNote}
                  onChange={(e) => setClaimNote(e.target.value)}
                  placeholder="Describe the record detail or rule update you want the community stewards to review."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowClaimModal(false)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'claim'}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === 'claim' ? 'Submitting…' : 'Submit to queue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Verify Membership or Community Record with Evidence Note */}
      {verifyTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-base truncate">Verify with Evidence Note</h3>
                <p className="text-xs text-slate-200 mt-0.5 truncate">
                  {verifyTarget.title} · Currently {TIER_LABELS[verifyTarget.currentTier]}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setVerifyTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitVerifyWithNote} className="p-5 space-y-4 overflow-y-auto">
              {verifyError && (
                <div role="alert" className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-900 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{verifyError}</span>
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 space-y-1">
                <p>
                  <span className="font-semibold text-slate-900">Your role:</span>{' '}
                  {mySteward ? formatVerifierRoleLabel(mySteward.role) : 'Verifier'}
                </p>
                <p>
                  <span className="font-semibold text-slate-900">Current vouches:</span>{' '}
                  {verifyTarget.vouchCount} confirmed member {verifyTarget.vouchCount === 1 ? 'vouch' : 'vouches'}
                </p>
                <p>
                  This note will be saved permanently with the record and logged in the steward audit trail.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Evidence Note (Required)
                </label>
                <textarea
                  rows={4}
                  required
                  minLength={3}
                  maxLength={800}
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder="Describe how this membership or record was verified (e.g. confirmed in person with village elders, matches family origin)."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setVerifyTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === `verify_${verifyTarget.targetCollection}_${verifyTarget.targetId}`}
                  className="w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {busyKey === `verify_${verifyTarget.targetCollection}_${verifyTarget.targetId}`
                    ? 'Saving…'
                    : 'Mark as Verified'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Steward Notice Moderation Under Community Rules (Logged) */}
      {moderateTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-base truncate">
                  Moderate Notice Under Rules
                </h3>
                <p className="text-xs text-slate-200 mt-0.5 truncate">
                  Action is logged for all stewards
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setModerateTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSubmitModerateNotice} className="p-5 space-y-4 overflow-y-auto">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
                <p className="font-bold text-slate-900">{moderateTarget.title}</p>
                <p className="text-slate-700 whitespace-pre-wrap">{moderateTarget.text}</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Steward action
                </label>
                <select
                  value={moderateDecision}
                  onChange={(e) => setModerateDecision(e.target.value as CommunityNoticeModerationState)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white"
                >
                  <option value="removed">Remove post under community rules</option>
                  <option value="flagged">Flag for author revision</option>
                  <option value="approved">Keep live &amp; record report review</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Community rule clause
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={200}
                  value={moderateClause}
                  onChange={(e) => setModerateClause(e.target.value)}
                  placeholder="Cite the community rule clause that applies"
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Reason logged to Steward Action Log
                </label>
                <textarea
                  rows={2}
                  required
                  minLength={3}
                  maxLength={400}
                  value={moderateNote}
                  onChange={(e) => setModerateNote(e.target.value)}
                  placeholder="Explain why this notice is removed, flagged, or kept."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setModerateTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === `mod_notice_${moderateTarget.id}`}
                  className={`w-full sm:flex-1 min-h-11 px-4 py-2 rounded-xl text-white text-sm font-semibold disabled:opacity-50 ${
                    moderateDecision === 'removed'
                      ? 'bg-red-700 hover:bg-red-800'
                      : 'bg-[#05224C] hover:bg-[#07306b]'
                  }`}
                >
                  {busyKey === `mod_notice_${moderateTarget.id}`
                    ? 'Logging…'
                    : moderateDecision === 'removed'
                      ? 'Remove & Log Action'
                      : 'Record Decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
