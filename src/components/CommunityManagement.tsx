import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileCheck2,
  Flag,
  Link2,
  Lock,
  MoreVertical,
  Pin,
  Plus,
  Scale,
  ScrollText,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  approveAndExecuteStewardActionFs,
  approveCommunityResourceFs,
  approveJoinRequestDirectFs,
  approveProposedLeaderFs,
  closeCommunityPollFs,
  createCommunityInviteLinkFs,
  createCommunityPollFs,
  createCommunityResourceFs,
  createStewardDirectoryOrgFs,
  deactivateCommunityInviteFs,
  declineJoinRequestSilentFs,
  declineProposedLeaderFs,
  editLeaderRoleFs,
  getCommunityWorkspaceFs,
  proposeNewLeaderFs,
  proposeStewardActionFs,
  rejectStewardActionFs,
  removeCommunityResourceFs,
  removeConfirmedMemberDirectFs,
  removeLeaderDirectFs,
  sendBackCommunityResourceFs,
  stepDownAsStewardFs,
  stewardCreateAnnouncementFs,
  stewardModerateNoticeFs,
  stewardRemoveNoticeDirectFs,
  stewardTogglePinAnnouncementFs,
  stewardUpdateAnnouncementFs,
  toggleStewardOrgVisibilityFs,
  updateCommunityInfoFs,
  updateCommunityResourceFs,
  updateMyStewardProfileNameOptInFs,
  updateStewardOrgVerificationFs,
  verifyMemberAsFromOriginFs,
  verifyWithEvidenceNoteFs,
  withdrawStewardOrgEntryFs,
  type CommunityWorkspaceData,
} from '../lib/firestore-repo.ts';
import { CommunityDisputeTools } from './CommunityDisputeTools.tsx';
import type {
  CommunityDirectoryEntry,
  CommunityDirectoryListingFields,
  CommunityJoinMode,
  CommunityMemberType,
  CommunityMembership,
  CommunityNotice,
  CommunityPoll,
  CommunityPublicVisibilitySettings,
  CommunityResource,
  CommunityResourceAskType,
  CommunityResourceKind,
  CommunitySteward,
  CommunityStewardAction,
  CommunityStewardGroup,
  CommunityStewardRole,
  CommunityTrustLabel,
  CommunityVerificationTier,
} from '../types.ts';

export type CommunityManagementSection =
  | 'hub'
  | 'requests'
  | 'members'
  | 'info'
  | 'updates'
  | 'resources'
  | 'leadership'
  | 'disputes';

interface CommunityManagementProps {
  communityId: string;
  initialSection?: CommunityManagementSection;
  backSignal?: number;
  onHeaderChange?: (title: string, subtitle?: string) => void;
  onBack: () => void;
  onChanged?: () => void;
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return 'Just now';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} ${diffDay === 1 ? 'day' : 'days'} ago`;
  const diffWeek = Math.floor(diffDay / 7);
  if (diffWeek < 5) return `${diffWeek} ${diffWeek === 1 ? 'week' : 'weeks'} ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatLeaderRoleLabel(role: CommunityStewardRole, roleTitle?: string): string {
  if (roleTitle && roleTitle.trim()) return roleTitle.trim();
  if (role === 'founding_steward') return 'Community admin';
  if (role === 'elder_advisor') return 'Elder advisor';
  if (role === 'field_agent') return 'Field helper';
  return 'Community admin';
}

function formatTrustLabel(label: CommunityTrustLabel): string {
  if (label === 'official_record') return 'Official record';
  if (label === 'open_data') return 'Open data';
  if (label === 'estimated') return 'Estimated';
  return 'Community verified';
}

function formatAskTypeLabel(askType: CommunityResourceAskType): string {
  if (askType === 'needs_support') return 'Needs support';
  if (askType === 'open_to_investment') return 'Open to investment';
  if (askType === 'skills_wanted') return 'Skills wanted';
  if (askType === 'partnership') return 'Partnership';
  return '';
}

function formatResourceKindHeader(kind: CommunityResourceKind): string {
  if (kind === 'document') return 'DOCUMENT';
  if (kind === 'contact') return 'CONTACT';
  return 'OPPORTUNITY';
}

async function compressCommunityPhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose a photo file (JPG, PNG, or WebP).');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that photo.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not open that photo.'));
    el.src = dataUrl;
  });

  const maxEdge = 512;
  const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process that photo.');
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let quality = 0.82;
  let output = canvas.toDataURL('image/jpeg', quality);
  while (output.length > 165000 && quality > 0.35) {
    quality -= 0.12;
    output = canvas.toDataURL('image/jpeg', quality);
  }
  if (output.length > 195000) {
    throw new Error('That photo is still too large. Try a smaller image.');
  }
  return output;
}

const DEFAULT_PUBLIC_VISIBILITY: CommunityPublicVisibilitySettings = {
  visibleToNonMembers: false,
  showName: true,
  showLocation: true,
  showDescription: false,
  showRules: false,
  showNamedStewards: false,
  showMemberCounts: false,
  showHeritageMap: false,
};

function formatStewardGroupLabel(group?: CommunityStewardGroup): string {
  if (group === 'elders') return 'Elders';
  if (group === 'women') return 'Women';
  if (group === 'youth') return 'Youth';
  return 'General';
}

function formatVerificationTierLabel(tier: CommunityVerificationTier): string {
  if (tier === 'verified') return 'Community verified';
  if (tier === 'community-confirmed') return 'Member confirmed';
  return 'Self-reported';
}

function formatActionTypeLabel(actionType: CommunityStewardAction['actionType']): string {
  switch (actionType) {
    case 'activate_community':
      return 'Activate community';
    case 'update_rules':
      return 'Update community rules';
    case 'cross_community_share':
      return 'Public visibility change';
    case 'appoint_steward':
      return 'Add leader';
    case 'remove_steward':
      return 'Remove leader';
    case 'confirm_member':
      return 'Approve member';
    case 'remove_member':
      return 'Remove member';
    case 'approve_verification':
      return 'Verify record';
    case 'moderate_notice':
      return 'Moderate post';
    case 'resolve_dispute':
      return 'Decide dispute';
    default:
      return 'Community decision';
  }
}

function getSectionHeaderTitle(section: CommunityManagementSection): string {
  switch (section) {
    case 'requests':
      return 'Join requests';
    case 'members':
      return 'Members';
    case 'info':
      return 'Community information';
    case 'updates':
      return 'Updates';
    case 'resources':
      return 'Resources';
    case 'leadership':
      return 'Leadership and decisions';
    case 'disputes':
      return 'Disputes to decide';
    default:
      return 'Manage community';
  }
}

export const CommunityManagement: React.FC<CommunityManagementProps> = ({
  communityId,
  initialSection = 'hub',
  backSignal = 0,
  onHeaderChange,
  onBack,
  onChanged,
}) => {
  const { currentUser } = useAuth();
  const [section, setSection] = useState<CommunityManagementSection>(initialSection);
  const [workspace, setWorkspace] = useState<CommunityWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Join requests state
  const [verifyCheckedMap, setVerifyCheckedMap] = useState<Record<string, boolean>>({});

  // Field helper verify-with-note modal state
  const [verifyRecordTarget, setVerifyRecordTarget] = useState<{
    targetCollection: 'memberships' | 'verifications';
    targetId: string;
    title: string;
    subtitle: string;
  } | null>(null);
  const [verifyEvidenceNote, setVerifyEvidenceNote] = useState('');

  // Members state
  const [memberSearch, setMemberSearch] = useState('');
  const [memberActionTarget, setMemberActionTarget] = useState<CommunityMembership | null>(null);
  const [removeMemberTarget, setRemoveMemberTarget] = useState<CommunityMembership | null>(null);
  const [removeMemberReason, setRemoveMemberReason] = useState('');
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteMemberType, setInviteMemberType] = useState<CommunityMemberType>('resident');
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  // Community info form state
  const [infoName, setInfoName] = useState('');
  const [infoAbout, setInfoAbout] = useState('');
  const [infoPhotoUrl, setInfoPhotoUrl] = useState('');
  const [infoJoinMode, setInfoJoinMode] = useState<CommunityJoinMode>('request');
  const [infoSaved, setInfoSaved] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Rules & non-member public visibility state (in Info)
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const [showProposeRulesModal, setShowProposeRulesModal] = useState(false);
  const [draftRulesText, setDraftRulesText] = useState('');
  const [draftRulesSummary, setDraftRulesSummary] = useState('');
  const [draftRulesClause, setDraftRulesClause] = useState('');
  const [visibilityExpanded, setVisibilityExpanded] = useState(false);
  const [draftVisibility, setDraftVisibility] = useState<CommunityPublicVisibilitySettings>(
    DEFAULT_PUBLIC_VISIBILITY,
  );

  // Updates state
  const [updatesTab, setUpdatesTab] = useState<'announcements' | 'posts'>('announcements');
  const [postsFilter, setPostsFilter] = useState<'all' | 'reported'>('all');
  const [showAnnouncementModal, setShowAnnouncementModal] = useState(false);
  const [editingAnnouncement, setEditingAnnouncement] = useState<CommunityNotice | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annText, setAnnText] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [removeNoticeTarget, setRemoveNoticeTarget] = useState<CommunityNotice | null>(null);
  const [removeNoticeReason, setRemoveNoticeReason] = useState('');
  const [moderateNoticeTarget, setModerateNoticeTarget] = useState<CommunityNotice | null>(null);
  const [modDecision, setModDecision] = useState<'approved' | 'flagged' | 'removed'>('approved');
  const [modRulesClause, setModRulesClause] = useState('');
  const [modReasonNote, setModReasonNote] = useState('');

  // Resources & Organisations state
  const [resourceFilter, setResourceFilter] = useState<'all' | CommunityResourceKind>('all');
  const [showResourceModal, setShowResourceModal] = useState(false);
  const [editingResource, setEditingResource] = useState<CommunityResource | null>(null);
  const [resKind, setResKind] = useState<CommunityResourceKind>('document');
  const [resTitle, setResTitle] = useState('');
  const [resDesc, setResDesc] = useState('');
  const [resDocUrl, setResDocUrl] = useState('');
  const [resContactUid, setResContactUid] = useState('');
  const [resContactName, setResContactName] = useState('');
  const [resContactDetails, setResContactDetails] = useState('');
  const [resAskType, setResAskType] = useState<CommunityResourceAskType>('needs_support');
  const [resTrustLabel, setResTrustLabel] = useState<CommunityTrustLabel>('community_verified');
  const [resLandOrLeaders, setResLandOrLeaders] = useState(false);
  const [sendBackTarget, setSendBackTarget] = useState<CommunityResource | null>(null);
  const [sendBackNote, setSendBackNote] = useState('');
  const [removeResourceTarget, setRemoveResourceTarget] = useState<CommunityResource | null>(null);

  const [showAddOrgModal, setShowAddOrgModal] = useState(false);
  const [orgKind, setOrgKind] = useState<'organisation' | 'enterprise'>('organisation');
  const [orgName, setOrgName] = useState('');
  const [orgRoleOrCraft, setOrgRoleOrCraft] = useState('');
  const [orgSkills, setOrgSkills] = useState('');
  const [orgLocality, setOrgLocality] = useState('');
  const [orgContactNote, setOrgContactNote] = useState('');
  const [orgBio, setOrgBio] = useState('');
  const [orgTier, setOrgTier] = useState<CommunityVerificationTier>('community-confirmed');
  const [orgEvidenceNote, setOrgEvidenceNote] = useState('');
  const [orgListed, setOrgListed] = useState(true);
  const [orgTierTarget, setOrgTierTarget] = useState<CommunityDirectoryEntry | null>(null);
  const [orgNextTier, setOrgNextTier] = useState<CommunityVerificationTier>('community-confirmed');
  const [orgNextEvidenceNote, setOrgNextEvidenceNote] = useState('');

  // Leadership, polls & audit log state
  const [showAddLeaderModal, setShowAddLeaderModal] = useState(false);
  const [leaderCandidateUid, setLeaderCandidateUid] = useState('');
  const [leaderRole, setLeaderRole] = useState<'steward' | 'elder_advisor' | 'field_agent'>('steward');
  const [leaderRoleTitle, setLeaderRoleTitle] = useState('');
  const [leaderGroup, setLeaderGroup] = useState<CommunityStewardGroup>('general');
  const [editLeaderTarget, setEditLeaderTarget] = useState<CommunitySteward | null>(null);
  const [editLeaderRole, setEditLeaderRole] = useState<CommunityStewardRole>('steward');
  const [editLeaderTitle, setEditLeaderTitle] = useState('');
  const [editLeaderGroup, setEditLeaderGroup] = useState<CommunityStewardGroup>('general');
  const [leaderActionReason, setLeaderActionReason] = useState('');
  const [showNewPollModal, setShowNewPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollClosesNote, setPollClosesNote] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [expandedPollResults, setExpandedPollResults] = useState<Record<string, boolean>>({});
  const [auditFilter, setAuditFilter] = useState<'all' | 'waiting' | 'executed' | 'rejected'>('all');

  const lastBackSignalRef = useRef(backSignal);

  const loadWorkspace = useCallback(async () => {
    if (!currentUser?.uid || !communityId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getCommunityWorkspaceFs(currentUser.uid, communityId);
      setWorkspace(data);
      setInfoName(data.community.name);
      setInfoAbout(data.community.description || '');
      setInfoPhotoUrl(data.community.photoUrl || '');
      setInfoJoinMode(data.community.joinMode || 'request');
      setDraftVisibility(
        data.community.publicProfileSettings ||
          data.publicProfile?.visibility ||
          DEFAULT_PUBLIC_VISIBILITY,
      );
    } catch (err) {
      setLoadError(formatFirestoreUiError(err, 'We could not load management tools. Check your connection and try again.'));
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid, communityId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const isGovSteward = Boolean(
    workspace?.mySteward &&
      workspace.mySteward.status === 'active' &&
      workspace.mySteward.role !== 'field_agent',
  );
  const isFieldAgent = Boolean(
    workspace?.mySteward &&
      workspace.mySteward.status === 'active' &&
      workspace.mySteward.role === 'field_agent',
  );
  const isPlaceApprover = Boolean(workspace?.isPlaceApprover);
  const isFieldAgentOnly = isFieldAgent && !isGovSteward && !isPlaceApprover;
  const canAccessManagement = isGovSteward || isPlaceApprover || isFieldAgent;

  // Sync shell header title + subtitle
  useEffect(() => {
    const communityName = workspace?.community.name || 'Community';
    const title = isFieldAgentOnly ? 'Verify records' : getSectionHeaderTitle(section);
    onHeaderChange?.(title, communityName);
  }, [section, isFieldAgentOnly, workspace?.community.name, onHeaderChange]);

  // Handle header back button clicks
  useEffect(() => {
    if (backSignal === lastBackSignalRef.current) return;
    lastBackSignalRef.current = backSignal;
    setBanner(null);
    if (isFieldAgentOnly) {
      onBack();
      return;
    }
    if (section === 'disputes') {
      setSection('leadership');
    } else if (section !== 'hub') {
      setSection('hub');
    } else {
      onBack();
    }
  }, [backSignal, section, isFieldAgentOnly, onBack]);

  const notifyChanged = useCallback(() => {
    window.dispatchEvent(new Event('geosmart:community-privacy-changed'));
    onChanged?.();
  }, [onChanged]);

  const community = workspace?.community;
  const placeShortName = useMemo(() => {
    if (!community) return 'this place';
    return community.village || community.district || community.region || community.name;
  }, [community]);

  const placeFullLabel = useMemo(() => {
    if (!community) return '';
    return [community.village, community.district, community.region, community.country]
      .filter((s) => Boolean(s && s.trim()))
      .join(', ');
  }, [community]);

  const pendingMembers = useMemo(
    () => (workspace?.memberships || []).filter((m) => m.status === 'pending'),
    [workspace?.memberships],
  );

  const confirmedMembers = useMemo(
    () =>
      (workspace?.memberships || [])
        .filter((m) => m.status === 'confirmed')
        .sort((a, b) => a.personDisplayName.localeCompare(b.personDisplayName)),
    [workspace?.memberships],
  );

  const activeStewards = useMemo(
    () => (workspace?.stewards || []).filter((s) => s.status === 'active'),
    [workspace?.stewards],
  );

  const govStewards = useMemo(
    () => activeStewards.filter((s) => s.role !== 'field_agent'),
    [activeStewards],
  );

  const stewardByUid = useMemo(() => {
    const map = new Map<string, CommunitySteward>();
    for (const s of activeStewards) {
      map.set(s.personUid, s);
    }
    return map;
  }, [activeStewards]);

  const memberNameByUid = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of workspace?.memberships || []) {
      map.set(m.personUid, m.personDisplayName);
    }
    for (const s of workspace?.stewards || []) {
      if (!map.has(s.personUid)) map.set(s.personUid, s.personDisplayName);
    }
    return map;
  }, [workspace?.memberships, workspace?.stewards]);

  const allActions = useMemo(() => workspace?.actions || [], [workspace?.actions]);

  const pendingLeaderProposals = useMemo(
    () =>
      allActions.filter(
        (a) =>
          a.actionType === 'appoint_steward' &&
          (a.status === 'proposed' || a.status === 'approved'),
      ),
    [allActions],
  );

  const otherPendingDualActions = useMemo(
    () =>
      allActions.filter(
        (a) =>
          a.actionType !== 'appoint_steward' &&
          (a.status === 'proposed' || a.status === 'approved'),
      ),
    [allActions],
  );

  const pendingActivationProposal = useMemo(
    () => otherPendingDualActions.find((a) => a.actionType === 'activate_community') || null,
    [otherPendingDualActions],
  );

  const pendingRulesProposal = useMemo(
    () => otherPendingDualActions.find((a) => a.actionType === 'update_rules') || null,
    [otherPendingDualActions],
  );

  const pendingVisibilityProposal = useMemo(
    () => otherPendingDualActions.find((a) => a.actionType === 'cross_community_share') || null,
    [otherPendingDualActions],
  );

  const vouchAnomalies = useMemo(() => workspace?.vouchAnomalies || [], [workspace?.vouchAnomalies]);

  const openDisputes = useMemo(
    () =>
      (workspace?.disputes || []).filter(
        (d) => d.status === 'open' || d.status === 'contested' || d.status === 'under_review',
      ),
    [workspace?.disputes],
  );

  const orgDirectoryEntries = useMemo(
    () => (workspace?.directoryEntries || []).filter((e) => e.entryKind !== 'person'),
    [workspace?.directoryEntries],
  );

  const unverifiedCommunityRecords = useMemo(
    () => (workspace?.verifications || []).filter((v) => v.tier !== 'verified'),
    [workspace?.verifications],
  );

  const missingStewardGroups = useMemo(() => {
    const present = new Set(govStewards.map((s) => s.stewardGroup || 'general'));
    const missing: string[] = [];
    if (!present.has('elders')) missing.push('Elders');
    if (!present.has('women')) missing.push('Women');
    if (!present.has('youth')) missing.push('Youth');
    return missing;
  }, [govStewards]);

  const filteredAuditActions = useMemo(() => {
    if (auditFilter === 'waiting') {
      return allActions.filter((a) => a.status === 'proposed' || a.status === 'approved');
    }
    if (auditFilter === 'executed') {
      return allActions.filter((a) => a.status === 'executed');
    }
    if (auditFilter === 'rejected') {
      return allActions.filter((a) => a.status === 'rejected');
    }
    return allActions;
  }, [allActions, auditFilter]);

  const waitingResources = useMemo(
    () => (workspace?.resources || []).filter((r) => r.status === 'waiting_approval'),
    [workspace?.resources],
  );

  const publishedAnnouncements = useMemo(
    () =>
      (workspace?.notices || []).filter(
        (n) => n.status === 'published' && n.category === 'announcement',
      ),
    [workspace?.notices],
  );

  const publishedMemberPosts = useMemo(
    () =>
      (workspace?.notices || []).filter(
        (n) => n.status === 'published' && n.category !== 'announcement',
      ),
    [workspace?.notices],
  );

  const reportedNotices = useMemo(
    () =>
      publishedMemberPosts.filter(
        (n) => n.reportCount > 0 || n.moderationState === 'flagged',
      ),
    [publishedMemberPosts],
  );

  const displayedMemberPosts = useMemo(
    () => (postsFilter === 'reported' ? reportedNotices : publishedMemberPosts),
    [postsFilter, reportedNotices, publishedMemberPosts],
  );

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return confirmedMembers;
    return confirmedMembers.filter((m) => {
      const stew = stewardByUid.get(m.personUid);
      const roleText = stew ? formatLeaderRoleLabel(stew.role, stew.roleTitle) : 'member';
      return (
        m.personDisplayName.toLowerCase().includes(q) ||
        roleText.toLowerCase().includes(q) ||
        (m.declaredOrigin || '').toLowerCase().includes(q)
      );
    });
  }, [confirmedMembers, memberSearch, stewardByUid]);

  const filteredResources = useMemo(() => {
    const list = workspace?.resources || [];
    if (resourceFilter === 'all') return list;
    return list.filter((r) => r.resourceKind === resourceFilter);
  }, [workspace?.resources, resourceFilter]);

  const candidateMembersForLeadership = useMemo(() => {
    const existingStewUids = new Set((workspace?.stewards || []).map((s) => s.personUid));
    const pendingTargetUids = new Set(pendingLeaderProposals.map((a) => a.targetId));
    return confirmedMembers.filter(
      (m) => !existingStewUids.has(m.personUid) && !pendingTargetUids.has(m.personUid),
    );
  }, [confirmedMembers, workspace?.stewards, pendingLeaderProposals]);

  // Actions
  const handleApproveRequest = async (member: CommunityMembership) => {
    if (!currentUser?.uid) return;
    const key = `approve-${member.personUid}`;
    setBusyKey(key);
    setBanner(null);
    try {
      const verifyOrigin = verifyCheckedMap[member.personUid] === true;
      await approveJoinRequestDirectFs(currentUser.uid, communityId, member.personUid, {
        verifyOrigin,
        evidenceNote: verifyOrigin ? `Confirmed as from ${placeShortName} on approval` : undefined,
      });
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: verifyOrigin
          ? `${member.personDisplayName} joined and is marked Community verified.`
          : `${member.personDisplayName} is now a member.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not approve that request. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeclineRequest = async (member: CommunityMembership) => {
    if (!currentUser?.uid) return;
    const key = `decline-${member.personUid}`;
    setBusyKey(key);
    setBanner(null);
    try {
      await declineJoinRequestSilentFs(currentUser.uid, communityId, member.personUid);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Request declined.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not decline that request. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleVerifyMember = async (member: CommunityMembership) => {
    if (!currentUser?.uid) return;
    setBusyKey(`verify-${member.personUid}`);
    setBanner(null);
    setMemberActionTarget(null);
    try {
      await verifyMemberAsFromOriginFs(
        currentUser.uid,
        communityId,
        member.personUid,
        `Confirmed as from ${placeShortName} by a community administrator`,
      );
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: `${member.personDisplayName} is now Community verified.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not verify that member. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmRemoveMember = async () => {
    if (!currentUser?.uid || !removeMemberTarget) return;
    setBusyKey(`remove-member-${removeMemberTarget.personUid}`);
    setBanner(null);
    try {
      const removedName = removeMemberTarget.personDisplayName;
      if (govStewards.length >= 2) {
        const reason = removeMemberReason.trim();
        if (reason.length < 3) {
          setBanner({
            kind: 'error',
            text: 'Add a short reason so a second community administrator can review and agree.',
          });
          setBusyKey(null);
          return;
        }
        await proposeStewardActionFs(currentUser.uid, communityId, {
          actionType: 'remove_member',
          targetCollection: 'memberships',
          targetId: removeMemberTarget.personUid,
          summary: `Remove ${removedName} from the community: ${reason}`,
          rulesClause: 'Community membership removal',
          proposedData: {
            targetName: removedName,
          },
        });
        setRemoveMemberTarget(null);
        setRemoveMemberReason('');
        await loadWorkspace();
        notifyChanged();
        setBanner({
          kind: 'success',
          text: `Removal proposal for ${removedName} sent. A second administrator must agree in Leadership and decisions.`,
        });
      } else {
        await removeConfirmedMemberDirectFs(
          currentUser.uid,
          communityId,
          removeMemberTarget.personUid,
        );
        setRemoveMemberTarget(null);
        setRemoveMemberReason('');
        await loadWorkspace();
        notifyChanged();
        setBanner({
          kind: 'success',
          text: `${removedName} was removed from this community.`,
        });
      }
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not remove that member. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateInvite = async () => {
    if (!currentUser?.uid) return;
    setBusyKey('create-invite');
    setBanner(null);
    try {
      await createCommunityInviteLinkFs(currentUser.uid, communityId, inviteMemberType);
      await loadWorkspace();
      setBanner({ kind: 'success', text: 'Invitation link created.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not create an invitation link. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyInviteLink = async (inviteId: string) => {
    const url = `${window.location.origin}/?communityInvite=${encodeURIComponent(
      `${communityId}:${inviteId}`,
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteId(inviteId);
      window.setTimeout(() => setCopiedInviteId((cur) => (cur === inviteId ? null : cur)), 2500);
    } catch {
      setBanner({ kind: 'error', text: 'Copy failed. Select and copy the link manually.' });
    }
  };

  const handleDeactivateInvite = async (inviteId: string) => {
    setBusyKey(`deactivate-invite-${inviteId}`);
    setBanner(null);
    try {
      await deactivateCommunityInviteFs(communityId, inviteId);
      await loadWorkspace();
      setBanner({ kind: 'success', text: 'Invitation link turned off.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not turn off that link. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handlePhotoFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBanner(null);
    try {
      const compressed = await compressCommunityPhoto(file);
      setInfoPhotoUrl(compressed);
      setInfoSaved(false);
    } catch (err) {
      console.error('Could not process community photo:', err);
      setBanner({
        kind: 'error',
        text: 'We could not use that photo. Try choosing a smaller JPG or PNG image.',
      });
    }
  };

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setBusyKey('save-info');
    setBanner(null);
    setInfoSaved(false);
    try {
      await updateCommunityInfoFs(currentUser.uid, communityId, {
        name: infoName,
        description: infoAbout,
        photoUrl: infoPhotoUrl,
        joinMode: infoJoinMode,
      });
      await loadWorkspace();
      notifyChanged();
      setInfoSaved(true);
      setBanner({ kind: 'success', text: 'Saved.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not save those changes. Check your connection and try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const openNewAnnouncement = () => {
    setEditingAnnouncement(null);
    setAnnTitle('');
    setAnnText('');
    setAnnPinned(false);
    setShowAnnouncementModal(true);
  };

  const openEditAnnouncement = (notice: CommunityNotice) => {
    setEditingAnnouncement(notice);
    setAnnTitle(notice.title);
    setAnnText(notice.text);
    setAnnPinned(Boolean(notice.pinned));
    setShowAnnouncementModal(true);
  };

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setBusyKey('save-announcement');
    setBanner(null);
    try {
      if (editingAnnouncement) {
        await stewardUpdateAnnouncementFs(communityId, editingAnnouncement.id, {
          title: annTitle,
          text: annText,
          pinned: annPinned,
        });
      } else {
        await stewardCreateAnnouncementFs(currentUser.uid, communityId, {
          title: annTitle,
          text: annText,
          pinned: annPinned,
        });
      }
      setShowAnnouncementModal(false);
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: editingAnnouncement ? 'Announcement updated.' : 'Announcement posted.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not save that announcement. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleTogglePin = async (notice: CommunityNotice) => {
    setBusyKey(`pin-${notice.id}`);
    setBanner(null);
    try {
      await stewardTogglePinAnnouncementFs(communityId, notice.id, !notice.pinned);
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: notice.pinned ? 'Announcement unpinned.' : 'Announcement pinned to top.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not update that announcement. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmRemoveNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !removeNoticeTarget) return;
    setBusyKey(`remove-notice-${removeNoticeTarget.id}`);
    setBanner(null);
    try {
      await stewardRemoveNoticeDirectFs(
        currentUser.uid,
        communityId,
        removeNoticeTarget.id,
        removeNoticeReason.trim() || 'Removed by community administrator',
      );
      setRemoveNoticeTarget(null);
      setRemoveNoticeReason('');
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Removed.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not remove that item. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const openAddResource = () => {
    setEditingResource(null);
    setResKind(resourceFilter === 'all' ? 'document' : resourceFilter);
    setResTitle('');
    setResDesc('');
    setResDocUrl('');
    setResContactUid('');
    setResContactName('');
    setResContactDetails('');
    setResAskType('needs_support');
    setResTrustLabel('community_verified');
    setResLandOrLeaders(false);
    setShowResourceModal(true);
  };

  const openEditResource = (res: CommunityResource) => {
    setEditingResource(res);
    setResKind(res.resourceKind);
    setResTitle(res.title);
    setResDesc(res.description);
    setResDocUrl(res.documentUrl || '');
    setResContactUid(res.contactUid || '');
    setResContactName(res.contactName || '');
    setResContactDetails(res.contactDetails || '');
    setResAskType(res.askType || 'needs_support');
    setResTrustLabel(res.trustLabel);
    setResLandOrLeaders(Boolean(res.involvesLandOrLeaders));
    setShowResourceModal(true);
  };

  const handleSaveResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setBusyKey('save-resource');
    setBanner(null);
    try {
      const payload = {
        resourceKind: resKind,
        title: resTitle,
        description: resDesc,
        documentUrl: resKind === 'document' ? resDocUrl : '',
        contactName: resKind === 'contact' ? resContactName : '',
        contactDetails: resKind === 'contact' ? resContactDetails : '',
        contactUid: resKind === 'contact' ? resContactUid : '',
        askType: resKind === 'opportunity' ? resAskType : ('' as CommunityResourceAskType),
        trustLabel: resTrustLabel,
        involvesLandOrLeaders: resLandOrLeaders,
      };
      if (editingResource) {
        await updateCommunityResourceFs(communityId, editingResource.id, payload);
      } else {
        await createCommunityResourceFs(currentUser.uid, communityId, payload);
      }
      setShowResourceModal(false);
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: resLandOrLeaders
          ? 'Saved and sent for approval before publishing.'
          : editingResource
            ? 'Resource updated.'
            : 'Resource published.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not save that resource. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveResource = async (res: CommunityResource) => {
    if (!currentUser?.uid) return;
    setBusyKey(`approve-res-${res.id}`);
    setBanner(null);
    try {
      await approveCommunityResourceFs(currentUser.uid, communityId, res.id);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: `"${res.title}" is now published.` });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'Only the place approver can approve this resource.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendBackResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendBackTarget) return;
    setBusyKey(`sendback-res-${sendBackTarget.id}`);
    setBanner(null);
    try {
      await sendBackCommunityResourceFs(communityId, sendBackTarget.id, sendBackNote);
      setSendBackTarget(null);
      setSendBackNote('');
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Sent back with your note.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not send that resource back. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmRemoveResource = async () => {
    if (!removeResourceTarget) return;
    setBusyKey(`remove-res-${removeResourceTarget.id}`);
    setBanner(null);
    try {
      await removeCommunityResourceFs(communityId, removeResourceTarget.id);
      setRemoveResourceTarget(null);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Resource removed.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not remove that resource. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const openAddLeaderModalForMember = (preselectUid?: string) => {
    setLeaderCandidateUid(preselectUid || candidateMembersForLeadership[0]?.personUid || '');
    setLeaderRole('steward');
    setLeaderRoleTitle('');
    setLeaderGroup('general');
    setShowAddLeaderModal(true);
  };

  const handleProposeLeader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    const candidate = confirmedMembers.find((m) => m.personUid === leaderCandidateUid);
    if (!candidate) {
      setBanner({ kind: 'error', text: 'Choose a confirmed member first.' });
      return;
    }
    setBusyKey('propose-leader');
    setBanner(null);
    try {
      await proposeNewLeaderFs(currentUser.uid, communityId, {
        targetUid: candidate.personUid,
        targetName: candidate.personDisplayName,
        role: leaderRole,
        roleTitle: leaderRoleTitle,
        stewardGroup: leaderGroup,
      });
      setShowAddLeaderModal(false);
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: `${candidate.personDisplayName} added as Waiting for approval.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not propose that leader. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveLeaderProposal = async (action: CommunityStewardAction) => {
    if (!currentUser?.uid) return;
    setBusyKey(`approve-leader-${action.id}`);
    setBanner(null);
    try {
      await approveProposedLeaderFs(currentUser.uid, communityId, action.id);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Leader approved.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not approve that leader. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeclineLeaderProposal = async (action: CommunityStewardAction) => {
    if (!currentUser?.uid) return;
    setBusyKey(`decline-leader-${action.id}`);
    setBanner(null);
    try {
      await declineProposedLeaderFs(currentUser.uid, communityId, action.id);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Leader proposal declined.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not decline that proposal. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const openEditLeader = (leader: CommunitySteward) => {
    setEditLeaderTarget(leader);
    setEditLeaderRole(leader.role);
    setEditLeaderTitle(leader.roleTitle || '');
    setEditLeaderGroup(leader.stewardGroup || 'general');
    setLeaderActionReason('');
  };

  const handleSaveLeaderEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editLeaderTarget) return;
    setBusyKey(`edit-leader-${editLeaderTarget.personUid}`);
    setBanner(null);
    try {
      await editLeaderRoleFs(communityId, editLeaderTarget.personUid, {
        role: editLeaderRole,
        roleTitle: editLeaderTitle,
        stewardGroup: editLeaderGroup,
      });
      setEditLeaderTarget(null);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Leader role saved.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not save that leader role. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRemoveLeader = async () => {
    if (!currentUser?.uid || !editLeaderTarget) return;
    setBusyKey(`remove-leader-${editLeaderTarget.personUid}`);
    setBanner(null);
    try {
      const removedSelf = editLeaderTarget.personUid === currentUser.uid;
      if (removedSelf) {
        await stepDownAsStewardFs(
          currentUser.uid,
          communityId,
          leaderActionReason.trim() || undefined,
        );
        setEditLeaderTarget(null);
        setLeaderActionReason('');
        notifyChanged();
        onBack();
        return;
      }

      if (editLeaderTarget.role !== 'field_agent' && govStewards.length >= 2) {
        const reason = leaderActionReason.trim();
        if (reason.length < 3) {
          setBanner({
            kind: 'error',
            text: 'Add a short reason so another community administrator can agree.',
          });
          setBusyKey(null);
          return;
        }
        await proposeStewardActionFs(currentUser.uid, communityId, {
          actionType: 'remove_steward',
          targetCollection: 'stewards',
          targetId: editLeaderTarget.personUid,
          summary: `Remove ${editLeaderTarget.personDisplayName} from leadership: ${reason}`,
          rulesClause: 'Community leadership change',
          proposedData: {
            targetName: editLeaderTarget.personDisplayName,
          },
        });
        const targetName = editLeaderTarget.personDisplayName;
        setEditLeaderTarget(null);
        setLeaderActionReason('');
        await loadWorkspace();
        notifyChanged();
        setBanner({
          kind: 'success',
          text: `Proposal to remove ${targetName} from leadership sent for a second administrator to agree.`,
        });
        return;
      }

      await removeLeaderDirectFs(currentUser.uid, communityId, editLeaderTarget.personUid);
      setEditLeaderTarget(null);
      setLeaderActionReason('');
      notifyChanged();
      await loadWorkspace();
      setBanner({ kind: 'success', text: 'Leader role removed.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not remove that leader role. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setBusyKey('create-poll');
    setBanner(null);
    try {
      await createCommunityPollFs(currentUser.uid, communityId, {
        question: pollQuestion,
        closesNote: pollClosesNote,
        options: pollOptions,
      });
      setShowNewPollModal(false);
      setPollQuestion('');
      setPollClosesNote('');
      setPollOptions(['', '']);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Poll created.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not create that poll. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleClosePoll = async (poll: CommunityPoll) => {
    if (!currentUser?.uid) return;
    setBusyKey(`close-poll-${poll.id}`);
    setBanner(null);
    try {
      await closeCommunityPollFs(currentUser.uid, communityId, poll.id);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Poll closed.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not close that poll. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleFieldVerifyRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !verifyRecordTarget) return;
    setBusyKey(`field-verify-${verifyRecordTarget.targetId}`);
    setBanner(null);
    try {
      await verifyWithEvidenceNoteFs(currentUser.uid, communityId, {
        targetCollection: verifyRecordTarget.targetCollection,
        targetId: verifyRecordTarget.targetId,
        evidenceNote: verifyEvidenceNote.trim(),
      });
      setVerifyRecordTarget(null);
      setVerifyEvidenceNote('');
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Record verified with your evidence note.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not verify that record. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleProposeActivation = async () => {
    if (!currentUser?.uid || !community) return;
    setBusyKey('propose-activation');
    setBanner(null);
    try {
      await proposeStewardActionFs(currentUser.uid, communityId, {
        actionType: 'activate_community',
        targetCollection: 'communities',
        targetId: communityId,
        summary: `Activate ${community.name} now that ${confirmedMembers.length} of ${community.activationThreshold} members have joined`,
        rulesClause: 'Community activation threshold',
        proposedData: {},
      });
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: 'Activation proposed. A second community administrator must agree to activate.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not propose community activation.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleApproveDualAction = async (action: CommunityStewardAction) => {
    if (!currentUser?.uid) return;
    setBusyKey(`approve-dual-${action.id}`);
    setBanner(null);
    try {
      await approveAndExecuteStewardActionFs(currentUser.uid, communityId, action.id);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Decision agreed and applied.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not apply that decision. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRejectDualAction = async (action: CommunityStewardAction) => {
    if (!currentUser?.uid) return;
    setBusyKey(`reject-dual-${action.id}`);
    setBanner(null);
    try {
      await rejectStewardActionFs(currentUser.uid, communityId, action.id);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Proposal declined.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not decline that proposal. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleProposeRulesChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !community) return;
    setBusyKey('propose-rules');
    setBanner(null);
    try {
      await proposeStewardActionFs(currentUser.uid, communityId, {
        actionType: 'update_rules',
        targetCollection: 'communities',
        targetId: communityId,
        summary: draftRulesSummary.trim() || 'Update published community rules',
        rulesClause: draftRulesClause.trim() || 'Published community rules',
        proposedData: {
          rulesText: draftRulesText.trim(),
          description: community.description,
        },
      });
      setShowProposeRulesModal(false);
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: 'Rule change proposed. A second community administrator must agree before it takes effect.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not propose that rule change. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleProposePublicVisibility = async () => {
    if (!currentUser?.uid) return;
    setBusyKey('propose-visibility');
    setBanner(null);
    try {
      await proposeStewardActionFs(currentUser.uid, communityId, {
        actionType: 'cross_community_share',
        targetCollection: 'communities',
        targetId: communityId,
        summary: draftVisibility.visibleToNonMembers
          ? 'Update what non-members can see on the public community profile'
          : 'Hide community profile from non-members',
        rulesClause: 'Community profile visibility to non-members',
        proposedData: {
          publicProfileSettings: draftVisibility,
        },
      });
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: 'Public visibility proposal saved. A second administrator must agree in Leadership and decisions.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not save that visibility proposal. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleMyPublicName = async () => {
    if (!currentUser?.uid || !workspace?.mySteward) return;
    const nextVal = !Boolean(workspace.mySteward.showNameOnProfile);
    setBusyKey('toggle-my-public-name');
    setBanner(null);
    try {
      await updateMyStewardProfileNameOptInFs(currentUser.uid, communityId, nextVal);
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: nextVal
          ? 'Your name can appear on the public community profile if enabled.'
          : 'Your name is hidden from the public community profile.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not update your name preference.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleModerateNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !moderateNoticeTarget) return;
    setBusyKey(`mod-notice-${moderateNoticeTarget.id}`);
    setBanner(null);
    try {
      await stewardModerateNoticeFs(currentUser.uid, communityId, moderateNoticeTarget.id, {
        decision: modDecision,
        rulesClause: modRulesClause.trim() || 'Published community rules',
        reasonNote: modReasonNote.trim() || 'Reviewed under community rules',
      });
      setModerateNoticeTarget(null);
      setModRulesClause('');
      setModReasonNote('');
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text:
          modDecision === 'removed'
            ? 'Post removed under community rules and recorded in the decision log.'
            : modDecision === 'flagged'
              ? 'Post kept flagged for review.'
              : 'Post approved and report cleared.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not save that review. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateOrgEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setBusyKey('create-org');
    setBanner(null);
    try {
      const listingFields: CommunityDirectoryListingFields = {
        showDisplayName: true,
        showSkills: Boolean(orgSkills.trim()),
        showMemberType: false,
        showRoleOrCraft: Boolean(orgRoleOrCraft.trim()),
        showLocality: Boolean(orgLocality.trim()),
        showHeritageOrigin: false,
        showBio: Boolean(orgBio.trim()),
        showLanguages: false,
        showContactNote: Boolean(orgContactNote.trim()),
      };
      await createStewardDirectoryOrgFs(currentUser.uid, communityId, {
        entryKind: orgKind,
        listed: orgListed,
        listingFields,
        displayName: orgName.trim(),
        skills: orgSkills.trim(),
        roleOrCraft: orgRoleOrCraft.trim(),
        locality: orgLocality.trim(),
        heritageOrigin: '',
        bio: orgBio.trim(),
        languages: [],
        contactNote: orgContactNote.trim(),
        verificationTier: orgTier,
        evidenceNote: orgEvidenceNote.trim() || undefined,
      });
      setShowAddOrgModal(false);
      setOrgName('');
      setOrgRoleOrCraft('');
      setOrgSkills('');
      setOrgLocality('');
      setOrgContactNote('');
      setOrgBio('');
      setOrgEvidenceNote('');
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Organisation added to the community directory.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not add that organisation. Try again.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleOrgListed = async (entry: CommunityDirectoryEntry) => {
    if (!currentUser?.uid) return;
    setBusyKey(`toggle-org-${entry.id}`);
    setBanner(null);
    try {
      await toggleStewardOrgVisibilityFs(currentUser.uid, communityId, entry.id, !entry.listed);
      await loadWorkspace();
      notifyChanged();
      setBanner({
        kind: 'success',
        text: entry.listed ? `${entry.displayName} hidden from members.` : `${entry.displayName} shown to members.`,
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not update that listing.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateOrgTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !orgTierTarget) return;
    setBusyKey(`tier-org-${orgTierTarget.id}`);
    setBanner(null);
    try {
      await updateStewardOrgVerificationFs(
        currentUser.uid,
        communityId,
        orgTierTarget.id,
        orgNextTier,
        orgNextEvidenceNote.trim(),
      );
      setOrgTierTarget(null);
      setOrgNextEvidenceNote('');
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: 'Verification level updated.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not update that verification level.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleWithdrawOrgEntry = async (entry: CommunityDirectoryEntry) => {
    if (!currentUser?.uid) return;
    setBusyKey(`withdraw-org-${entry.id}`);
    setBanner(null);
    try {
      await withdrawStewardOrgEntryFs(currentUser.uid, communityId, entry.id);
      await loadWorkspace();
      notifyChanged();
      setBanner({ kind: 'success', text: `${entry.displayName} removed from the directory.` });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: formatFirestoreUiError(err, 'We could not remove that listing.'),
      });
    } finally {
      setBusyKey(null);
    }
  };

  // Loading skeleton
  if (loading && !workspace) {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3 px-4 pt-2 pb-10">
        <div className="h-32 animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
        <div className="h-64 animate-pulse rounded-2xl border border-gs-border bg-gs-surface" />
      </div>
    );
  }

  // Error loading
  if (loadError && !workspace) {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3 px-4 pt-4 pb-10">
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-error-bg text-gs-error-fg">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-[15px] font-semibold text-gs-text">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white"
          >
            Try again
          </button>
        </div>
      </div>
    );
  }

  // Non-administrator guard (backend rules enforce every write too)
  if (!canAccessManagement || !community) {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3 px-4 pt-4 pb-10">
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="text-[17px] font-bold text-gs-text">Administrators only</h2>
          <p className="text-[14px] text-gs-muted">
            Only community administrators or field helpers can open management tools for this community.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white"
          >
            Back to community
          </button>
        </div>
      </div>
    );
  }

  // Scoped Field Helper view (can add verified evidence notes; no governance tools)
  if (isFieldAgentOnly) {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3 px-4 pt-2 pb-10">
        {banner && (
          <div
            role={banner.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-[13px] font-medium ${
              banner.kind === 'error'
                ? 'bg-gs-error-bg text-gs-error-fg'
                : 'bg-gs-success-bg text-gs-success-fg'
            }`}
          >
            {banner.kind === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 flex-1 break-words">{banner.text}</span>
            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setBanner(null)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex items-start gap-2.5 rounded-xl bg-gs-green-tint px-3.5 py-2.5 text-[13px] leading-[1.4] text-gs-text">
          <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-gs-green" aria-hidden="true" />
          <span>
            As a field helper, you can verify pending member requests and community records by adding an evidence note.
          </span>
        </div>

        <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
          <h2 className="text-[15px] font-bold text-gs-text">
            Join requests to verify ({pendingMembers.length})
          </h2>
          {pendingMembers.length === 0 ? (
            <p className="text-[13px] text-gs-muted">No pending join requests right now.</p>
          ) : (
            <div className="divide-y divide-gs-border">
              {pendingMembers.map((m) => (
                <div key={m.personUid} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold text-gs-text">
                      {m.personDisplayName}
                    </div>
                    <div className="text-[12px] text-gs-muted">
                      {m.memberType === 'extended' ? 'Extended member' : 'Resident'} ·{' '}
                      {formatVerificationTierLabel(m.verificationTier)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setVerifyRecordTarget({
                        targetCollection: 'memberships',
                        targetId: m.personUid,
                        title: m.personDisplayName,
                        subtitle: 'Pending join request',
                      });
                      setVerifyEvidenceNote('');
                    }}
                    className="h-11 shrink-0 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-white"
                  >
                    Verify with note
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
          <h2 className="text-[15px] font-bold text-gs-text">
            Community records to verify ({unverifiedCommunityRecords.length})
          </h2>
          {unverifiedCommunityRecords.length === 0 ? (
            <p className="text-[13px] text-gs-muted">All submitted community records are verified.</p>
          ) : (
            <div className="divide-y divide-gs-border">
              {unverifiedCommunityRecords.map((rec) => (
                <div key={rec.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold text-gs-text">
                      {`${rec.recordType.replace(/_/g, ' ')} · ${rec.recordId}`}
                    </div>
                    <div className="text-[12px] text-gs-muted">
                      {formatVerificationTierLabel(rec.tier)} · {rec.confirmedByUids.length} member{' '}
                      {rec.confirmedByUids.length === 1 ? 'confirmation' : 'confirmations'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setVerifyRecordTarget({
                        targetCollection: 'verifications',
                        targetId: rec.id,
                        title: `${rec.recordType.replace(/_/g, ' ')} · ${rec.recordId}`, 
                        subtitle: 'Community record',
                      });
                      setVerifyEvidenceNote('');
                    }}
                    className="h-11 shrink-0 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-white"
                  >
                    Verify with note
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {verifyRecordTarget && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="field-verify-title"
            onClick={(e) => {
              if (e.target === e.currentTarget && !busyKey) setVerifyRecordTarget(null);
            }}
          >
            <div className="w-full max-w-md rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4">
              <div>
                <h2 id="field-verify-title" className="text-[17px] font-bold text-gs-text">
                  Verify {verifyRecordTarget.title}
                </h2>
                <p className="mt-0.5 text-[13px] text-gs-muted">{verifyRecordTarget.subtitle}</p>
              </div>
              <form onSubmit={handleFieldVerifyRecord} className="space-y-3">
                <div>
                  <label className="mb-1 block text-[13px] font-bold text-gs-text">
                    Evidence note
                  </label>
                  <textarea
                    rows={3}
                    required
                    minLength={5}
                    maxLength={800}
                    value={verifyEvidenceNote}
                    onChange={(e) => setVerifyEvidenceNote(e.target.value)}
                    placeholder="Briefly note how you verified this (for example, met in person or checked local register)."
                    className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[14px] text-gs-text"
                  />
                </div>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => setVerifyRecordTarget(null)}
                    className="min-h-11 flex-1 rounded-[22px] border border-gs-border px-4 text-[14px] font-bold text-gs-text"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(busyKey)}
                    className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white disabled:opacity-50"
                  >
                    {busyKey ? 'Saving…' : 'Mark verified'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  const readyToActivate =
    isGovSteward &&
    community.status === 'forming' &&
    confirmedMembers.length >= community.activationThreshold;

  const totalWaitingItems =
    (isGovSteward
      ? pendingMembers.length +
        pendingLeaderProposals.length +
        otherPendingDualActions.length +
        reportedNotices.length +
        openDisputes.length +
        vouchAnomalies.length +
        (readyToActivate ? 1 : 0)
      : 0) + waitingResources.length;

  const canShowInsights =
    community.status === 'active' &&
    community.residentDisplayCount !== null &&
    community.extendedDisplayCount !== null;

  return (
    <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3 px-4 pt-2 pb-10">
      {/* Feedback banner (always icon + words) */}
      {banner && (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-[13px] font-medium ${
            banner.kind === 'error'
              ? 'bg-gs-error-bg text-gs-error-fg'
              : 'bg-gs-success-bg text-gs-success-fg'
          }`}
        >
          {banner.kind === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 flex-1 break-words">{banner.text}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => setBanner(null)}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-black/5"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* HUB VIEW: Manage community                                            */}
      {/* ===================================================================== */}
      {section === 'hub' && (
        <>
          {/* Waiting for you card */}
          <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 pt-3 pb-1">
            <h2 className="mb-1 text-[15px] font-bold text-gs-text">Waiting for you</h2>

            {totalWaitingItems === 0 ? (
              <div className="flex min-h-[52px] items-center gap-2.5 py-2 text-[14px] text-gs-muted">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-gs-success-fg" aria-hidden="true" />
                <span>Nothing waiting for your decision right now.</span>
              </div>
            ) : (
              <div className="divide-y divide-gs-border">
                {readyToActivate && (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setSection('info');
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      Ready to activate community
                    </span>
                    <span className="flex h-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-green px-2 text-[11px] font-bold text-white">
                      Ready
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                )}

                {isGovSteward && pendingMembers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setSection('requests');
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      Join requests
                    </span>
                    <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                      {pendingMembers.length}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                )}

                {waitingResources.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setSection('resources');
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      Resources waiting for approval
                    </span>
                    <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                      {waitingResources.length}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                )}

                {isGovSteward && pendingLeaderProposals.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setSection('leadership');
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      New leaders waiting for approval
                    </span>
                    <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                      {pendingLeaderProposals.length}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                )}

                {isGovSteward && otherPendingDualActions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setSection('leadership');
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      Decisions waiting for a 2nd admin
                    </span>
                    <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                      {otherPendingDualActions.length}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                )}

                {isGovSteward && openDisputes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setSection('disputes');
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      Disputes to decide
                    </span>
                    <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                      {openDisputes.length}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                )}

                {isGovSteward && reportedNotices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setUpdatesTab('posts');
                      setPostsFilter('reported');
                      setSection('updates');
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      Reported posts
                    </span>
                    <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                      {reportedNotices.length}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                )}

                {isGovSteward && vouchAnomalies.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setBanner(null);
                      setSection('requests');
                    }}
                    className="flex min-h-[52px] w-full items-center gap-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    <span className="min-w-0 flex-1 text-[15px] font-semibold text-gs-text">
                      Unusual vouching activity
                    </span>
                    <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                      {vouchAnomalies.length}
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Five management rows */}
          <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border">
            {isGovSteward && (
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  setSection(pendingMembers.length > 0 ? 'requests' : 'members');
                }}
                className="flex min-h-[60px] w-full items-center gap-2 py-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-gs-text">
                    Members and requests
                  </span>
                  <span className="block text-[12px] text-gs-muted">
                    Approve, verify and remove
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            )}

            {isGovSteward && (
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  setInfoSaved(false);
                  setSection('info');
                }}
                className="flex min-h-[60px] w-full items-center gap-2 py-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-gs-text">
                    Community information
                  </span>
                  <span className="block text-[12px] text-gs-muted">
                    Name, photo, about and place
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            )}

            {isGovSteward && (
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  setSection('updates');
                }}
                className="flex min-h-[60px] w-full items-center gap-2 py-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-gs-text">Updates</span>
                  <span className="block text-[12px] text-gs-muted">
                    Announcements and posts
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setBanner(null);
                setSection('resources');
              }}
              className="flex min-h-[60px] w-full items-center gap-2 py-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-gs-text">Resources</span>
                <span className="block text-[12px] text-gs-muted">
                  Documents, contacts and opportunities
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            </button>

            {isGovSteward && (
              <button
                type="button"
                onClick={() => {
                  setBanner(null);
                  setSection('leadership');
                }}
                className="flex min-h-[60px] w-full items-center gap-2 py-2 text-left transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-gs-text">
                    Leadership and decisions
                  </span>
                  <span className="block text-[12px] text-gs-muted">
                    Leaders, polls, disputes and audit log
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            )}
          </section>

          {/* Community insights — shown ONLY when large enough to keep individuals anonymous (Rules 13 & 15) */}
          {canShowInsights ? (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-gs-text">Community insights</h2>
                <span className="text-[12px] text-gs-muted">Counted separately</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-gs-bg p-3">
                  <div className="text-[12px] text-gs-muted">Residents</div>
                  <div className="mt-0.5 text-[20px] font-bold text-gs-text tabular-nums">
                    {community.residentDisplayCount}
                  </div>
                </div>
                <div className="rounded-xl bg-gs-bg p-3">
                  <div className="text-[12px] text-gs-muted">Extended members</div>
                  <div className="mt-0.5 text-[20px] font-bold text-gs-text tabular-nums">
                    {community.extendedDisplayCount}
                  </div>
                </div>
              </div>
            </section>
          ) : (
            <div className="flex items-center gap-2.5 rounded-xl bg-gs-green-tint px-3.5 py-2.5 text-[13px] leading-[1.35] text-gs-text">
              <Lock className="h-5 w-5 shrink-0 text-gs-green" strokeWidth={1.8} aria-hidden="true" />
              <span>
                Community insights appear once your community is large enough to keep people anonymous.
              </span>
            </div>
          )}
        </>
      )}

      {/* ===================================================================== */}
      {/* REQUESTS & MEMBERS VIEWS                                              */}
      {/* ===================================================================== */}
      {(section === 'requests' || section === 'members') && isGovSteward && (
        <>
          {/* Segmented toggle */}
          <div
            role="tablist"
            aria-label="Members and requests"
            className="flex h-11 gap-1 rounded-[22px] bg-gs-field p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={section === 'requests'}
              onClick={() => setSection('requests')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-[18px] text-[14px] transition ${
                section === 'requests'
                  ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                  : 'font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              <span>Requests</span>
              {pendingMembers.length > 0 && (
                <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-[9px] bg-gs-ochre px-1 text-[11px] font-bold text-white tabular-nums">
                  {pendingMembers.length}
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'members'}
              onClick={() => setSection('members')}
              className={`flex flex-1 items-center justify-center rounded-[18px] text-[14px] transition ${
                section === 'members'
                  ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                  : 'font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              Members
            </button>
          </div>

          {section === 'requests' ? (
            <>
              {vouchAnomalies.length > 0 && (
                <section className="rounded-2xl border border-gs-ochre/40 bg-gs-warning-bg p-3.5 space-y-2">
                  <div className="flex items-center gap-2 text-[14px] font-bold text-gs-warning-fg">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Unusual vouching activity ({vouchAnomalies.length})</span>
                  </div>
                  <div className="space-y-1.5">
                    {vouchAnomalies.map((an) => (
                      <div key={an.id} className="rounded-xl bg-gs-surface/80 px-3 py-2 text-[13px] text-gs-text">
                        <span className="font-semibold">{an.targetLabel}:</span>{' '}
                        <span className="text-gs-muted">{an.message}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {pendingMembers.length === 0 ? (
                <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-2.5">
                  <p className="text-[15px] font-semibold text-gs-text">No join requests right now</p>
                  <p className="text-[13px] text-gs-muted">
                    When someone asks to join {community.name}, their request will appear here.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSection('members')}
                    className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white"
                  >
                    View members
                  </button>
                </section>
              ) : (
                <div className="flex flex-col gap-3">
                  {pendingMembers.map((member) => {
                    const checked = verifyCheckedMap[member.personUid] === true;
                    const originLine = member.declaredOrigin?.trim()
                      ? member.memberType === 'extended'
                        ? `Lives away, says they are from ${member.declaredOrigin.trim()}`
                        : `Says they are from ${member.declaredOrigin.trim()}`
                      : member.memberType === 'extended'
                        ? `Lives away, says they are from ${placeShortName}`
                        : `Says they are from ${placeShortName}`;
                    const isWorking =
                      busyKey === `approve-${member.personUid}` ||
                      busyKey === `decline-${member.personUid}`;

                    return (
                      <article
                        key={member.personUid}
                        className="rounded-2xl border border-gs-border bg-gs-surface p-3.5"
                      >
                        <div className="flex items-center gap-3">
                          <div
                            aria-hidden="true"
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[16px] font-bold text-gs-green"
                          >
                            {getInitials(member.personDisplayName)}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[15px] font-bold text-gs-text">
                              {member.personDisplayName}
                            </div>
                            <div className="text-[13px] text-gs-muted break-words">{originLine}</div>
                          </div>
                        </div>

                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          disabled={isWorking}
                          onClick={() =>
                            setVerifyCheckedMap((prev) => ({
                              ...prev,
                              [member.personUid]: !checked,
                            }))
                          }
                          className="mt-1 flex min-h-11 w-full items-center gap-2.5 text-left text-[14px] text-gs-text"
                        >
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-2 transition ${
                              checked
                                ? 'border-gs-green bg-gs-green text-white'
                                : 'border-gs-muted bg-gs-surface'
                            }`}
                          >
                            {checked && <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />}
                          </span>
                          <span>Also verify as from {placeShortName}</span>
                        </button>

                        <div className="mt-1.5 flex gap-2.5">
                          <button
                            type="button"
                            disabled={isWorking}
                            onClick={() => void handleApproveRequest(member)}
                            className="h-11 flex-1 rounded-[22px] bg-gs-green text-[15px] font-bold text-white disabled:opacity-50"
                          >
                            {busyKey === `approve-${member.personUid}` ? 'Approving…' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            disabled={isWorking}
                            onClick={() => void handleDeclineRequest(member)}
                            className="h-11 flex-1 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface text-[15px] font-bold text-gs-green disabled:opacity-50"
                          >
                            {busyKey === `decline-${member.personUid}` ? 'Declining…' : 'Decline'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <p className="text-[13px] leading-[1.4] text-gs-muted">
                Verified members get the Community verified label. Declined people are not notified.
              </p>
            </>
          ) : (
            <>
              {/* Search bar */}
              <label className="flex h-12 items-center gap-2 rounded-[24px] bg-gs-field px-3.5 text-gs-muted focus-within:ring-2 focus-within:ring-gs-green">
                <Search className="h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                <input
                  type="search"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search members"
                  aria-label="Search members"
                  className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-gs-text outline-none"
                />
                {memberSearch && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setMemberSearch('')}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-gs-muted hover:text-gs-text"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </label>

              {/* Members card list */}
              {filteredMembers.length === 0 ? (
                <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-1.5">
                  <p className="text-[15px] font-semibold text-gs-text">No matching members</p>
                  <p className="text-[13px] text-gs-muted">Try a different name or invite someone new.</p>
                </section>
              ) : (
                <section className="rounded-2xl border border-gs-border bg-gs-surface pl-3.5 pr-1.5 divide-y divide-gs-border">
                  {filteredMembers.map((member) => {
                    const steward = stewardByUid.get(member.personUid);
                    const isVerified = member.verificationTier === 'verified';
                    return (
                      <div
                        key={member.personUid}
                        className="flex min-h-[72px] items-center gap-3 py-2"
                      >
                        <div
                          aria-hidden="true"
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[14px] font-bold text-gs-green"
                        >
                          {getInitials(member.personDisplayName)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[15px] font-bold text-gs-text">
                            {member.personDisplayName}
                            {member.personUid === currentUser?.uid ? ' (You)' : ''}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            {steward ? (
                              <span className="inline-block rounded-xl bg-gs-green-tint px-2 py-0.5 text-[11px] font-bold text-gs-green">
                                {formatLeaderRoleLabel(steward.role, steward.roleTitle)}
                              </span>
                            ) : (
                              <span className="text-[12px] text-gs-muted">
                                {member.memberType === 'extended' ? 'Extended member' : 'Resident'}
                              </span>
                            )}
                            {isVerified && (
                              <span className="inline-flex items-center gap-1 rounded-xl bg-gs-success-bg px-2 py-0.5 text-[11px] font-bold text-gs-success-fg">
                                <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                                <span>Community verified</span>
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`More options for ${member.personDisplayName}`}
                          onClick={() => setMemberActionTarget(member)}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text"
                        >
                          <MoreVertical className="h-5 w-5" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </section>
              )}

              <p className="text-[13px] leading-[1.4] text-gs-muted">
                Removing someone takes them out of the community. It does not delete their account.
              </p>

              <button
                type="button"
                onClick={() => setShowInviteModal(true)}
                className="h-[52px] w-full rounded-[26px] bg-gs-green text-[15px] font-bold text-white"
              >
                Invite people
              </button>
            </>
          )}
        </>
      )}

      {/* ===================================================================== */}
      {/* COMMUNITY INFORMATION VIEW                                            */}
      {/* ===================================================================== */}
      {section === 'info' && isGovSteward && (
        <div className="flex flex-col gap-3">
          {/* Activation progress card while forming (Rules 14 & 15) */}
          {community.status === 'forming' && (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-bold text-gs-text">Activation progress</h2>
                  <p className="mt-0.5 text-[13px] text-gs-muted">
                    Directory, notice board, and member counts unlock once {community.activationThreshold} confirmed members join and two leaders agree to activate.
                  </p>
                </div>
                <span className="shrink-0 rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[11px] font-bold text-gs-warning-fg">
                  Forming
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-semibold text-gs-text">Confirmed members</span>
                  <span className="font-bold text-gs-text tabular-nums">
                    {confirmedMembers.length} of {community.activationThreshold}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-gs-field">
                  <div
                    className="h-full rounded-full bg-gs-green transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (confirmedMembers.length / Math.max(1, community.activationThreshold)) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              </div>

              {confirmedMembers.length >= community.activationThreshold ? (
                pendingActivationProposal ? (
                  <div className="rounded-xl bg-gs-bg p-3 space-y-2">
                    <p className="text-[13px] font-semibold text-gs-text">
                      Activation has been proposed
                    </p>
                    {currentUser?.uid &&
                    !pendingActivationProposal.approverStewardUids.includes(currentUser.uid) ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyKey === `approve-dual-${pendingActivationProposal.id}`}
                          onClick={() => void handleApproveDualAction(pendingActivationProposal)}
                          className="h-11 flex-1 rounded-[22px] bg-gs-green text-[14px] font-bold text-white disabled:opacity-50"
                        >
                          {busyKey === `approve-dual-${pendingActivationProposal.id}`
                            ? 'Activating…'
                            : 'Agree & activate community'}
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `reject-dual-${pendingActivationProposal.id}`}
                          onClick={() => void handleRejectDualAction(pendingActivationProposal)}
                          className="h-11 rounded-[22px] border border-gs-border px-4 text-[13px] font-bold text-gs-error-fg disabled:opacity-50"
                        >
                          Decline
                        </button>
                      </div>
                    ) : (
                      <p className="text-[12px] text-gs-muted">
                        Waiting for a second community administrator to agree.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      disabled={busyKey === 'propose-activation' || govStewards.length < 2}
                      onClick={() => void handleProposeActivation()}
                      className="h-11 w-full rounded-[22px] bg-gs-green text-[14px] font-bold text-white disabled:opacity-50"
                    >
                      {busyKey === 'propose-activation' ? 'Proposing…' : 'Propose activation'}
                    </button>
                    {govStewards.length < 2 && (
                      <p className="text-[12px] text-gs-muted">
                        Add and approve a second administrator in Leadership and decisions first—two leaders must agree to activate.
                      </p>
                    )}
                  </div>
                )
              ) : (
                <p className="text-[12px] text-gs-muted">
                  {Math.max(0, community.activationThreshold - confirmedMembers.length)} more confirmed{' '}
                  {community.activationThreshold - confirmedMembers.length === 1 ? 'member' : 'members'} needed before activation.
                </p>
              )}
            </section>
          )}

          <form onSubmit={handleSaveInfo} className="flex flex-col gap-3">
          {/* Community photo */}
          <div className="flex items-center gap-3.5">
            {infoPhotoUrl ? (
              <img
                src={infoPhotoUrl}
                alt={infoName || community.name}
                className="h-[72px] w-[72px] shrink-0 rounded-[18px] border border-gs-border object-cover"
              />
            ) : (
              <div
                aria-hidden="true"
                className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-[18px] bg-gs-green text-[24px] font-bold text-white"
              >
                {getInitials(infoName || community.name)}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoFileChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-bold text-gs-green hover:underline"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>{infoPhotoUrl ? 'Change photo' : 'Add photo'}</span>
              </button>
              {infoPhotoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setInfoPhotoUrl('');
                    setInfoSaved(false);
                  }}
                  className="inline-flex min-h-11 items-center text-[14px] font-bold text-gs-error-fg hover:underline"
                >
                  Remove photo
                </button>
              )}
            </div>
          </div>

          {/* Community name */}
          <div>
            <label htmlFor="mgmt-comm-name" className="mb-1.5 block text-[13px] font-bold text-gs-text">
              Community name
            </label>
            <input
              id="mgmt-comm-name"
              type="text"
              required
              maxLength={120}
              value={infoName}
              onChange={(e) => {
                setInfoName(e.target.value);
                setInfoSaved(false);
              }}
              className="min-h-[52px] w-full rounded-[14px] border border-gs-border bg-gs-surface px-3.5 text-[15px] text-gs-text outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          {/* About */}
          <div>
            <label htmlFor="mgmt-comm-about" className="mb-1.5 block text-[13px] font-bold text-gs-text">
              About
            </label>
            <textarea
              id="mgmt-comm-about"
              rows={4}
              maxLength={1500}
              value={infoAbout}
              onChange={(e) => {
                setInfoAbout(e.target.value);
                setInfoSaved(false);
              }}
              placeholder="Write a short description for members and visitors."
              className="min-h-[96px] w-full rounded-[14px] border border-gs-border bg-gs-surface p-3.5 text-[15px] leading-[1.4] text-gs-text outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>

          {/* Linked place (read-only) */}
          <div>
            <div className="mb-1.5 text-[13px] font-bold text-gs-text">Place</div>
            <div className="flex min-h-[52px] items-center justify-between gap-2 rounded-[14px] bg-gs-field px-3.5 py-2 text-[15px] text-gs-text">
              <span className="min-w-0 truncate">{placeFullLabel || placeShortName}</span>
              <span className="shrink-0 text-[12px] text-gs-muted">Linked place</span>
            </div>
          </div>

          {/* Joining mode */}
          <div>
            <div className="mb-1.5 text-[13px] font-bold text-gs-text">Joining</div>
            <div className="flex flex-col gap-2" role="radiogroup" aria-label="Joining options">
              {(
                [
                  { id: 'request', label: 'People can ask to join' },
                  { id: 'invite_only', label: 'By invitation only' },
                ] as const
              ).map((opt) => {
                const selected = infoJoinMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setInfoJoinMode(opt.id);
                      setInfoSaved(false);
                    }}
                    className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-[14px] px-4 text-left text-[15px] font-semibold text-gs-text transition ${
                      selected
                        ? 'border-2 border-gs-green bg-gs-green-tint'
                        : 'border border-gs-border bg-gs-surface hover:bg-gs-bg'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 ${
                        selected ? 'border-gs-green' : 'border-gs-muted'
                      }`}
                    >
                      {selected && <span className="block h-2.5 w-2.5 rounded-full bg-gs-green" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={busyKey === 'save-info'}
            className="mt-1 h-[52px] w-full rounded-[26px] bg-gs-green text-[15px] font-bold text-white disabled:opacity-50"
          >
            {busyKey === 'save-info' ? 'Saving…' : infoSaved ? 'Saved' : 'Save'}
          </button>
        </form>

        {/* Collapsible Community Rules card */}
        <section className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3 space-y-2.5">
          <button
            type="button"
            aria-expanded={rulesExpanded}
            onClick={() => setRulesExpanded((v) => !v)}
            className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
          >
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-gs-text">Community rules</div>
              <div className="text-[12px] text-gs-muted">
                Published rules that leaders act under (changes need two leaders to agree)
              </div>
            </div>
            {rulesExpanded ? (
              <ChevronUp className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            )}
          </button>

          {rulesExpanded && (
            <div className="space-y-3 border-t border-gs-border pt-3">
              <p className="whitespace-pre-line rounded-xl bg-gs-bg p-3 text-[13px] leading-relaxed text-gs-text">
                {community.rulesText || 'No published community rules yet.'}
              </p>

              {pendingRulesProposal && (
                <div className="rounded-xl bg-gs-warning-bg px-3 py-2 text-[12px] font-medium text-gs-warning-fg">
                  A rule change proposal is waiting for a second leader in Leadership and decisions.
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setDraftRulesText(community.rulesText || '');
                  setDraftRulesSummary('');
                  setDraftRulesClause('');
                  setShowProposeRulesModal(true);
                }}
                className="h-11 w-full rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface text-[14px] font-bold text-gs-green"
              >
                Propose rule change
              </button>
            </div>
          )}
        </section>

        {/* Collapsible Non-member public visibility card (Rule 11) */}
        <section className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3 space-y-2.5">
          <button
            type="button"
            aria-expanded={visibilityExpanded}
            onClick={() => setVisibilityExpanded((v) => !v)}
            className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
          >
            <div className="min-w-0">
              <div className="text-[15px] font-bold text-gs-text">What non-members can see</div>
              <div className="text-[12px] text-gs-muted">
                {draftVisibility.visibleToNonMembers
                  ? 'Selected sections visible to non-members'
                  : 'Private to confirmed members only'}
              </div>
            </div>
            {visibilityExpanded ? (
              <ChevronUp className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            )}
          </button>

          {visibilityExpanded && (
            <div className="space-y-3 border-t border-gs-border pt-3">
              <p className="text-[13px] leading-relaxed text-gs-muted">
                Everything is private to confirmed members by default. Turning on any section below creates a proposal that needs a second administrator to agree.
              </p>

              {pendingVisibilityProposal && (
                <div className="rounded-xl bg-gs-warning-bg px-3 py-2 text-[12px] font-medium text-gs-warning-fg">
                  A visibility change proposal is waiting for a second administrator in Leadership and decisions.
                </div>
              )}

              <div className="divide-y divide-gs-border rounded-xl border border-gs-border px-3">
                {(
                  [
                    {
                      key: 'visibleToNonMembers',
                      label: 'Allow non-members to view a public summary',
                    },
                    { key: 'showName', label: 'Community name' },
                    { key: 'showLocation', label: 'Country, region, district and village' },
                    { key: 'showDescription', label: 'About description' },
                    { key: 'showRules', label: 'Published rules' },
                    { key: 'showNamedStewards', label: 'Names of leaders who opted in' },
                    { key: 'showMemberCounts', label: 'Member counts (when above minimum group size)' },
                    { key: 'showHeritageMap', label: 'Community heritage map links' },
                  ] as Array<{ key: keyof CommunityPublicVisibilitySettings; label: string }>
                ).map((item) => {
                  const checked = draftVisibility[item.key];
                  const disabled =
                    item.key !== 'visibleToNonMembers' && !draftVisibility.visibleToNonMembers;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      disabled={disabled}
                      onClick={() =>
                        setDraftVisibility((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                      }
                      className={`flex min-h-11 w-full items-center gap-2.5 py-1.5 text-left text-[13px] ${
                        disabled ? 'opacity-45' : 'text-gs-text'
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border-2 ${
                          checked
                            ? 'border-gs-green bg-gs-green text-white'
                            : 'border-gs-muted bg-gs-surface'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />}
                      </span>
                      <span className="min-w-0 flex-1">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={busyKey === 'propose-visibility'}
                onClick={() => void handleProposePublicVisibility()}
                className="h-11 w-full rounded-[22px] bg-gs-green text-[14px] font-bold text-white disabled:opacity-50"
              >
                {busyKey === 'propose-visibility'
                  ? 'Saving proposal…'
                  : 'Propose visibility settings'}
              </button>

              {workspace?.mySteward && (
                <div className="border-t border-gs-border pt-2.5">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={Boolean(workspace.mySteward.showNameOnProfile)}
                    disabled={busyKey === 'toggle-my-public-name'}
                    onClick={() => void handleToggleMyPublicName()}
                    className="flex min-h-11 w-full items-center gap-2.5 text-left text-[13px] text-gs-text disabled:opacity-50"
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border-2 ${
                        workspace.mySteward.showNameOnProfile
                          ? 'border-gs-green bg-gs-green text-white'
                          : 'border-gs-muted bg-gs-surface'
                      }`}
                    >
                      {workspace.mySteward.showNameOnProfile && (
                        <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      Show my name as a leader on the public community page (your own choice)
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
      )}

      {/* ===================================================================== */}
      {/* UPDATES VIEW: Announcements & Posts                                   */}
      {/* ===================================================================== */}
      {section === 'updates' && isGovSteward && (
        <>
          <div
            role="tablist"
            aria-label="Updates management"
            className="flex h-11 gap-1 rounded-[22px] bg-gs-field p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={updatesTab === 'announcements'}
              onClick={() => setUpdatesTab('announcements')}
              className={`flex-1 rounded-[18px] text-[14px] transition ${
                updatesTab === 'announcements'
                  ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                  : 'font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              Announcements
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={updatesTab === 'posts'}
              onClick={() => setUpdatesTab('posts')}
              className={`flex-1 rounded-[18px] text-[14px] transition ${
                updatesTab === 'posts'
                  ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                  : 'font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              Posts
            </button>
          </div>

          {updatesTab === 'announcements' ? (
            <>
              <button
                type="button"
                onClick={openNewAnnouncement}
                className="h-[52px] w-full rounded-[26px] bg-gs-green text-[15px] font-bold text-white"
              >
                New announcement
              </button>

              {publishedAnnouncements.length === 0 ? (
                <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-1.5">
                  <p className="text-[15px] font-semibold text-gs-text">No announcements yet</p>
                  <p className="text-[13px] text-gs-muted">
                    Post an announcement to share important news with {community.name}.
                  </p>
                </section>
              ) : (
                <div className="flex flex-col gap-3">
                  {publishedAnnouncements.map((ann) => {
                    const byLabel =
                      ann.authorUid === currentUser?.uid ? 'you' : ann.authorName || 'Administrator';
                    return (
                      <article
                        key={ann.id}
                        className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 pt-3 pb-1"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-block rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-warning-fg">
                            Announcement
                          </span>
                          {ann.pinned && (
                            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-gs-muted">
                              <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Pinned</span>
                            </span>
                          )}
                        </div>
                        <h3 className="mt-2 text-[15px] font-bold text-gs-text break-words">
                          {ann.title}
                        </h3>
                        <p className="mt-0.5 text-[13px] text-gs-muted">
                          Posted by {byLabel}. {formatRelativeTime(ann.createdAt)}.
                        </p>
                        <div className="mt-1 flex flex-wrap items-center">
                          <button
                            type="button"
                            disabled={busyKey === `pin-${ann.id}`}
                            onClick={() => void handleTogglePin(ann)}
                            className="h-11 pr-3.5 text-[14px] font-bold text-gs-green disabled:opacity-50"
                          >
                            {ann.pinned ? 'Unpin' : 'Pin'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditAnnouncement(ann)}
                            className="h-11 pr-3.5 text-[14px] font-bold text-gs-green"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRemoveNoticeTarget(ann);
                              setRemoveNoticeReason('');
                            }}
                            className="h-11 pr-3.5 text-[14px] font-bold text-gs-error-fg"
                          >
                            Remove
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              {reportedNotices.length > 0 && (
                <div className="flex gap-1.5" role="group" aria-label="Filter member posts">
                  <button
                    type="button"
                    onClick={() => setPostsFilter('all')}
                    className={`inline-flex h-10 items-center rounded-[20px] px-3.5 text-[13px] font-semibold ${
                      postsFilter === 'all'
                        ? 'bg-gs-green text-white'
                        : 'border border-gs-border bg-gs-surface text-gs-text'
                    }`}
                  >
                    All ({publishedMemberPosts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPostsFilter('reported')}
                    className={`inline-flex h-10 items-center gap-1.5 rounded-[20px] px-3.5 text-[13px] font-semibold ${
                      postsFilter === 'reported'
                        ? 'bg-gs-ochre text-white'
                        : 'border border-gs-border bg-gs-surface text-gs-text'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reported ({reportedNotices.length})</span>
                  </button>
                </div>
              )}

              {displayedMemberPosts.length === 0 ? (
                <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-1.5">
                  <p className="text-[15px] font-semibold text-gs-text">
                    {postsFilter === 'reported' ? 'No reported posts' : 'No member posts yet'}
                  </p>
                  <p className="text-[13px] text-gs-muted">
                    {postsFilter === 'reported'
                      ? 'All member reports have been reviewed.'
                      : 'Posts shared by members will appear here so you can review or remove them if needed.'}
                  </p>
                </section>
              ) : (
                <div className="flex flex-col gap-3">
                  {displayedMemberPosts.map((post) => (
                    <article
                      key={post.id}
                      className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 pt-3 pb-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-block rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green capitalize">
                          {post.category}
                        </span>
                        {post.reportCount > 0 && (
                          <span className="inline-flex items-center rounded-xl bg-gs-ochre px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
                            {post.reportCount} {post.reportCount === 1 ? 'report' : 'reports'}
                          </span>
                        )}
                        {post.moderationState === 'flagged' && (
                          <span className="inline-block rounded-xl bg-gs-warning-bg px-2 py-0.5 text-[11px] font-bold text-gs-warning-fg">
                            Flagged
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 text-[15px] font-bold text-gs-text break-words">
                        {post.title}
                      </h3>
                      <p className="mt-1 line-clamp-3 text-[13px] leading-[1.4] text-gs-muted break-words">
                        {post.text}
                      </p>
                      <p className="mt-1 text-[12px] text-gs-muted">
                        Posted by {post.authorName}. {formatRelativeTime(post.createdAt)}.
                      </p>
                      <div className="mt-1 flex flex-wrap items-center">
                        <button
                          type="button"
                          onClick={() => {
                            setModerateNoticeTarget(post);
                            setModDecision(post.reportCount > 0 ? 'approved' : 'flagged');
                            setModRulesClause('');
                            setModReasonNote('');
                          }}
                          className="h-11 pr-3.5 text-[14px] font-bold text-gs-green"
                        >
                          Review under rules
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRemoveNoticeTarget(post);
                            setRemoveNoticeReason('');
                          }}
                          className="h-11 pr-3.5 text-[14px] font-bold text-gs-error-fg"
                        >
                          Remove
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* ===================================================================== */}
      {/* RESOURCES VIEW                                                        */}
      {/* ===================================================================== */}
      {section === 'resources' && (
        <>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter resources">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'document', label: 'Documents' },
                { id: 'contact', label: 'Contacts' },
                { id: 'opportunity', label: 'Opportunities' },
              ] as const
            ).map((chip) => {
              const active = resourceFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setResourceFilter(chip.id)}
                  className={`inline-flex h-11 items-center rounded-[22px] px-3.5 text-[13px] font-semibold transition ${
                    active
                      ? 'bg-gs-green text-white'
                      : 'border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field/50'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {isGovSteward && (
            <button
              type="button"
              onClick={openAddResource}
              className="h-[52px] w-full rounded-[26px] bg-gs-green text-[15px] font-bold text-white"
            >
              Add resource
            </button>
          )}

          {filteredResources.length === 0 ? (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-1.5">
              <p className="text-[15px] font-semibold text-gs-text">No resources added yet</p>
              <p className="text-[13px] text-gs-muted">
                Share documents, verified contacts, or opportunities with {community.name}.
              </p>
            </section>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredResources.map((res) => {
                const isWaiting = res.status === 'waiting_approval';
                const isReturned = res.status === 'returned';
                const askLabel = res.resourceKind === 'opportunity' ? formatAskTypeLabel(res.askType) : '';

                return (
                  <article
                    key={res.id}
                    className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 pt-3 pb-2"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 flex-1 text-[12px] font-bold uppercase tracking-wide text-gs-muted">
                        {formatResourceKindHeader(res.resourceKind)}
                      </span>
                      {isWaiting ? (
                        <span className="inline-block rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[11px] font-bold text-gs-warning-fg">
                          Waiting for approval
                        </span>
                      ) : isReturned ? (
                        <span className="inline-block rounded-xl bg-gs-error-bg px-2.5 py-0.5 text-[11px] font-bold text-gs-error-fg">
                          Sent back
                        </span>
                      ) : (
                        <span className="inline-block rounded-xl bg-gs-success-bg px-2.5 py-0.5 text-[11px] font-bold text-gs-success-fg">
                          Published
                        </span>
                      )}
                    </div>

                    <h3 className="mt-1.5 text-[15px] font-bold text-gs-text break-words">
                      {res.title}
                    </h3>
                    <p className="mt-0.5 text-[13px] leading-[1.4] text-gs-muted break-words">
                      {res.description}
                    </p>

                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-gs-muted">
                      <span>{formatTrustLabel(res.trustLabel)}</span>
                      {askLabel && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-gs-text">{askLabel}</span>
                        </>
                      )}
                    </div>

                    {isReturned && res.reviewNote && (
                      <div className="mt-2 flex items-start gap-2 rounded-xl bg-gs-warning-bg px-3 py-2 text-[12px] text-gs-warning-fg">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Approver note: {res.reviewNote}</span>
                      </div>
                    )}

                    {isWaiting && isPlaceApprover && (
                      <div className="mt-2.5 mb-1 flex gap-2.5">
                        <button
                          type="button"
                          disabled={busyKey === `approve-res-${res.id}`}
                          onClick={() => void handleApproveResource(res)}
                          className="h-11 flex-1 rounded-[22px] bg-gs-green text-[15px] font-bold text-white disabled:opacity-50"
                        >
                          {busyKey === `approve-res-${res.id}` ? 'Approving…' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `approve-res-${res.id}`}
                          onClick={() => {
                            setSendBackTarget(res);
                            setSendBackNote('');
                          }}
                          className="h-11 flex-1 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface text-[15px] font-bold text-gs-green disabled:opacity-50"
                        >
                          Send back
                        </button>
                      </div>
                    )}

                    {isWaiting && !isPlaceApprover && (
                      <p className="mt-2 text-[12px] text-gs-muted">
                        Waiting for the place approver to review before publishing.
                      </p>
                    )}

                    {isGovSteward && (
                      <div className="mt-1 flex">
                        <button
                          type="button"
                          onClick={() => openEditResource(res)}
                          className="h-11 pr-3.5 text-[14px] font-bold text-gs-green"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setRemoveResourceTarget(res)}
                          className="h-11 pr-3.5 text-[14px] font-bold text-gs-error-fg"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Community organisations & enterprises directory entries */}
          {isGovSteward && (
            <section className="mt-2 rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Building2 className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                  <h2 className="truncate text-[15px] font-bold text-gs-text">
                    Organisations &amp; enterprises
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setOrgKind('organisation');
                    setOrgName('');
                    setOrgRoleOrCraft('');
                    setOrgSkills('');
                    setOrgLocality(placeShortName);
                    setOrgContactNote('');
                    setOrgBio('');
                    setOrgTier('community-confirmed');
                    setOrgEvidenceNote('');
                    setOrgListed(true);
                    setShowAddOrgModal(true);
                  }}
                  className="inline-flex h-10 shrink-0 items-center gap-1 rounded-[20px] bg-gs-green-tint px-3.5 text-[13px] font-bold text-gs-green"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>

              {orgDirectoryEntries.length === 0 ? (
                <p className="text-[13px] text-gs-muted">
                  No local organisations or enterprises listed yet. Add trusted community groups, cooperatives, or local services here.
                </p>
              ) : (
                <div className="divide-y divide-gs-border">
                  {orgDirectoryEntries.map((entry) => (
                    <div key={entry.id} className="py-2.5 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[15px] font-bold text-gs-text break-words">
                          {entry.displayName}
                        </span>
                        <span className="rounded-xl bg-gs-field px-2 py-0.5 text-[11px] font-semibold text-gs-muted capitalize">
                          {entry.entryKind}
                        </span>
                        <span
                          className={`rounded-xl px-2 py-0.5 text-[11px] font-bold ${
                            entry.listed
                              ? 'bg-gs-success-bg text-gs-success-fg'
                              : 'bg-gs-field text-gs-muted'
                          }`}
                        >
                          {entry.listed ? 'Visible' : 'Hidden'}
                        </span>
                        <span className="rounded-xl bg-gs-green-tint px-2 py-0.5 text-[11px] font-bold text-gs-green">
                          {formatVerificationTierLabel(entry.verificationTier)}
                        </span>
                      </div>
                      {(entry.roleOrCraft || entry.locality) && (
                        <p className="text-[13px] text-gs-muted">
                          {[entry.roleOrCraft, entry.locality].filter(Boolean).join(' · ')}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          disabled={busyKey === `toggle-org-${entry.id}`}
                          onClick={() => void handleToggleOrgListed(entry)}
                          className="inline-flex h-10 items-center gap-1 pr-3 text-[13px] font-bold text-gs-green disabled:opacity-50"
                        >
                          {entry.listed ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Hide</span>
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Show</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOrgTierTarget(entry);
                            setOrgNextTier(entry.verificationTier);
                            setOrgNextEvidenceNote('');
                          }}
                          className="inline-flex h-10 items-center gap-1 pr-3 text-[13px] font-bold text-gs-green"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Verification</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `withdraw-org-${entry.id}`}
                          onClick={() => void handleWithdrawOrgEntry(entry)}
                          className="h-10 pr-2 text-[13px] font-bold text-gs-error-fg disabled:opacity-50"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* ===================================================================== */}
      {/* LEADERSHIP AND DECISIONS VIEW                                         */}
      {/* ===================================================================== */}
      {section === 'leadership' && isGovSteward && (
        <>
          {/* Leaders card */}
          <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 pt-3">
            <h2 className="text-[15px] font-bold text-gs-text">Leaders</h2>
            {missingStewardGroups.length > 0 && (
              <p className="mt-1 text-[12px] text-gs-muted">
                Tip for balanced leadership: consider adding voices from {missingStewardGroups.join(', ')}.
              </p>
            )}
            <div className="divide-y divide-gs-border">
              {activeStewards.map((leader) => (
                <div
                  key={leader.personUid}
                  className="flex min-h-[60px] items-center gap-3 py-2"
                >
                  <div
                    aria-hidden="true"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[13px] font-bold text-gs-green"
                  >
                    {getInitials(leader.personDisplayName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold text-gs-text">
                      {leader.personDisplayName}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-gs-muted">
                      <span>{formatLeaderRoleLabel(leader.role, leader.roleTitle)}</span>
                      {leader.stewardGroup && leader.stewardGroup !== 'general' && (
                        <span className="rounded-xl bg-gs-field px-2 py-0.5 text-[11px] font-semibold text-gs-text">
                          {formatStewardGroupLabel(leader.stewardGroup)}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEditLeader(leader)}
                    className="h-11 shrink-0 px-2 text-[14px] font-bold text-gs-green"
                  >
                    Edit
                  </button>
                </div>
              ))}

              {/* Pending leader proposals */}
              {pendingLeaderProposals.map((proposal) => {
                const targetName = proposal.proposedData?.targetName || 'Proposed leader';
                const proposedRoleLabel = formatLeaderRoleLabel(
                  (proposal.proposedData?.role as CommunityStewardRole) || 'steward',
                  proposal.proposedData?.roleTitle,
                );
                const alreadyApprovedByMe = Boolean(
                  currentUser?.uid && proposal.approverStewardUids.includes(currentUser.uid),
                );
                const canApproveOrFinalize =
                  proposal.status === 'approved' || !alreadyApprovedByMe;

                return (
                  <div key={proposal.id} className="py-2.5 space-y-2">
                    <div className="flex items-center gap-3">
                      <div
                        aria-hidden="true"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[13px] font-bold text-gs-green"
                      >
                        {getInitials(targetName)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[15px] font-semibold text-gs-text">
                          {targetName}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="text-[12px] text-gs-muted">{proposedRoleLabel}</span>
                          <span className="inline-block rounded-xl bg-gs-warning-bg px-2 py-0.5 text-[11px] font-bold text-gs-warning-fg">
                            Waiting for approval
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-[52px]">
                      {canApproveOrFinalize ? (
                        <button
                          type="button"
                          disabled={busyKey === `approve-leader-${proposal.id}`}
                          onClick={() => void handleApproveLeaderProposal(proposal)}
                          className="h-10 rounded-[20px] bg-gs-green px-4 text-[13px] font-bold text-white disabled:opacity-50"
                        >
                          {busyKey === `approve-leader-${proposal.id}`
                            ? 'Approving…'
                            : proposal.status === 'approved'
                              ? 'Finish adding leader'
                              : 'Approve leader'}
                        </button>
                      ) : (
                        <span className="text-[12px] text-gs-muted">
                          {community.stewardCount === 1
                            ? 'Waiting for the new leader to accept on the community page.'
                            : 'Waiting for another administrator to approve.'}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={busyKey === `decline-leader-${proposal.id}`}
                        onClick={() => void handleDeclineLeaderProposal(proposal)}
                        className="h-10 px-2 text-[13px] font-bold text-gs-error-fg disabled:opacity-50"
                      >
                        Cancel proposal
                      </button>
                    </div>
                  </div>
                );
              })}

              <div>
                <button
                  type="button"
                  onClick={() => openAddLeaderModalForMember()}
                  className="flex h-12 w-full items-center gap-1.5 text-left text-[14px] font-bold text-gs-green"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add leader</span>
                </button>
              </div>
            </div>
          </section>

          {/* Polls card */}
          <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 pt-3 pb-2 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-gs-text">Polls</h2>
              {(workspace?.polls || []).some((p) => p.status === 'open') && (
                <span className="inline-block rounded-xl bg-gs-success-bg px-2.5 py-0.5 text-[11px] font-bold text-gs-success-fg">
                  Open
                </span>
              )}
            </div>

            {(workspace?.polls || []).length === 0 ? (
              <p className="py-1 text-[13px] text-gs-muted">
                No polls yet. Create one to gather decisions from community members.
              </p>
            ) : (
              <div className="divide-y divide-gs-border">
                {(workspace?.polls || []).map((poll) => {
                  const showResults = expandedPollResults[poll.id] === true;
                  const isOpen = poll.status === 'open';
                  return (
                    <div key={poll.id} className="py-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[15px] font-semibold text-gs-text break-words">
                            {poll.question}
                          </div>
                          <div className="mt-0.5 text-[13px] text-gs-muted">
                            {poll.closesNote ? `${poll.closesNote}. ` : ''}
                            {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
                          </div>
                        </div>
                        {!isOpen && (
                          <span className="shrink-0 rounded-xl bg-gs-field px-2.5 py-0.5 text-[11px] font-bold text-gs-muted">
                            Closed
                          </span>
                        )}
                      </div>

                      {showResults && (
                        <div className="mt-2.5 space-y-2 rounded-xl bg-gs-bg p-3">
                          {poll.options.map((opt) => {
                            const pct =
                              poll.totalVotes > 0
                                ? Math.round((opt.votes / poll.totalVotes) * 100)
                                : 0;
                            return (
                              <div key={opt.id} className="space-y-1">
                                <div className="flex items-center justify-between gap-2 text-[13px]">
                                  <span className="min-w-0 break-words font-medium text-gs-text">
                                    {opt.label}
                                  </span>
                                  <span className="shrink-0 font-bold text-gs-text tabular-nums">
                                    {opt.votes} ({pct}%)
                                  </span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-gs-border">
                                  <div
                                    className="h-full rounded-full bg-gs-green"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="mt-1 flex flex-wrap items-center">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPollResults((prev) => ({
                              ...prev,
                              [poll.id]: !showResults,
                            }))
                          }
                          className="h-11 pr-3.5 text-[14px] font-bold text-gs-green"
                        >
                          {showResults ? 'Hide results' : 'See results'}
                        </button>
                        {isOpen && (
                          <button
                            type="button"
                            disabled={busyKey === `close-poll-${poll.id}`}
                            onClick={() => void handleClosePoll(poll)}
                            className="h-11 pr-3.5 text-[14px] font-bold text-gs-error-fg disabled:opacity-50"
                          >
                            {busyKey === `close-poll-${poll.id}` ? 'Closing…' : 'Close poll'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <button
            type="button"
            onClick={() => {
              setPollQuestion('');
              setPollClosesNote('');
              setPollOptions(['', '']);
              setShowNewPollModal(true);
            }}
            className="h-[52px] w-full rounded-[26px] bg-gs-green text-[15px] font-bold text-white"
          >
            New poll
          </button>

          <p className="text-[13px] leading-[1.4] text-gs-muted">
            New leaders appear on the community page after approval.
          </p>

          {/* Waiting for 2nd leader agreement card */}
          {otherPendingDualActions.length > 0 && (
            <section className="rounded-2xl border border-gs-ochre/40 bg-gs-surface p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-gs-text">Waiting for agreement</h2>
                <span className="flex h-[22px] min-w-[22px] items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                  {otherPendingDualActions.length}
                </span>
              </div>
              <div className="divide-y divide-gs-border">
                {otherPendingDualActions.map((act) => {
                  const alreadyAgreedByMe = Boolean(
                    currentUser?.uid && act.approverStewardUids.includes(currentUser.uid),
                  );
                  const initiatorName =
                    memberNameByUid.get(act.initiatorStewardUid) || 'Community administrator';
                  return (
                    <div key={act.id} className="py-2.5 space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-xl bg-gs-warning-bg px-2 py-0.5 text-[11px] font-bold text-gs-warning-fg">
                          {formatActionTypeLabel(act.actionType)}
                        </span>
                        <span className="text-[12px] text-gs-muted">
                          Proposed by {initiatorName} · {formatRelativeTime(act.createdAt)}
                        </span>
                      </div>
                      <p className="text-[14px] font-semibold text-gs-text break-words">
                        {act.summary}
                      </p>
                      {act.rulesClause && (
                        <p className="text-[12px] text-gs-muted">Rule: {act.rulesClause}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {!alreadyAgreedByMe ? (
                          <button
                            type="button"
                            disabled={busyKey === `approve-dual-${act.id}`}
                            onClick={() => void handleApproveDualAction(act)}
                            className="h-10 rounded-[20px] bg-gs-green px-4 text-[13px] font-bold text-white disabled:opacity-50"
                          >
                            {busyKey === `approve-dual-${act.id}` ? 'Applying…' : 'Agree & apply'}
                          </button>
                        ) : (
                          <span className="text-[12px] text-gs-muted">
                            You agreed. Waiting for a second administrator.
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={busyKey === `reject-dual-${act.id}`}
                          onClick={() => void handleRejectDualAction(act)}
                          className="h-10 px-2 text-[13px] font-bold text-gs-error-fg disabled:opacity-50"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Disputes to decide card */}
          <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5">
            <button
              type="button"
              onClick={() => {
                setBanner(null);
                setSection('disputes');
              }}
              className="flex min-h-[60px] w-full items-center gap-2.5 py-2 text-left transition hover:opacity-80"
            >
              <Scale className="h-5 w-5 shrink-0 text-gs-green" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-gs-text">
                  Disputes to decide
                </span>
                <span className="block text-[12px] text-gs-muted">
                  Review contested lineage, clan, land, or record claims side by side
                </span>
              </span>
              {openDisputes.length > 0 && (
                <span className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[11px] bg-gs-ochre px-1.5 text-[12px] font-bold text-white tabular-nums">
                  {openDisputes.length}
                </span>
              )}
              <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            </button>
          </section>

          {/* Record of decisions (Steward audit log — Rule 17) */}
          <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <ScrollText className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
              <h2 className="text-[15px] font-bold text-gs-text">Record of decisions</h2>
            </div>
            <p className="text-[12px] text-gs-muted">
              Every administrator action is logged and visible to all community administrators.
            </p>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter decision log">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'waiting', label: 'Waiting' },
                  { id: 'executed', label: 'Completed' },
                  { id: 'rejected', label: 'Declined' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAuditFilter(tab.id)}
                  className={`h-9 rounded-[18px] px-3 text-[12px] font-semibold ${
                    auditFilter === tab.id
                      ? 'bg-gs-green text-white'
                      : 'border border-gs-border bg-gs-surface text-gs-text'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredAuditActions.length === 0 ? (
              <p className="text-[13px] text-gs-muted">No recorded decisions in this view yet.</p>
            ) : (
              <div className="divide-y divide-gs-border">
                {filteredAuditActions.slice(0, 25).map((act) => {
                  const initiator = memberNameByUid.get(act.initiatorStewardUid) || 'Administrator';
                  const statusTone =
                    act.status === 'executed'
                      ? 'bg-gs-success-bg text-gs-success-fg'
                      : act.status === 'rejected'
                        ? 'bg-gs-error-bg text-gs-error-fg'
                        : 'bg-gs-warning-bg text-gs-warning-fg';
                  const statusLabel =
                    act.status === 'executed'
                      ? 'Completed'
                      : act.status === 'rejected'
                        ? 'Declined'
                        : 'Waiting';
                  return (
                    <div key={act.id} className="py-2.5 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[12px] font-bold text-gs-text">
                          {formatActionTypeLabel(act.actionType)}
                        </span>
                        <span className={`rounded-xl px-2 py-0.5 text-[11px] font-bold ${statusTone}`}>
                          {statusLabel}
                        </span>
                        <span className="text-[11px] text-gs-muted">
                          {formatRelativeTime(act.createdAt)}
                        </span>
                      </div>
                      <p className="text-[13px] text-gs-text break-words">{act.summary}</p>
                      <p className="text-[11px] text-gs-muted">
                        Started by {initiator}
                        {act.approverStewardUids.length > 1
                          ? ` · Agreed by ${act.approverStewardUids.length} leaders`
                          : ''}
                        {act.rulesClause ? ` · Rule: ${act.rulesClause}` : ''}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {/* ===================================================================== */}
      {/* DISPUTES TO DECIDE VIEW                                               */}
      {/* ===================================================================== */}
      {section === 'disputes' && isGovSteward && currentUser?.uid && (
        <CommunityDisputeTools
          uid={currentUser.uid}
          communityId={communityId}
          communityName={community.name}
          communityRulesText={community.rulesText || ''}
          isGovSteward={isGovSteward}
          govStewardCount={govStewards.length}
          disputes={workspace?.disputes || []}
          pendingDualActions={otherPendingDualActions}
          allActions={allActions}
          memberships={workspace?.memberships || []}
          verifications={workspace?.verifications || []}
          directoryEntries={workspace?.directoryEntries || []}
          heritageLinks={workspace?.heritageLinks || []}
          notices={workspace?.notices || []}
          memberNameByUid={memberNameByUid}
          prefillTarget={null}
          onClearPrefill={() => {}}
          onOpenRules={() => {
            setRulesExpanded(true);
            setSection('info');
          }}
          onRefresh={async (msg) => {
            await loadWorkspace();
            notifyChanged();
            if (msg) setBanner({ kind: 'success', text: msg });
          }}
        />
      )}

      {/* ===================================================================== */}
      {/* MODAL: Member More Actions                                            */}
      {/* ===================================================================== */}
      {memberActionTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="member-actions-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMemberActionTarget(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-gs-border bg-gs-surface p-4 shadow-xl space-y-2">
            <div className="flex items-center justify-between gap-2 pb-1">
              <h2 id="member-actions-title" className="truncate text-[16px] font-bold text-gs-text">
                {memberActionTarget.personDisplayName}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setMemberActionTarget(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {memberActionTarget.verificationTier !== 'verified' && (
              <button
                type="button"
                disabled={busyKey === `verify-${memberActionTarget.personUid}`}
                onClick={() => void handleVerifyMember(memberActionTarget)}
                className="flex min-h-12 w-full items-center rounded-xl px-3 text-left text-[15px] font-semibold text-gs-text hover:bg-gs-bg"
              >
                Verify as from {placeShortName}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const target = memberActionTarget;
                setMemberActionTarget(null);
                const existingSteward = stewardByUid.get(target.personUid);
                if (existingSteward) {
                  openEditLeader(existingSteward);
                } else {
                  openAddLeaderModalForMember(target.personUid);
                }
              }}
              className="flex min-h-12 w-full items-center rounded-xl px-3 text-left text-[15px] font-semibold text-gs-text hover:bg-gs-bg"
            >
              {stewardByUid.has(memberActionTarget.personUid) ? 'Edit leader role' : 'Set a role'}
            </button>

            {memberActionTarget.personUid !== currentUser?.uid && (
              <button
                type="button"
                onClick={() => {
                  const target = memberActionTarget;
                  setMemberActionTarget(null);
                  setRemoveMemberTarget(target);
                }}
                className="flex min-h-12 w-full items-center rounded-xl px-3 text-left text-[15px] font-semibold text-gs-error-fg hover:bg-gs-error-bg/50"
              >
                Remove from community
              </button>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Confirm Remove Member                                          */}
      {/* ===================================================================== */}
      {removeMemberTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-member-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) {
              setRemoveMemberTarget(null);
              setRemoveMemberReason('');
            }
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4">
            <h2 id="remove-member-title" className="text-[17px] font-bold text-gs-text">
              Remove {removeMemberTarget.personDisplayName}?
            </h2>
            <p className="text-[14px] leading-relaxed text-gs-muted">
              Removing someone takes them out of {community.name}. It does not delete their GeoSmart account or family records.
              {govStewards.length >= 2
                ? ' Because this community has multiple administrators, a second leader must agree before removal takes effect.'
                : ''}
            </p>
            {govStewards.length >= 2 && (
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Short reason (shown to the second administrator)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={removeMemberReason}
                  onChange={(e) => setRemoveMemberReason(e.target.value)}
                  placeholder="Why should this member be removed?"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>
            )}
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => {
                  setRemoveMemberTarget(null);
                  setRemoveMemberReason('');
                }}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-border px-4 text-[14px] font-bold text-gs-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => void handleConfirmRemoveMember()}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg px-4 text-[14px] font-bold text-white disabled:opacity-50"
              >
                {busyKey
                  ? 'Saving…'
                  : govStewards.length >= 2
                    ? 'Propose removal'
                    : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Invite People                                                  */}
      {/* ===================================================================== */}
      {showInviteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-people-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setShowInviteModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="invite-people-title" className="text-[17px] font-bold text-gs-text">
                Invite people
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowInviteModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5">
              <p className="text-[13px] leading-relaxed text-gs-muted">
                Share an invite link with someone you want to join {community.name}.
                {community.joinMode === 'invite_only'
                  ? ' This community is set to invitation only, so people need an active link to request to join.'
                  : ''}
              </p>

              <div className="space-y-2">
                <span className="block text-[13px] font-bold text-gs-text">Default connection</span>
                <div className="flex gap-2">
                  {(
                    [
                      { id: 'resident', label: 'Resident' },
                      { id: 'extended', label: 'Extended member' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setInviteMemberType(opt.id)}
                      className={`h-11 flex-1 rounded-[22px] text-[13px] font-semibold transition ${
                        inviteMemberType === opt.id
                          ? 'bg-gs-green text-white'
                          : 'border border-gs-border bg-gs-surface text-gs-text'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={busyKey === 'create-invite'}
                onClick={() => void handleCreateInvite()}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-[22px] bg-gs-green text-[15px] font-bold text-white disabled:opacity-50"
              >
                <Link2 className="h-4 w-4" aria-hidden="true" />
                <span>{busyKey === 'create-invite' ? 'Creating link…' : 'Create invite link'}</span>
              </button>

              {(workspace?.invites || []).filter((i) => i.active).length > 0 && (
                <div className="space-y-2 pt-2 border-t border-gs-border">
                  <div className="text-[13px] font-bold text-gs-text">Active invite links</div>
                  {(workspace?.invites || [])
                    .filter((i) => i.active)
                    .map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-gs-border bg-gs-bg px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-gs-text">
                            {inv.memberTypeDefault === 'extended' ? 'Extended member link' : 'Resident link'}
                          </div>
                          <div className="text-[12px] text-gs-muted">
                            Created {formatRelativeTime(inv.createdAt)}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleCopyInviteLink(inv.id)}
                            className="inline-flex h-10 items-center gap-1 rounded-[20px] bg-gs-surface px-3 text-[13px] font-bold text-gs-green border border-gs-border"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{copiedInviteId === inv.id ? 'Copied' : 'Copy'}</span>
                          </button>
                          <button
                            type="button"
                            aria-label="Turn off invite link"
                            disabled={busyKey === `deactivate-invite-${inv.id}`}
                            onClick={() => void handleDeactivateInvite(inv.id)}
                            className="flex h-10 w-10 items-center justify-center rounded-full text-gs-error-fg hover:bg-gs-error-bg/50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: New / Edit Announcement                                        */}
      {/* ===================================================================== */}
      {showAnnouncementModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="announcement-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setShowAnnouncementModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="announcement-modal-title" className="text-[17px] font-bold text-gs-text">
                {editingAnnouncement ? 'Edit announcement' : 'New announcement'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowAnnouncementModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleSaveAnnouncement} className="space-y-3.5 overflow-y-auto p-5">
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Heading</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Short heading"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[15px] text-gs-text outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Message</label>
                <textarea
                  rows={4}
                  required
                  maxLength={4000}
                  value={annText}
                  onChange={(e) => setAnnText(e.target.value)}
                  placeholder="Write your announcement"
                  className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[15px] text-gs-text outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>
              <button
                type="button"
                role="checkbox"
                aria-checked={annPinned}
                onClick={() => setAnnPinned((v) => !v)}
                className="flex min-h-11 w-full items-center gap-2.5 text-left text-[14px] text-gs-text"
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-2 ${
                    annPinned ? 'border-gs-green bg-gs-green text-white' : 'border-gs-muted bg-gs-surface'
                  }`}
                >
                  {annPinned && <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />}
                </span>
                <span>Pin to top of Updates</span>
              </button>
              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setShowAnnouncementModal(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'save-announcement'}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey === 'save-announcement'
                    ? 'Saving…'
                    : editingAnnouncement
                      ? 'Save'
                      : 'Post announcement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Remove Announcement / Post                                     */}
      {/* ===================================================================== */}
      {removeNoticeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-notice-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setRemoveNoticeTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4">
            <h2 id="remove-notice-title" className="text-[17px] font-bold text-gs-text">
              Remove &ldquo;{removeNoticeTarget.title}&rdquo;?
            </h2>
            <form onSubmit={handleConfirmRemoveNotice} className="space-y-3">
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Short reason (saved for community admins)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={removeNoticeReason}
                  onChange={(e) => setRemoveNoticeReason(e.target.value)}
                  placeholder="e.g. No longer current or outside community rules"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setRemoveNoticeTarget(null)}
                  className="min-h-11 flex-1 rounded-[22px] border border-gs-border px-4 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyKey)}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg px-4 text-[14px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey ? 'Removing…' : 'Remove'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Add / Edit Resource                                            */}
      {/* ===================================================================== */}
      {showResourceModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="resource-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setShowResourceModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="resource-modal-title" className="text-[17px] font-bold text-gs-text">
                {editingResource ? 'Edit resource' : 'Add resource'}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowResourceModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleSaveResource} className="space-y-3.5 overflow-y-auto p-5">
              <div>
                <span className="mb-1.5 block text-[13px] font-bold text-gs-text">Type</span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'document', label: 'Document' },
                      { id: 'contact', label: 'Contact' },
                      { id: 'opportunity', label: 'Opportunity' },
                    ] as const
                  ).map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      onClick={() => setResKind(k.id)}
                      className={`h-11 rounded-[22px] px-4 text-[13px] font-semibold ${
                        resKind === k.id
                          ? 'bg-gs-green text-white'
                          : 'border border-gs-border bg-gs-surface text-gs-text'
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Title</label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={resTitle}
                  onChange={(e) => setResTitle(e.target.value)}
                  placeholder="Plain, clear title"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Description</label>
                <textarea
                  rows={3}
                  required
                  maxLength={2500}
                  value={resDesc}
                  onChange={(e) => setResDesc(e.target.value)}
                  placeholder="Describe this in plain words"
                  className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[14px] text-gs-text"
                />
              </div>

              {resKind === 'document' && (
                <div>
                  <label className="mb-1 block text-[13px] font-bold text-gs-text">
                    Document link (optional)
                  </label>
                  <input
                    type="url"
                    maxLength={500}
                    value={resDocUrl}
                    onChange={(e) => setResDocUrl(e.target.value)}
                    placeholder="https://…"
                    className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                  />
                </div>
              )}

              {resKind === 'contact' && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">
                      Contact person (optional member)
                    </label>
                    <select
                      value={resContactUid}
                      onChange={(e) => {
                        const uid = e.target.value;
                        setResContactUid(uid);
                        const match = confirmedMembers.find((m) => m.personUid === uid);
                        if (match && !resContactName.trim()) {
                          setResContactName(match.personDisplayName);
                        }
                      }}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    >
                      <option value="">Choose a member or type a name below</option>
                      {confirmedMembers.map((m) => (
                        <option key={m.personUid} value={m.personUid}>
                          {m.personDisplayName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">
                      Contact name
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={resContactName}
                      onChange={(e) => setResContactName(e.target.value)}
                      placeholder="Name and role"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">
                      How to reach them
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={resContactDetails}
                      onChange={(e) => setResContactDetails(e.target.value)}
                      placeholder="e.g. Message in GeoSmart or office hours"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    />
                  </div>
                </div>
              )}

              {resKind === 'opportunity' && (
                <div>
                  <label className="mb-1 block text-[13px] font-bold text-gs-text">Type of ask</label>
                  <select
                    value={resAskType}
                    onChange={(e) => setResAskType(e.target.value as CommunityResourceAskType)}
                    className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                  >
                    <option value="needs_support">Needs support</option>
                    <option value="open_to_investment">Open to investment</option>
                    <option value="skills_wanted">Skills wanted</option>
                    <option value="partnership">Partnership</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Trust label</label>
                <select
                  value={resTrustLabel}
                  onChange={(e) => setResTrustLabel(e.target.value as CommunityTrustLabel)}
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                >
                  <option value="community_verified">Community verified</option>
                  <option value="official_record">Official record</option>
                  <option value="open_data">Open data</option>
                  <option value="estimated">Estimated</option>
                </select>
              </div>

              <button
                type="button"
                role="checkbox"
                aria-checked={resLandOrLeaders}
                onClick={() => setResLandOrLeaders((v) => !v)}
                className="flex min-h-11 w-full items-start gap-2.5 pt-1 text-left text-[13px] text-gs-text"
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border-2 ${
                    resLandOrLeaders
                      ? 'border-gs-green bg-gs-green text-white'
                      : 'border-gs-muted bg-gs-surface'
                  }`}
                >
                  {resLandOrLeaders && <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />}
                </span>
                <span>
                  <span className="block font-semibold">Involves land or community leaders</span>
                  <span className="block text-[12px] text-gs-muted">
                    Items about land or leaders wait for the place approver before publishing.
                  </span>
                </span>
              </button>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setShowResourceModal(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'save-resource'}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey === 'save-resource'
                    ? 'Saving…'
                    : resLandOrLeaders
                      ? 'Send for approval'
                      : 'Save resource'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Send Back Resource (Place Approver)                            */}
      {/* ===================================================================== */}
      {sendBackTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sendback-res-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setSendBackTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4">
            <h2 id="sendback-res-title" className="text-[17px] font-bold text-gs-text">
              Send back &ldquo;{sendBackTarget.title}&rdquo;
            </h2>
            <form onSubmit={handleSendBackResource} className="space-y-3">
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  What needs to change?
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={400}
                  value={sendBackNote}
                  onChange={(e) => setSendBackNote(e.target.value)}
                  placeholder="Write a short note for the community administrators"
                  className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[14px] text-gs-text"
                />
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setSendBackTarget(null)}
                  className="min-h-11 flex-1 rounded-[22px] border border-gs-border px-4 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyKey)}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey ? 'Sending…' : 'Send back'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Confirm Remove Resource                                        */}
      {/* ===================================================================== */}
      {removeResourceTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="remove-res-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setRemoveResourceTarget(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4">
            <h2 id="remove-res-title" className="text-[17px] font-bold text-gs-text">
              Remove &ldquo;{removeResourceTarget.title}&rdquo;?
            </h2>
            <p className="text-[14px] text-gs-muted">
              This removes the resource from the community page.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => setRemoveResourceTarget(null)}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-border px-4 text-[14px] font-bold text-gs-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(busyKey)}
                onClick={() => void handleConfirmRemoveResource()}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg px-4 text-[14px] font-bold text-white disabled:opacity-50"
              >
                {busyKey ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Add Leader                                                     */}
      {/* ===================================================================== */}
      {showAddLeaderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-leader-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setShowAddLeaderModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="add-leader-title" className="text-[17px] font-bold text-gs-text">
                Add leader
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowAddLeaderModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleProposeLeader} className="space-y-3.5 overflow-y-auto p-5">
              {candidateMembersForLeadership.length === 0 ? (
                <p className="text-[14px] text-gs-muted">
                  All confirmed members already have a role or are waiting for approval.
                </p>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">Member</label>
                    <select
                      required
                      value={leaderCandidateUid}
                      onChange={(e) => setLeaderCandidateUid(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    >
                      {candidateMembersForLeadership.map((m) => (
                        <option key={m.personUid} value={m.personUid}>
                          {m.personDisplayName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">
                      Permission level
                    </label>
                    <select
                      value={leaderRole}
                      onChange={(e) =>
                        setLeaderRole(e.target.value as 'steward' | 'elder_advisor' | 'field_agent')
                      }
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    >
                      <option value="steward">Community admin</option>
                      <option value="elder_advisor">Elder advisor (admin)</option>
                      <option value="field_agent">Field helper</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">
                      Community group (optional)
                    </label>
                    <select
                      value={leaderGroup}
                      onChange={(e) => setLeaderGroup(e.target.value as CommunityStewardGroup)}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    >
                      <option value="general">General</option>
                      <option value="elders">Elders</option>
                      <option value="women">Women</option>
                      <option value="youth">Youth</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">
                      Role title shown to members (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={60}
                      value={leaderRoleTitle}
                      onChange={(e) => setLeaderRoleTitle(e.target.value)}
                      placeholder="e.g. Chairperson, Secretary, Treasurer"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    />
                  </div>
                  <p className="text-[12px] leading-relaxed text-gs-muted">
                    New leaders start as Waiting for approval and appear on the community page only after approval.
                  </p>
                  <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                    <button
                      type="button"
                      disabled={Boolean(busyKey)}
                      onClick={() => setShowAddLeaderModal(false)}
                      className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busyKey === 'propose-leader'}
                      className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                    >
                      {busyKey === 'propose-leader' ? 'Saving…' : 'Propose leader'}
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Edit Leader Role                                               */}
      {/* ===================================================================== */}
      {editLeaderTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-leader-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setEditLeaderTarget(null);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="edit-leader-title" className="truncate text-[17px] font-bold text-gs-text">
                Edit {editLeaderTarget.personDisplayName}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEditLeaderTarget(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleSaveLeaderEdit} className="space-y-3.5 overflow-y-auto p-5">
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Role title shown to members
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={editLeaderTitle}
                  onChange={(e) => setEditLeaderTitle(e.target.value)}
                  placeholder="e.g. Chairperson, Secretary, Treasurer"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              {editLeaderTarget.role !== 'founding_steward' && (
                <div>
                  <label className="mb-1 block text-[13px] font-bold text-gs-text">
                    Permission level
                  </label>
                  <select
                    value={editLeaderRole}
                    onChange={(e) => setEditLeaderRole(e.target.value as CommunityStewardRole)}
                    className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                  >
                    <option value="steward">Community admin</option>
                    <option value="elder_advisor">Elder advisor (admin)</option>
                    <option value="field_agent">Field helper</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Community group
                </label>
                <select
                  value={editLeaderGroup}
                  onChange={(e) => setEditLeaderGroup(e.target.value as CommunityStewardGroup)}
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                >
                  <option value="general">General</option>
                  <option value="elders">Elders</option>
                  <option value="women">Women</option>
                  <option value="youth">Youth</option>
                </select>
              </div>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setEditLeaderTarget(null)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyKey)}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey ? 'Saving…' : 'Save'}
                </button>
              </div>

              {(editLeaderTarget.role === 'field_agent' || community.stewardCount >= 2) ? (
                <div className="space-y-2.5 border-t border-gs-border pt-3">
                  <div>
                    <label className="mb-1 block text-[12px] font-bold text-gs-text">
                      {editLeaderTarget.personUid === currentUser?.uid
                        ? 'Short note for stepping down (optional)'
                        : editLeaderTarget.role !== 'field_agent' && govStewards.length >= 2
                          ? 'Reason for removal (required for a 2nd leader to agree)'
                          : 'Short note (optional)'}
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={leaderActionReason}
                      onChange={(e) => setLeaderActionReason(e.target.value)}
                      placeholder="Write a brief note for the decision record"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[13px] text-gs-text"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(busyKey)}
                    onClick={() => void handleRemoveLeader()}
                    className="h-11 w-full rounded-[22px] border border-gs-error-fg/40 text-[14px] font-bold text-gs-error-fg hover:bg-gs-error-bg/50 disabled:opacity-50"
                  >
                    {editLeaderTarget.personUid === currentUser?.uid
                      ? 'Step down as leader'
                      : editLeaderTarget.role !== 'field_agent' && govStewards.length >= 2
                        ? 'Propose removing leader'
                        : 'Remove from leadership'}
                  </button>
                </div>
              ) : (
                <p className="border-t border-gs-border pt-3 text-[12px] text-gs-muted">
                  Add and approve another administrator before stepping down, so the community always has a leader.
                </p>
              )}
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: New Poll                                                       */}
      {/* ===================================================================== */}
      {showNewPollModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-poll-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setShowNewPollModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="new-poll-title" className="text-[17px] font-bold text-gs-text">
                New poll
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowNewPollModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleCreatePoll} className="space-y-3.5 overflow-y-auto p-5">
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Question</label>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  placeholder="e.g. Date for the annual meeting"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Closing note (optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={pollClosesNote}
                  onChange={(e) => setPollClosesNote(e.target.value)}
                  placeholder="e.g. Closes on Friday"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div className="space-y-2">
                <span className="block text-[13px] font-bold text-gs-text">Options</span>
                {pollOptions.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      required={idx < 2}
                      maxLength={120}
                      value={opt}
                      onChange={(e) =>
                        setPollOptions((prev) =>
                          prev.map((item, i) => (i === idx ? e.target.value : item)),
                        )
                      }
                      placeholder={`Option ${idx + 1}`}
                      className="h-11 flex-1 rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    />
                    {pollOptions.length > 2 && (
                      <button
                        type="button"
                        aria-label={`Remove option ${idx + 1}`}
                        onClick={() =>
                          setPollOptions((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
                {pollOptions.length < 6 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="inline-flex h-11 items-center gap-1 text-[14px] font-bold text-gs-green"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Add another option</span>
                  </button>
                )}
              </div>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setShowNewPollModal(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'create-poll'}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey === 'create-poll' ? 'Creating…' : 'Create poll'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Propose Rule Change                                            */}
      {/* ===================================================================== */}
      {showProposeRulesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="propose-rules-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setShowProposeRulesModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="propose-rules-title" className="text-[17px] font-bold text-gs-text">
                Propose rule change
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowProposeRulesModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleProposeRulesChange} className="space-y-3.5 overflow-y-auto p-5">
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Published community rules
                </label>
                <textarea
                  rows={6}
                  required
                  maxLength={4000}
                  value={draftRulesText}
                  onChange={(e) => setDraftRulesText(e.target.value)}
                  placeholder="Write clear rules that leaders and members follow."
                  className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[14px] text-gs-text"
                />
              </div>
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Summary of what changed
                </label>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={draftRulesSummary}
                  onChange={(e) => setDraftRulesSummary(e.target.value)}
                  placeholder="e.g. Added guidelines for event announcements"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Rule section (optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={draftRulesClause}
                  onChange={(e) => setDraftRulesClause(e.target.value)}
                  placeholder="e.g. Section 2: Posting guidelines"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>
              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setShowProposeRulesModal(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'propose-rules'}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey === 'propose-rules' ? 'Sending…' : 'Propose change'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Review Post Under Rules                                        */}
      {/* ===================================================================== */}
      {moderateNoticeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mod-notice-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setModerateNoticeTarget(null);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="mod-notice-title" className="truncate text-[17px] font-bold text-gs-text">
                Review under rules
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setModerateNoticeTarget(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleModerateNotice} className="space-y-3.5 overflow-y-auto p-5">
              <div className="rounded-xl bg-gs-bg p-3">
                <div className="text-[14px] font-bold text-gs-text break-words">
                  {moderateNoticeTarget.title}
                </div>
                <p className="mt-1 line-clamp-3 text-[13px] text-gs-muted break-words">
                  {moderateNoticeTarget.text}
                </p>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[13px] font-bold text-gs-text">Decision</span>
                <div className="flex flex-col gap-1.5">
                  {(
                    [
                      { id: 'approved', label: 'Keep post & clear report' },
                      { id: 'flagged', label: 'Keep flagged for review' },
                      { id: 'removed', label: 'Remove post under rules' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setModDecision(opt.id)}
                      className={`flex min-h-11 w-full items-center justify-between rounded-xl px-3.5 text-left text-[14px] font-semibold ${
                        modDecision === opt.id
                          ? 'border-2 border-gs-green bg-gs-green-tint text-gs-text'
                          : 'border border-gs-border bg-gs-surface text-gs-text'
                      }`}
                    >
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Rule clause
                </label>
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={modRulesClause}
                  onChange={(e) => setModRulesClause(e.target.value)}
                  placeholder="e.g. Community rule on respectful discussion"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Reason note (logged for leaders)
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={400}
                  value={modReasonNote}
                  onChange={(e) => setModReasonNote(e.target.value)}
                  placeholder="Write a brief, clear explanation"
                  className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[14px] text-gs-text"
                />
              </div>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setModerateNoticeTarget(null)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyKey)}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey ? 'Saving…' : 'Save decision'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Add Organisation / Enterprise                                  */}
      {/* ===================================================================== */}
      {showAddOrgModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-org-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setShowAddOrgModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="add-org-title" className="text-[17px] font-bold text-gs-text">
                Add organisation or enterprise
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowAddOrgModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleCreateOrgEntry} className="space-y-3 overflow-y-auto p-5">
              <div className="flex gap-2">
                {(
                  [
                    { id: 'organisation', label: 'Organisation' },
                    { id: 'enterprise', label: 'Enterprise' },
                  ] as const
                ).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => setOrgKind(k.id)}
                    className={`h-11 flex-1 rounded-[22px] text-[13px] font-semibold ${
                      orgKind === k.id
                        ? 'bg-gs-green text-white'
                        : 'border border-gs-border bg-gs-surface text-gs-text'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Name</label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="e.g. Women's Farming Cooperative"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  What they do (optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={orgRoleOrCraft}
                  onChange={(e) => setOrgRoleOrCraft(e.target.value)}
                  placeholder="e.g. Local clinic, Youth association, Seed cooperative"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Services or skills (optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={orgSkills}
                  onChange={(e) => setOrgSkills(e.target.value)}
                  placeholder="e.g. Grain milling, micro-savings, training"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Location (optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={orgLocality}
                  onChange={(e) => setOrgLocality(e.target.value)}
                  placeholder="Town, ward, or market"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  How to reach them (optional)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={orgContactNote}
                  onChange={(e) => setOrgContactNote(e.target.value)}
                  placeholder="Office hours or contact note"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Verification level
                </label>
                <select
                  value={orgTier}
                  onChange={(e) => setOrgTier(e.target.value as CommunityVerificationTier)}
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                >
                  <option value="self-reported">Self-reported</option>
                  <option value="community-confirmed">Member confirmed</option>
                  <option value="verified">Community verified</option>
                </select>
              </div>

              {orgTier === 'verified' && (
                <div>
                  <label className="mb-1 block text-[13px] font-bold text-gs-text">
                    Evidence note (required for Verified)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={300}
                    value={orgEvidenceNote}
                    onChange={(e) => setOrgEvidenceNote(e.target.value)}
                    placeholder="How was this organisation verified?"
                    className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                  />
                </div>
              )}

              <button
                type="button"
                role="checkbox"
                aria-checked={orgListed}
                onClick={() => setOrgListed((v) => !v)}
                className="flex min-h-11 w-full items-center gap-2.5 text-left text-[13px] text-gs-text"
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border-2 ${
                    orgListed
                      ? 'border-gs-green bg-gs-green text-white'
                      : 'border-gs-muted bg-gs-surface'
                  }`}
                >
                  {orgListed && <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />}
                </span>
                <span>Show in community People directory right away</span>
              </button>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setShowAddOrgModal(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'create-org'}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey === 'create-org' ? 'Adding…' : 'Add listing'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Update Organisation Verification Level                         */}
      {/* ===================================================================== */}
      {orgTierTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="org-tier-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyKey) setOrgTierTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4">
            <h2 id="org-tier-title" className="text-[17px] font-bold text-gs-text">
              Verification for {orgTierTarget.displayName}
            </h2>
            <form onSubmit={handleUpdateOrgTier} className="space-y-3">
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Verification level
                </label>
                <select
                  value={orgNextTier}
                  onChange={(e) => setOrgNextTier(e.target.value as CommunityVerificationTier)}
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                >
                  <option value="self-reported">Self-reported</option>
                  <option value="community-confirmed">Member confirmed</option>
                  <option value="verified">Community verified</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Evidence note {orgNextTier === 'verified' ? '(required)' : '(optional)'}
                </label>
                <input
                  type="text"
                  required={orgNextTier === 'verified'}
                  maxLength={300}
                  value={orgNextEvidenceNote}
                  onChange={(e) => setOrgNextEvidenceNote(e.target.value)}
                  placeholder="Note how this organisation was confirmed"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                />
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setOrgTierTarget(null)}
                  className="min-h-11 flex-1 rounded-[22px] border border-gs-border px-4 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={Boolean(busyKey)}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white disabled:opacity-50"
                >
                  {busyKey ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
