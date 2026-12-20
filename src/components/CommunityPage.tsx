import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  ExternalLink,
  EyeOff,
  FileText,
  Flag,
  Globe2,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  Pin,
  Scale,
  Search,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { OverflowMenu } from './OverflowMenu.tsx';
import { CommunityHeritageMap } from './CommunityHeritageMap.tsx';
import { CommunityDisputeTools, type DisputePrefillTarget } from './CommunityDisputeTools.tsx';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  acceptStewardInviteFs,
  approveProposedLeaderFs,
  castCommunityPollVoteFs,
  communityConfirmVerificationFs,
  createCommunityNoticeFs,
  declineProposedLeaderFs,
  declineStewardInviteFs,
  deleteOwnCommunityNoticeFs,
  doesPrimaryHomePlaceMatchCommunity,
  formatHomePlaceSummary,
  getCommunityWorkspaceFs,
  getPublicCommunityProfileFs,
  getUserFamilyFs,
  getUserPlacesFs,
  hideMyCommunityDirectoryListingFs,
  listMyCommunityMembershipsFs,
  reportCommunityNoticeFs,
  requestJoinCommunityFs,
  resolvePrimaryHomePlace,
  saveMyCommunityDirectoryEntryFs,
  searchCommunityDiscoveriesFs,
  submitCommunityVerificationFs,
  updateOwnCommunityNoticeFs,
  verifyWithEvidenceNoteFs,
  vouchForPendingMemberFs,
  withdrawMyCommunityDirectoryListingFs,
  withdrawOrLeaveCommunityFs,
  type CommunityWorkspaceData,
} from '../lib/firestore-repo.ts';
import type {
  CommunityDirectoryEntry,
  CommunityDirectoryListingFields,
  CommunityDiscovery,
  CommunityMemberType,
  CommunityMembership,
  CommunityNotice,
  CommunityNoticeCategory,
  CommunityNoticeReportReason,
  CommunityPoll,
  CommunityPublicProfile,
  CommunityResource,
  CommunityResourceAskType,
  CommunityStewardAction,
  CommunityStewardRole,
  CommunityTrustLabel,
  CommunityVerificationRecordType,
  CommunityVerificationTier,
  FamilyMemberWithPerson,
  PlaceTarget,
  PlaceWithConnection,
  StewardInviteRecord,
} from '../types.ts';
import type { StewardRequestPrefill } from './StewardRequestFlow.tsx';

export type CommunityPageTab = 'updates' | 'people' | 'resources' | 'about';
export type CommunityPageSubscreen = 'heritage_map' | 'disputes' | 'records' | 'vouching';
type PeopleFilter = 'all' | 'leaders' | 'family';
type ResourceFilter = 'all' | 'documents' | 'contacts' | 'opportunities';
type UpdatesFilter = 'all' | CommunityNoticeCategory;

interface CommunityPageProps {
  uid: string;
  communityId: string;
  initialTab?: CommunityPageTab;
  initialSubscreen?: CommunityPageSubscreen;
  initialOpenJoin?: boolean;
  initialInviteId?: string;
  backSignal?: number;
  onSubHeaderChange?: (header: { title: string; subtitle?: string } | null) => void;
  onBack: () => void;
  onNavigateToPlaces?: () => void;
  onOpenPlace?: (target: PlaceTarget) => void;
  onOpenMessages?: (target?: import('../types.ts').OpenChatTarget) => void;
  onOpenManageCommunity?: (communityId: string) => void;
  onChanged?: () => Promise<void> | void;
  onTitleResolved?: (name: string) => void;
  stewardRequestsEnabled?: boolean;
  pendingStewardInvite?: StewardInviteRecord | null;
  onOpenStewardRequest?: (prefill: StewardRequestPrefill) => void;
  onRefreshStewardInvites?: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return 'GS';
}

function formatPlaceShort(c: {
  village?: string;
  district?: string;
  region?: string;
  country?: string;
}): string {
  return (
    c.village?.trim() ||
    c.district?.trim() ||
    c.region?.trim() ||
    c.country?.trim() ||
    ''
  );
}

function formatPlaceFull(c: {
  village?: string;
  district?: string;
  region?: string;
  country?: string;
}): string {
  return [c.village, c.district, c.region, c.country]
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(', ');
}

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= 0) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const diffDays = Math.floor(diffSec / 86400);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatLeaderRole(role: CommunityStewardRole, roleTitle?: string): string {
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

function formatCategoryLabel(category: CommunityNoticeCategory): string {
  if (category === 'event') return 'Event';
  if (category === 'request') return 'Request';
  return 'Announcement';
}

const REPORT_REASONS: Array<{ id: CommunityNoticeReportReason; label: string }> = [
  { id: 'inappropriate', label: 'Breaks community rules' },
  { id: 'privacy_concern', label: 'Shares private details without permission' },
  { id: 'harassment', label: 'Disrespectful conduct' },
  { id: 'inaccurate', label: 'Inaccurate information' },
  { id: 'spam', label: 'Spam or unrelated content' },
];

export const CommunityPage: React.FC<CommunityPageProps> = ({
  uid,
  communityId,
  initialTab,
  initialSubscreen,
  initialOpenJoin = false,
  initialInviteId,
  backSignal = 0,
  onSubHeaderChange,
  onBack,
  onNavigateToPlaces,
  onOpenPlace,
  onOpenMessages,
  onOpenManageCommunity,
  onChanged,
  onTitleResolved,
  stewardRequestsEnabled = false,
  pendingStewardInvite = null,
  onOpenStewardRequest,
  onRefreshStewardInvites,
}) => {
  const { userOverview } = useAuth();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [actionErrorMsg, setActionErrorMsg] = useState<string | null>(null);
  const [stewardInviteBusy, setStewardInviteBusy] = useState(false);

  // Member workspace data (populated only for confirmed members)
  const [workspace, setWorkspace] = useState<CommunityWorkspaceData | null>(null);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>([]);

  // Visitor / summary fallback data (populated for all viewers)
  const [discovery, setDiscovery] = useState<CommunityDiscovery | null>(null);
  const [publicProfile, setPublicProfile] = useState<CommunityPublicProfile | null>(null);
  const [myMembershipSummary, setMyMembershipSummary] = useState<CommunityMembership | null>(null);
  const [places, setPlaces] = useState<PlaceWithConnection[]>([]);

  // Tabs & deeper subscreens
  const [activeTab, setActiveTab] = useState<CommunityPageTab>(initialTab || 'about');
  const [activeSubscreen, setActiveSubscreen] = useState<CommunityPageSubscreen | null>(
    initialSubscreen || null,
  );
  const [tabInitialized, setTabInitialized] = useState(false);

  // Disputes subscreen prefill/focus
  const [disputePrefill, setDisputePrefill] = useState<DisputePrefillTarget | null>(null);
  const [focusDisputeId, setFocusDisputeId] = useState<string | null>(null);

  // Verify-with-note modal (for stewards / field agents on heritage map & records)
  const [verifyTarget, setVerifyTarget] = useState<{
    targetCollection: 'memberships' | 'verifications';
    targetId: string;
    title: string;
    currentTier: CommunityVerificationTier;
    vouchCount: number;
  } | null>(null);
  const [verifyNote, setVerifyNote] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  // Community records & vouching subscreens state
  const [showAddRecordForm, setShowAddRecordForm] = useState(false);
  const [recordType, setRecordType] = useState<CommunityVerificationRecordType>('place_heritage');
  const [recordNote, setRecordNote] = useState('');
  const [recordBusy, setRecordBusy] = useState(false);
  const [vouchBusyId, setVouchBusyId] = useState<string | null>(null);

  // Updates filter & drafts
  const [updatesFilter, setUpdatesFilter] = useState<UpdatesFilter>('all');
  const [draftsExpanded, setDraftsExpanded] = useState(false);

  // People filters
  const [peopleSearch, setPeopleSearch] = useState('');
  const [peopleFilter, setPeopleFilter] = useState<PeopleFilter>('all');

  // Resources filter
  const [resourceFilter, setResourceFilter] = useState<ResourceFilter>('all');

  // Rules modal
  const [showRulesModal, setShowRulesModal] = useState(false);

  // Join & Leave modals
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinMemberType, setJoinMemberType] = useState<CommunityMemberType>('resident');
  const [joinSubmitting, setJoinSubmitting] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);

  // Compose / edit post modal
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [editingNotice, setEditingNotice] = useState<CommunityNotice | null>(null);
  const [postCategory, setPostCategory] = useState<CommunityNoticeCategory>('announcement');
  const [postTitle, setPostTitle] = useState('');
  const [postText, setPostText] = useState('');
  const [postEventDate, setPostEventDate] = useState('');
  const [postEventLocation, setPostEventLocation] = useState('');
  const [postBusy, setPostBusy] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);

  // Report notice modal
  const [reportTarget, setReportTarget] = useState<CommunityNotice | null>(null);
  const [reportReason, setReportReason] = useState<CommunityNoticeReportReason>('inappropriate');
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  // Contact details modal (when verified contact has contactNote and user taps Message)
  const [contactModalEntry, setContactModalEntry] = useState<CommunityDirectoryEntry | null>(null);
  const [resourceContactModal, setResourceContactModal] = useState<CommunityResource | null>(null);
  const [enquiryResource, setEnquiryResource] = useState<CommunityResource | null>(null);
  const [enquiryPersona, setEnquiryPersona] = useState<'member' | 'diaspora' | 'partner'>('member');
  const [pollBusyId, setPollBusyId] = useState<string | null>(null);
  const [nomineeBusy, setNomineeBusy] = useState(false);

  // Directory visibility opt-in modal (all 9 opt-in fields per Brief Rule 12)
  const [showDirVisibilityModal, setShowDirVisibilityModal] = useState(false);
  const [showMoreDirFields, setShowMoreDirFields] = useState(false);
  const [dirSaving, setDirSaving] = useState(false);
  const [dirError, setDirError] = useState<string | null>(null);
  const [dirDisplayName, setDirDisplayName] = useState('');
  const [dirShowDisplayName, setDirShowDisplayName] = useState(true);
  const [dirRoleOrCraft, setDirRoleOrCraft] = useState('');
  const [dirShowRoleOrCraft, setDirShowRoleOrCraft] = useState(false);
  const [dirLocality, setDirLocality] = useState('');
  const [dirShowLocality, setDirShowLocality] = useState(false);
  const [dirShowMemberType, setDirShowMemberType] = useState(false);
  const [dirSkills, setDirSkills] = useState('');
  const [dirShowSkills, setDirShowSkills] = useState(false);
  const [dirHeritageOrigin, setDirHeritageOrigin] = useState('');
  const [dirShowHeritageOrigin, setDirShowHeritageOrigin] = useState(false);
  const [dirBio, setDirBio] = useState('');
  const [dirShowBio, setDirShowBio] = useState(false);
  const [dirLanguagesText, setDirLanguagesText] = useState('');
  const [dirShowLanguages, setDirShowLanguages] = useState(false);
  const [dirContactNote, setDirContactNote] = useState('');
  const [dirShowContactNote, setDirShowContactNote] = useState(false);

  const showTempSuccess = (msg: string) => {
    setActionErrorMsg(null);
    setFeedbackMsg(msg);
    window.setTimeout(() => setFeedbackMsg(null), 5000);
  };

  const loadPage = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [myMemberships, allDiscoveries, loadedPlaces, pubProf, loadedFamily] = await Promise.all([
        listMyCommunityMembershipsFs(uid).catch(() => []),
        searchCommunityDiscoveriesFs().catch(() => [] as CommunityDiscovery[]),
        getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]),
        getPublicCommunityProfileFs(communityId).catch(() => null),
        getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
      ]);

      const discMatch = allDiscoveries.find((d) => d.communityId === communityId) || null;
      const memSummary = myMemberships.find((m) => m.communityId === communityId) || null;

      setDiscovery(discMatch || memSummary?.discovery || null);
      setMyMembershipSummary(memSummary?.membership || null);
      setPublicProfile(pubProf || memSummary?.publicProfile || null);
      setPlaces(loadedPlaces);
      setFamilyMembers(loadedFamily);

      const isConfirmed = memSummary?.membership.status === 'confirmed';
      let ws: CommunityWorkspaceData | null = null;
      if (isConfirmed) {
        ws = await getCommunityWorkspaceFs(uid, communityId);
        setWorkspace(ws);
      } else {
        setWorkspace(null);
      }

      const resolvedName =
        ws?.community.name ||
        discMatch?.name ||
        memSummary?.discovery.name ||
        (pubProf?.enabled && pubProf.visibility.showName ? pubProf.name : '') ||
        'Community';
      onTitleResolved?.(resolvedName);

      if (!tabInitialized) {
        if (initialTab) {
          setActiveTab(initialTab);
        } else {
          setActiveTab(isConfirmed ? 'updates' : 'about');
        }
        setTabInitialized(true);
      }
    } catch (err) {
      setLoadError(formatFirestoreUiError(err, 'Could not open this community right now.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setTabInitialized(false);
    void loadPage();
  }, [uid, communityId]);

  useEffect(() => {
    if (initialOpenJoin && !loading && myMembershipSummary?.status !== 'confirmed') {
      setShowJoinModal(true);
    }
  }, [initialOpenJoin, loading, myMembershipSummary?.status]);

  const isConfirmedMember = workspace !== null && workspace.myMembership.status === 'confirmed';
  const isPendingMember = !isConfirmedMember && myMembershipSummary?.status === 'pending';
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
  const isStewardOrAgent = isGovSteward || Boolean(workspace?.isPlaceApprover);
  const canVerifyRecords = isGovSteward || isFieldAgent;

  const primaryHomePlace = useMemo(
    () => resolvePrimaryHomePlace(places, userOverview?.user?.primaryHomePlaceId || null),
    [places, userOverview?.user?.primaryHomePlaceId],
  );

  const communityName =
    workspace?.community.name ||
    discovery?.name ||
    (publicProfile?.enabled && publicProfile.visibility.showName ? publicProfile.name : '') ||
    'Community';

  const communityPhotoUrl = workspace?.community.photoUrl || discovery?.photoUrl || '';
  const communityJoinMode = workspace?.community.joinMode || discovery?.joinMode || 'request';
  const inviteRequiredBlocked = communityJoinMode === 'invite_only' && !initialInviteId;

  const communityStatus =
    workspace?.community.status || discovery?.status || publicProfile?.communityStatus || 'forming';
  const hasVettedSteward = Boolean(
    workspace?.community.hasVettedSteward || discovery?.hasVettedSteward,
  );
  const isCommunityActive = communityStatus === 'active';

  const placeSource = workspace?.community ||
    discovery ||
    (publicProfile?.enabled && publicProfile.visibility.showLocation ? publicProfile : null) || {
      village: '',
      district: '',
      region: '',
      country: '',
    };

  const placeShortLabel = formatPlaceShort(placeSource);
  const placeFullLabel = formatPlaceFull(placeSource);

  const familyLinkedUidSet = useMemo(() => {
    const set = new Set<string>();
    for (const f of familyMembers) {
      if (f.linkedUid) set.add(f.linkedUid);
    }
    return set;
  }, [familyMembers]);

  const stewardByUid = useMemo(() => {
    const map = new Map<string, { role: CommunityStewardRole; roleTitle?: string }>();
    for (const s of workspace?.stewards || []) {
      if (s.status === 'active') {
        map.set(s.personUid, { role: s.role, roleTitle: s.roleTitle });
      }
    }
    return map;
  }, [workspace?.stewards]);

  // Updates feed: published & approved notices, plus author's own drafts
  const visibleUpdates = useMemo(() => {
    if (!workspace) return [];
    return workspace.notices.filter(
      (n) => n.status === 'published' && n.moderationState === 'approved',
    );
  }, [workspace]);

  const filteredUpdates = useMemo(() => {
    if (updatesFilter === 'all') return visibleUpdates;
    return visibleUpdates.filter((n) => n.category === updatesFilter);
  }, [visibleUpdates, updatesFilter]);

  const myDraftNotices = useMemo(() => {
    if (!workspace) return [];
    return workspace.notices.filter((n) => n.status === 'draft' && n.authorUid === uid);
  }, [workspace, uid]);

  const pendingMembershipsForVouch = useMemo(() => {
    if (!workspace) return [];
    return workspace.memberships.filter(
      (m) => m.status === 'pending' && m.personUid !== uid,
    );
  }, [workspace, uid]);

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

  const openDisputesCount = useMemo(() => {
    if (!workspace) return 0;
    return workspace.disputes.filter(
      (d) => d.status === 'open' || d.status === 'contested' || d.status === 'under_review',
    ).length;
  }, [workspace]);

  const disputedRecordIds = useMemo(() => {
    const set = new Set<string>();
    for (const d of workspace?.disputes || []) {
      if (d.status !== 'dismissed' && d.targetRecordId) {
        set.add(d.targetRecordId);
      }
    }
    return set;
  }, [workspace?.disputes]);

  const activeGovStewardCount = useMemo(() => {
    if (!workspace) return 0;
    return workspace.stewards.filter((s) => s.status === 'active' && s.role !== 'field_agent')
      .length;
  }, [workspace]);

  const pendingDualActions = useMemo(() => {
    if (!workspace) return [];
    return (workspace.actions || []).filter(
      (a) => a.status === 'proposed' || a.status === 'approved',
    );
  }, [workspace]);

  const canSeeHeritageMap = Boolean(
    isConfirmedMember ||
      (publicProfile?.enabled && publicProfile.visibility.showHeritageMap),
  );
  const heritageLinksForDisplay = isConfirmedMember
    ? workspace?.heritageLinks || []
    : publicProfile?.heritageLinks || [];

  // Step back from deeper subscreen when shell Back button is tapped
  useEffect(() => {
    if (backSignal <= 0) return;
    if (activeSubscreen) {
      setActiveSubscreen(null);
      setDisputePrefill(null);
      setFocusDisputeId(null);
    }
  }, [backSignal]);

  // Keep shell header synchronized with active subscreen
  useEffect(() => {
    if (!onSubHeaderChange) return;
    if (!activeSubscreen) {
      onSubHeaderChange(null);
      return;
    }
    const titleMap: Record<CommunityPageSubscreen, string> = {
      heritage_map: 'Heritage map',
      disputes: 'Corrections & disputes',
      records: 'Community records & notes',
      vouching: 'Waiting for vouches',
    };
    onSubHeaderChange({ title: titleMap[activeSubscreen], subtitle: communityName });
  }, [activeSubscreen, communityName, onSubHeaderChange]);

  // People list: ONLY members who chose to be listed (entryKind === 'person' && listed === true)
  const listedPeople = useMemo(() => {
    if (!workspace) return [];
    return workspace.directoryEntries.filter(
      (e) => e.entryKind === 'person' && e.listed === true,
    );
  }, [workspace]);

  const filteredPeople = useMemo(() => {
    const q = peopleSearch.trim().toLowerCase();
    return listedPeople.filter((entry) => {
      const stewInfo = stewardByUid.get(entry.ownerUid);
      const isLeader = Boolean(stewInfo && stewInfo.role !== 'field_agent');
      const isFamily = familyLinkedUidSet.has(entry.ownerUid);
      if (peopleFilter === 'leaders' && !isLeader) return false;
      if (peopleFilter === 'family' && !isFamily) return false;
      if (!q) return true;
      const displayName = entry.listingFields.showDisplayName ? entry.displayName : 'Confirmed member';
      const searchable = [
        displayName,
        stewInfo ? formatLeaderRole(stewInfo.role, stewInfo.roleTitle) : 'Member',
        entry.listingFields.showRoleOrCraft ? entry.roleOrCraft : '',
        entry.listingFields.showLocality ? entry.locality : '',
        entry.listingFields.showHeritageOrigin ? entry.heritageOrigin : '',
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(q);
    });
  }, [listedPeople, peopleSearch, peopleFilter, stewardByUid, familyLinkedUidSet]);

  // Resources -> Published community resources + Verified Contacts from directoryEntries
  const publishedResources = useMemo(() => {
    if (!workspace) return [] as CommunityResource[];
    return (workspace.resources || []).filter((r) => r.status === 'published');
  }, [workspace]);

  const filteredPublishedResources = useMemo(() => {
    if (resourceFilter === 'all') return publishedResources;
    const kindMap: Record<Exclude<ResourceFilter, 'all'>, CommunityResource['resourceKind']> = {
      documents: 'document',
      contacts: 'contact',
      opportunities: 'opportunity',
    };
    return publishedResources.filter((r) => r.resourceKind === kindMap[resourceFilter]);
  }, [publishedResources, resourceFilter]);

  const resourceContacts = useMemo(() => {
    if (!workspace) return [];
    return workspace.directoryEntries.filter((entry) => {
      if (!entry.listed) return false;
      if (entry.entryKind === 'organisation' || entry.entryKind === 'enterprise') return true;
      return (
        entry.verificationTier === 'verified' &&
        entry.listingFields.showContactNote &&
        Boolean(entry.contactNote.trim())
      );
    });
  }, [workspace]);

  // Pending leader proposal targeting the current user (e.g. 1-admin community awaiting nominee acceptance)
  const myNomineeLeaderProposal = useMemo<CommunityStewardAction | null>(() => {
    if (!workspace) return null;
    return (
      (workspace.actions || []).find(
        (a) =>
          a.actionType === 'appoint_steward' &&
          a.targetId === uid &&
          (a.status === 'proposed' || a.status === 'approved'),
      ) || null
    );
  }, [workspace, uid]);

  // Leaders on About tab (ONLY active/approved leaders — never proposed leaders)
  const visibleLeaders = useMemo(() => {
    if (workspace) {
      return workspace.stewards
        .filter((s) => s.status === 'active' && s.role !== 'field_agent')
        .map((s) => ({
          uid: s.personUid,
          displayName: s.personDisplayName,
          role: formatLeaderRole(s.role, s.roleTitle),
          isVetted: Boolean(s.vettedByAdminUid),
        }));
    }
    if (publicProfile?.enabled && publicProfile.visibility.showNamedStewards) {
      return publicProfile.namedStewards.map((s) => ({
        uid: s.uid,
        displayName: s.displayName,
        role: formatLeaderRole(s.role),
        isVetted: hasVettedSteward,
      }));
    }
    return [];
  }, [workspace, publicProfile, hasVettedSteward]);

  const userFullName =
    userOverview?.person?.firstName
      ? `${userOverview.person.firstName} ${userOverview.person.lastName || ''}`.trim()
      : userOverview?.user.displayName || 'Member';

  const handleStewardInviteDecision = async (accept: boolean) => {
    if (!pendingStewardInvite) return;
    setStewardInviteBusy(true);
    setActionErrorMsg(null);
    setFeedbackMsg(null);
    try {
      if (accept) {
        await acceptStewardInviteFs(uid, userFullName, pendingStewardInvite.id);
        setFeedbackMsg(`You are now a vetted steward of ${communityName}.`);
      } else {
        await declineStewardInviteFs(pendingStewardInvite.id);
        setFeedbackMsg('You declined the steward invitation.');
      }
      await loadPage();
      await onChanged?.();
      onRefreshStewardInvites?.();
    } catch (err) {
      setActionErrorMsg(
        formatFirestoreUiError(err, 'Could not update your steward invitation right now.'),
      );
    } finally {
      setStewardInviteBusy(false);
    }
  };

  const joinEligibility = useMemo(() => {
    if (!discovery) return { matches: false, reason: 'Add your place of origin first.' };
    return doesPrimaryHomePlaceMatchCommunity(primaryHomePlace, discovery);
  }, [primaryHomePlace, discovery]);

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inviteRequiredBlocked) {
      setJoinError('This community is by invitation only. Ask an administrator for an invite link.');
      return;
    }
    setJoinSubmitting(true);
    setJoinError(null);
    try {
      await requestJoinCommunityFs(uid, communityId, joinMemberType, {
        inviteId: initialInviteId,
        declaredOrigin: primaryHomePlace ? formatHomePlaceSummary(primaryHomePlace) : '',
      });
      setShowJoinModal(false);
      await loadPage();
      await onChanged?.();
      showTempSuccess(`Request sent to join ${communityName}. Waiting for approval.`);
    } catch (err) {
      setJoinError(formatFirestoreUiError(err, 'Could not send your join request.'));
    } finally {
      setJoinSubmitting(false);
    }
  };

  const handleVotePoll = async (poll: CommunityPoll, optionId: string) => {
    setPollBusyId(poll.id);
    setActionErrorMsg(null);
    try {
      await castCommunityPollVoteFs(uid, communityId, poll.id, optionId);
      await loadPage();
      showTempSuccess('Your vote has been recorded.');
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'We could not save your vote. Try again.'));
    } finally {
      setPollBusyId(null);
    }
  };

  const handleNomineeDecision = async (accept: boolean) => {
    if (!myNomineeLeaderProposal) return;
    setNomineeBusy(true);
    setActionErrorMsg(null);
    try {
      if (accept) {
        await approveProposedLeaderFs(uid, communityId, myNomineeLeaderProposal.id);
        showTempSuccess('You are now a community leader.');
      } else {
        await declineProposedLeaderFs(uid, communityId, myNomineeLeaderProposal.id);
        showTempSuccess('Leader invitation declined.');
      }
      await loadPage();
      await onChanged?.();
    } catch (err) {
      setActionErrorMsg(
        formatFirestoreUiError(err, 'We could not update that leader invitation. Try again.'),
      );
    } finally {
      setNomineeBusy(false);
    }
  };

  const handleWithdrawOrLeave = async () => {
    setLeaveBusy(true);
    setActionErrorMsg(null);
    try {
      await withdrawOrLeaveCommunityFs(uid, communityId);
      setShowLeaveModal(false);
      await onChanged?.();
      if (isConfirmedMember) {
        onBack();
      } else {
        await loadPage();
        showTempSuccess(`Withdrew your request to join ${communityName}.`);
      }
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not update your membership right now.'));
    } finally {
      setLeaveBusy(false);
    }
  };

  const openNewPostModal = () => {
    setEditingNotice(null);
    setPostCategory('announcement');
    setPostTitle('');
    setPostText('');
    setPostEventDate('');
    setPostEventLocation('');
    setPostError(null);
    setShowComposeModal(true);
  };

  const openEditPostModal = (notice: CommunityNotice) => {
    setEditingNotice(notice);
    setPostCategory(notice.category);
    setPostTitle(notice.title);
    setPostText(notice.text);
    setPostEventDate(notice.eventDate);
    setPostEventLocation(notice.eventLocation);
    setPostError(null);
    setShowComposeModal(true);
  };

  const submitPost = async (targetStatus: 'published' | 'draft') => {
    if (!postTitle.trim() || !postText.trim()) {
      setPostError('Please add both a title and a message.');
      return;
    }
    setPostBusy(true);
    setPostError(null);
    try {
      if (editingNotice) {
        await updateOwnCommunityNoticeFs(communityId, editingNotice.id, {
          category: postCategory,
          eventDate: postEventDate,
          eventLocation: postEventLocation,
          title: postTitle,
          text: postText,
          status: targetStatus,
        });
      } else {
        await createCommunityNoticeFs(uid, communityId, {
          category: postCategory,
          eventDate: postEventDate,
          eventLocation: postEventLocation,
          title: postTitle,
          text: postText,
          status: targetStatus,
        });
      }
      setShowComposeModal(false);
      setEditingNotice(null);
      await loadPage();
      await onChanged?.();
      showTempSuccess(
        targetStatus === 'draft'
          ? 'Saved to your drafts.'
          : editingNotice
            ? 'Update published.'
            : 'Update shared with the community.',
      );
    } catch (err) {
      setPostError(formatFirestoreUiError(err, 'Could not save this update.'));
    } finally {
      setPostBusy(false);
    }
  };

  const handleSavePost = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitPost('published');
  };

  const handleDeleteOwnPost = async (notice: CommunityNotice) => {
    setActionErrorMsg(null);
    try {
      await deleteOwnCommunityNoticeFs(communityId, notice.id);
      await loadPage();
      await onChanged?.();
      showTempSuccess('Update deleted.');
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not delete this update.'));
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    setReportBusy(true);
    setActionErrorMsg(null);
    try {
      await reportCommunityNoticeFs(uid, communityId, reportTarget.id, reportReason, reportDetails);
      setReportTarget(null);
      setReportDetails('');
      await loadPage();
      showTempSuccess('Report sent to the community administrators.');
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not send report.'));
    } finally {
      setReportBusy(false);
    }
  };

  const openDirVisibilityModal = () => {
    const existing = workspace?.myDirectoryEntry;
    setDirDisplayName(
      existing?.displayName || workspace?.myMembership.personDisplayName || userFullName,
    );
    setDirShowDisplayName(existing ? existing.listingFields.showDisplayName : true);
    setDirRoleOrCraft(existing?.roleOrCraft || '');
    setDirShowRoleOrCraft(Boolean(existing?.listingFields.showRoleOrCraft));
    setDirLocality(existing?.locality || placeShortLabel || '');
    setDirShowLocality(Boolean(existing?.listingFields.showLocality));
    setDirShowMemberType(Boolean(existing?.listingFields.showMemberType));
    setDirSkills(existing?.skills || '');
    setDirShowSkills(Boolean(existing?.listingFields.showSkills));
    setDirHeritageOrigin(existing?.heritageOrigin || '');
    setDirShowHeritageOrigin(Boolean(existing?.listingFields.showHeritageOrigin));
    setDirBio(existing?.bio || '');
    setDirShowBio(Boolean(existing?.listingFields.showBio));
    setDirLanguagesText((existing?.languages || []).join(', '));
    setDirShowLanguages(Boolean(existing?.listingFields.showLanguages));
    setDirContactNote(existing?.contactNote || '');
    setDirShowContactNote(Boolean(existing?.listingFields.showContactNote));
    setShowMoreDirFields(false);
    setDirError(null);
    setShowDirVisibilityModal(true);
  };

  const handleSaveDirectoryListing = async (mode: 'show' | 'hide' | 'withdraw') => {
    if (!workspace) return;
    setDirSaving(true);
    setDirError(null);
    try {
      if (mode === 'hide') {
        await hideMyCommunityDirectoryListingFs(uid, communityId);
      } else if (mode === 'withdraw') {
        await withdrawMyCommunityDirectoryListingFs(uid, communityId);
      } else {
        const parsedLanguages = dirLanguagesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 10);
        const listingFields: CommunityDirectoryListingFields = {
          showDisplayName: dirShowDisplayName,
          showRoleOrCraft: dirShowRoleOrCraft && Boolean(dirRoleOrCraft.trim()),
          showLocality: dirShowLocality && Boolean(dirLocality.trim()),
          showMemberType: dirShowMemberType,
          showSkills: dirShowSkills && Boolean(dirSkills.trim()),
          showHeritageOrigin: dirShowHeritageOrigin && Boolean(dirHeritageOrigin.trim()),
          showBio: dirShowBio && Boolean(dirBio.trim()),
          showLanguages: dirShowLanguages && parsedLanguages.length > 0,
          showContactNote: dirShowContactNote && Boolean(dirContactNote.trim()),
        };
        await saveMyCommunityDirectoryEntryFs(uid, communityId, {
          entryKind: 'person',
          listed: true,
          listingFields,
          displayName: dirDisplayName.trim() || workspace.myMembership.personDisplayName || userFullName,
          roleOrCraft: dirRoleOrCraft.trim(),
          locality: dirLocality.trim(),
          skills: dirSkills.trim(),
          heritageOrigin: dirHeritageOrigin.trim(),
          bio: dirBio.trim(),
          languages: parsedLanguages,
          contactNote: dirContactNote.trim(),
        });
      }
      setShowDirVisibilityModal(false);
      await loadPage();
      showTempSuccess(
        mode === 'show'
          ? 'Your People listing has been saved.'
          : mode === 'hide'
            ? 'You are now hidden from People.'
            : 'Your People listing has been removed completely.',
      );
    } catch (err) {
      setDirError(formatFirestoreUiError(err, 'Could not update your visibility setting.'));
    } finally {
      setDirSaving(false);
    }
  };

  const handleSubmitCommunityRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recordNote.trim()) return;
    setRecordBusy(true);
    setActionErrorMsg(null);
    try {
      await submitCommunityVerificationFs(uid, communityId, {
        recordType,
        evidenceNote: recordNote.trim(),
      });
      setRecordNote('');
      setShowAddRecordForm(false);
      await loadPage();
      showTempSuccess('Record submitted. Other members can now vouch for it.');
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not submit this record.'));
    } finally {
      setRecordBusy(false);
    }
  };

  const handleVouchVerification = async (verificationId: string) => {
    setVouchBusyId(`verif_${verificationId}`);
    setActionErrorMsg(null);
    try {
      await communityConfirmVerificationFs(uid, communityId, verificationId);
      await loadPage();
      showTempSuccess('Your vouch has been recorded.');
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not record your vouch.'));
    } finally {
      setVouchBusyId(null);
    }
  };

  const handleVouchPendingMember = async (memberUid: string, displayName: string) => {
    setVouchBusyId(`mem_${memberUid}`);
    setActionErrorMsg(null);
    try {
      await vouchForPendingMemberFs(uid, communityId, memberUid);
      await loadPage();
      showTempSuccess(`You vouched for ${displayName}.`);
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not record your vouch.'));
    } finally {
      setVouchBusyId(null);
    }
  };

  const handleVerifyWithNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyTarget || !verifyNote.trim()) return;
    setVerifyBusy(true);
    setActionErrorMsg(null);
    try {
      await verifyWithEvidenceNoteFs(uid, communityId, {
        targetCollection: verifyTarget.targetCollection,
        targetId: verifyTarget.targetId,
        evidenceNote: verifyNote.trim(),
      });
      setVerifyTarget(null);
      setVerifyNote('');
      await loadPage();
      showTempSuccess('Marked as Verified with your note.');
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not verify this record.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-4 sm:px-6">
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3">
          <div className="flex items-center gap-3.5">
            <div className="h-16 w-16 rounded-2xl bg-gs-field animate-pulse shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-5 w-44 rounded bg-gs-field animate-pulse" />
              <div className="h-4 w-24 rounded-full bg-gs-field animate-pulse" />
            </div>
          </div>
          <div className="h-11 w-32 rounded-[22px] bg-gs-field animate-pulse" />
        </div>
        <div className="h-11 rounded-[22px] bg-gs-field animate-pulse" />
        <div className="h-32 rounded-2xl border border-gs-border bg-gs-surface animate-pulse" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-6 sm:px-6">
        <div
          role="alert"
          className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3"
        >
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-error-bg text-gs-error-fg">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-[15px] font-semibold text-gs-text">{loadError}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-5 text-[14px] font-bold text-gs-text hover:bg-gs-field"
            >
              Back
            </button>
            <button
              type="button"
              onClick={() => void loadPage()}
              className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white"
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Deeper Subscreens: Heritage Map, Corrections & Disputes, Community Records, Member Vouching
  if (activeSubscreen) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-3 sm:px-6 sm:py-5">
        {feedbackMsg && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-2xl bg-gs-success-bg px-4 py-3 text-[13px] font-semibold text-gs-success-fg"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{feedbackMsg}</span>
          </div>
        )}
        {actionErrorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-2xl bg-gs-error-bg px-4 py-3 text-[13px] font-semibold text-gs-error-fg"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{actionErrorMsg}</span>
          </div>
        )}

        {activeSubscreen === 'heritage_map' && (
          <CommunityHeritageMap
            communityName={communityName}
            communityLocationLabel={placeFullLabel || placeShortLabel}
            links={heritageLinksForDisplay}
            verifications={workspace?.verifications || []}
            currentUid={isConfirmedMember ? uid : undefined}
            communityId={isConfirmedMember ? communityId : undefined}
            canVerify={canVerifyRecords}
            isGovSteward={isGovSteward}
            readOnly={!isConfirmedMember}
            disputedIds={disputedRecordIds}
            onRefresh={async (msg) => {
              await loadPage();
              if (msg) showTempSuccess(msg);
            }}
            onFlagHeritageLink={(link) => {
              setDisputePrefill({
                targetRecordType: 'lineage',
                targetRecordId: link.id,
                subjectLabel: `Heritage link: ${link.originPlaceName}`,
              });
              setFocusDisputeId(null);
              setActiveSubscreen('disputes');
            }}
            onOpenDisputeForRecord={(recordId) => {
              const found = (workspace?.disputes || []).find((d) => d.targetRecordId === recordId);
              setFocusDisputeId(found?.id || null);
              setDisputePrefill(null);
              setActiveSubscreen('disputes');
            }}
            onOpenVerifyModal={(target) => {
              setVerifyTarget(target);
              setVerifyNote('');
            }}
          />
        )}

        {activeSubscreen === 'disputes' && workspace && (
          <CommunityDisputeTools
            uid={uid}
            communityId={communityId}
            communityName={communityName}
            communityRulesText={workspace.community.rulesText || ''}
            isGovSteward={isGovSteward}
            govStewardCount={activeGovStewardCount}
            disputes={workspace.disputes}
            pendingDualActions={pendingDualActions}
            allActions={workspace.actions || []}
            memberships={workspace.memberships}
            verifications={workspace.verifications}
            directoryEntries={workspace.directoryEntries}
            heritageLinks={workspace.heritageLinks}
            notices={workspace.notices}
            memberNameByUid={memberNameByUid}
            prefillTarget={disputePrefill}
            focusDisputeId={focusDisputeId}
            onClearPrefill={() => setDisputePrefill(null)}
            onOpenRules={() => setShowRulesModal(true)}
            onRefresh={async (msg) => {
              await loadPage();
              if (msg) showTempSuccess(msg);
            }}
          />
        )}

        {activeSubscreen === 'records' && workspace && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-4 sm:p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-[16px] sm:text-[18px] font-bold text-gs-text">
                    Community records &amp; notes
                  </h2>
                  <p className="text-[13px] text-gs-muted leading-relaxed">
                    Submit lineage, heritage, or community records. Two member vouches mark a record Community verified; leaders or field helpers can add a verification note.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddRecordForm((v) => !v)}
                  className="min-h-11 shrink-0 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-white"
                >
                  {showAddRecordForm ? 'Close form' : 'Submit a record'}
                </button>
              </div>

              {showAddRecordForm && (
                <form
                  onSubmit={handleSubmitCommunityRecord}
                  className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
                >
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-gs-muted">
                      Record type
                    </label>
                    <select
                      value={recordType}
                      onChange={(e) =>
                        setRecordType(e.target.value as CommunityVerificationRecordType)
                      }
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                    >
                      <option value="place_heritage">Place or heritage note</option>
                      <option value="lineage">Lineage note</option>
                      <option value="membership">Membership note</option>
                      <option value="directory_entry">Directory note</option>
                      <option value="organisation">Community group or organisation</option>
                      <option value="custom_claim">Other suggestion or note</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[12px] font-semibold text-gs-muted">
                      Details
                    </label>
                    <textarea
                      rows={3}
                      required
                      minLength={5}
                      maxLength={800}
                      value={recordNote}
                      onChange={(e) => setRecordNote(e.target.value)}
                      placeholder="Write the heritage record, historical note, or community detail to share."
                      className="w-full rounded-xl border border-gs-border bg-gs-surface p-3 text-[14px] text-gs-text"
                    />
                  </div>
                  <div className="flex flex-col-reverse sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddRecordForm(false)}
                      className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-bold text-gs-text"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={recordBusy || !recordNote.trim()}
                      className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white disabled:opacity-50"
                    >
                      {recordBusy ? 'Submitting…' : 'Submit record'}
                    </button>
                  </div>
                </form>
              )}
            </section>

            {workspace.verifications.length === 0 ? (
              <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-1.5">
                <p className="text-[15px] font-semibold text-gs-text">No community records yet</p>
                <p className="text-[13px] text-gs-muted">
                  Members can submit heritage, lineage, or community notes here for peer vouching.
                </p>
              </section>
            ) : (
              <div className="space-y-3">
                {workspace.verifications.map((verif) => {
                  const isOwn = verif.createdByUid === uid;
                  const vouchCount = verif.confirmedByUids.length;
                  const alreadyVouched = verif.confirmedByUids.includes(uid);
                  const canVouch = !isOwn && !alreadyVouched && verif.tier !== 'verified';
                  const canVerifyNow = canVerifyRecords && !isOwn && verif.tier !== 'verified';
                  const tierLabel =
                    verif.tier === 'verified'
                      ? 'Verified'
                      : verif.tier === 'community-confirmed'
                        ? 'Community verified'
                        : 'Self-reported';
                  return (
                    <article
                      key={verif.id}
                      className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <span className="font-bold uppercase tracking-wide text-gs-muted">
                          {verif.recordType.replace(/_/g, ' ')}
                        </span>
                        <span
                          className={`rounded-xl px-2.5 py-0.5 font-bold ${
                            verif.tier === 'verified'
                              ? 'bg-gs-success-bg text-gs-success-fg'
                              : verif.tier === 'community-confirmed'
                                ? 'bg-gs-green-tint text-gs-green'
                                : 'bg-gs-field text-gs-muted'
                          }`}
                        >
                          {tierLabel}
                        </span>
                      </div>

                      <p className="text-[14px] text-gs-text leading-relaxed whitespace-pre-wrap">
                        {verif.evidenceNote || 'Submitted community record'}
                      </p>

                      <p className="text-[12px] text-gs-muted">
                        By {memberNameByUid.get(verif.createdByUid) || 'Member'} ·{' '}
                        {verif.tier === 'verified'
                          ? 'Verified with note'
                          : `${vouchCount} of 2 member vouches`}
                      </p>

                      <div className="flex flex-wrap gap-2 pt-1">
                        {canVouch && (
                          <button
                            type="button"
                            disabled={vouchBusyId === `verif_${verif.id}`}
                            onClick={() => void handleVouchVerification(verif.id)}
                            className="min-h-11 rounded-[22px] border border-gs-green bg-gs-surface px-4 text-[13px] font-bold text-gs-green hover:bg-gs-green-tint disabled:opacity-50"
                          >
                            {vouchBusyId === `verif_${verif.id}` ? 'Saving…' : 'Vouch for record'}
                          </button>
                        )}
                        {canVerifyNow && (
                          <button
                            type="button"
                            onClick={() => {
                              setVerifyTarget({
                                targetCollection: 'verifications',
                                targetId: verif.id,
                                title: verif.recordType.replace(/_/g, ' '),
                                currentTier: verif.tier,
                                vouchCount,
                              });
                              setVerifyNote('');
                            }}
                            className="min-h-11 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-white"
                          >
                            Verify with note
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setDisputePrefill({
                              targetRecordType: 'verification',
                              targetRecordId: verif.id,
                              subjectLabel: `Community record: ${verif.evidenceNote.slice(0, 60)}`,
                            });
                            setFocusDisputeId(null);
                            setActiveSubscreen('disputes');
                          }}
                          className="min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3.5 text-[12px] font-semibold text-gs-text inline-flex items-center gap-1.5"
                        >
                          <Flag className="h-3.5 w-3.5 text-gs-muted" />
                          <span>Flag correction</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeSubscreen === 'vouching' && workspace && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-4 sm:p-5 space-y-1.5">
              <h2 className="text-[16px] sm:text-[18px] font-bold text-gs-text">
                People waiting for member vouches
              </h2>
              <p className="text-[13px] text-gs-muted leading-relaxed">
                If you personally know someone who asked to join {communityName}, you can vouch for them. Two member vouches help confirm their connection.
              </p>
            </section>

            {pendingMembershipsForVouch.length === 0 ? (
              <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-1.5">
                <p className="text-[15px] font-semibold text-gs-text">No requests waiting right now</p>
                <p className="text-[13px] text-gs-muted">
                  When someone asks to join {communityName}, they will appear here.
                </p>
              </section>
            ) : (
              <div className="space-y-3">
                {pendingMembershipsForVouch.map((mem) => {
                  const vouchCount = mem.vouchers.length;
                  const alreadyVouched = mem.vouchers.includes(uid);
                  return (
                    <article
                      key={mem.personUid}
                      className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-[15px] font-bold text-gs-text">
                            {mem.personDisplayName}
                          </h3>
                          <p className="text-[13px] text-gs-muted">
                            {mem.memberType === 'extended' ? 'Extended member' : 'Resident'}
                            {mem.declaredOrigin ? ` · From ${mem.declaredOrigin}` : ''}
                          </p>
                          <p className="mt-1 text-[12px] text-gs-muted">
                            {vouchCount} of 2 member vouches
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {alreadyVouched ? (
                          <span className="inline-flex min-h-11 items-center gap-1.5 rounded-[22px] bg-gs-green-tint px-4 text-[13px] font-bold text-gs-green">
                            <Check className="h-4 w-4" />
                            <span>You vouched</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={vouchBusyId === `mem_${mem.personUid}`}
                            onClick={() =>
                              void handleVouchPendingMember(mem.personUid, mem.personDisplayName)
                            }
                            className="min-h-11 rounded-[22px] bg-gs-green px-4 text-[13px] font-bold text-white disabled:opacity-50"
                          >
                            {vouchBusyId === `mem_${mem.personUid}`
                              ? 'Saving…'
                              : 'I know this person (Vouch)'}
                          </button>
                        )}
                        {canVerifyRecords && (
                          <button
                            type="button"
                            onClick={() => {
                              setVerifyTarget({
                                targetCollection: 'memberships',
                                targetId: mem.personUid,
                                title: mem.personDisplayName,
                                currentTier: mem.verificationTier,
                                vouchCount,
                              });
                              setVerifyNote('');
                            }}
                            className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-bold text-gs-text hover:bg-gs-field"
                          >
                            Verify with note
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Shared modals accessible from subscreens */}
        {showRulesModal && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="subscreen-rules-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowRulesModal(false);
            }}
          >
            <div className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
              <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
                <h2 id="subscreen-rules-title" className="text-[17px] font-bold text-gs-text">
                  {communityName} rules
                </h2>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setShowRulesModal(false)}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <div className="overflow-y-auto p-5">
                <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-gs-text">
                  {workspace?.community.rulesText || publicProfile?.rulesText || 'No rules published yet.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {verifyTarget && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="verify-note-modal-title"
          >
            <div className="w-full max-w-md overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
              <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
                <div>
                  <h2 id="verify-note-modal-title" className="text-[17px] font-bold text-gs-text">
                    Verify with note
                  </h2>
                  <p className="text-[12px] text-gs-muted mt-0.5">{verifyTarget.title}</p>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setVerifyTarget(null)}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <form onSubmit={handleVerifyWithNoteSubmit} className="space-y-4 p-5">
                <div>
                  <label className="mb-1 block text-[12px] font-semibold text-gs-muted">
                    Verification note (how you confirmed this)
                  </label>
                  <textarea
                    rows={3}
                    required
                    minLength={4}
                    maxLength={600}
                    value={verifyNote}
                    onChange={(e) => setVerifyNote(e.target.value)}
                    placeholder="e.g. Confirmed with village elders at the quarterly meeting."
                    className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[14px] text-gs-text"
                  />
                </div>
                <div className="flex flex-col-reverse sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={() => setVerifyTarget(null)}
                    className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={verifyBusy || verifyNote.trim().length < 4}
                    className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white disabled:opacity-50"
                  >
                    {verifyBusy ? 'Saving…' : 'Mark as Verified'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-3 sm:px-6 sm:py-5">
      {feedbackMsg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl bg-gs-success-bg px-4 py-3 text-[13px] font-semibold text-gs-success-fg"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {actionErrorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl bg-gs-error-bg px-4 py-3 text-[13px] font-semibold text-gs-error-fg"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionErrorMsg}</span>
        </div>
      )}

      {/* Community Header Card */}
      <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
        <div className="flex items-center gap-3.5">
          {communityPhotoUrl ? (
            <img
              src={communityPhotoUrl}
              alt={communityName}
              className="h-16 w-16 shrink-0 rounded-2xl border border-gs-border object-cover"
            />
          ) : (
            <div
              aria-hidden="true"
              className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gs-green text-[21px] font-bold text-white"
            >
              {getInitials(communityName)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="m-0 break-words text-[20px] font-bold leading-snug text-gs-text">
                {communityName}
              </h1>
              {hasVettedSteward && (
                <span className="inline-flex items-center gap-1 rounded-full bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
                  <BadgeCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Verified by GeoSmart</span>
                </span>
              )}
              {!isCommunityActive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-gs-warning-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-warning-fg">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Pending</span>
                </span>
              )}
            </div>
            {placeShortLabel && (
              <div className="mt-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenPlace && placeShortLabel) {
                      onOpenPlace({
                        name: placeShortLabel,
                        district: placeSource.district?.trim() || undefined,
                        region: placeSource.region?.trim() || undefined,
                        country: placeSource.country?.trim() || undefined,
                        communityId,
                      });
                    } else {
                      onNavigateToPlaces?.();
                    }
                  }}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <span>{placeShortLabel}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Membership / Admin Buttons */}
        <div className="mt-3 flex flex-col gap-2">
          {isStewardOrAgent && onOpenManageCommunity && (
            <button
              type="button"
              onClick={() => onOpenManageCommunity(communityId)}
              className="flex h-11 w-full items-center justify-center rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              Manage community
            </button>
          )}
          {!isStewardOrAgent && isFieldAgent && onOpenManageCommunity && (
            <button
              type="button"
              onClick={() => onOpenManageCommunity(communityId)}
              className="flex h-11 w-full items-center justify-center rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              Verify records
            </button>
          )}

          {isConfirmedMember ? (
            <button
              type="button"
              onClick={() => setShowLeaveModal(true)}
              className="inline-flex h-11 self-start items-center gap-1.5 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green transition hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <Check className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
              <span>Joined</span>
            </button>
          ) : isPendingMember ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-11 items-center gap-1.5 rounded-[22px] bg-gs-warning-bg px-4 text-[13px] font-bold text-gs-warning-fg">
                <span>Request waiting for approval</span>
              </span>
              <button
                type="button"
                disabled={leaveBusy}
                onClick={() => void handleWithdrawOrLeave()}
                className="inline-flex h-11 items-center rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[13px] font-bold text-gs-text hover:bg-gs-field disabled:opacity-50"
              >
                {leaveBusy ? 'Withdrawing…' : 'Withdraw request'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setJoinMemberType('resident');
                setJoinError(null);
                setShowJoinModal(true);
              }}
              className="inline-flex h-11 self-start items-center justify-center rounded-[22px] bg-gs-green px-6 text-[15px] font-bold text-white transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              Join
            </button>
          )}
        </div>
      </section>

      {/* Platform admin steward invitation banner (becomes steward only after accepting) */}
      {pendingStewardInvite && pendingStewardInvite.status === 'pending' && (
        <section className="rounded-2xl border border-gs-green/40 bg-gs-surface p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[11px] font-bold text-gs-green">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Steward invitation</span>
            </span>
          </div>
          <p className="text-[15px] font-bold text-gs-text">
            You&apos;ve been invited to steward {communityName}
          </p>
          <p className="text-[13px] leading-relaxed text-gs-muted">
            Invited by {pendingStewardInvite.invitedByName || 'GeoSmart'} as{' '}
            {formatLeaderRole(pendingStewardInvite.role)}. You only become a steward if you accept below.
          </p>
          {pendingStewardInvite.message && (
            <p className="rounded-xl bg-gs-bg px-3 py-2 text-[13px] text-gs-text break-words">
              &ldquo;{pendingStewardInvite.message}&rdquo;
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={stewardInviteBusy}
              onClick={() => void handleStewardInviteDecision(true)}
              className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white disabled:opacity-50"
            >
              {stewardInviteBusy ? 'Saving…' : 'Accept steward role'}
            </button>
            <button
              type="button"
              disabled={stewardInviteBusy}
              onClick={() => void handleStewardInviteDecision(false)}
              className="min-h-11 flex-1 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green disabled:opacity-50"
            >
              Decline
            </button>
          </div>
        </section>
      )}

      {/* Nominee leader invitation banner (when proposed as a leader and awaiting acceptance) */}
      {myNomineeLeaderProposal && (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <span className="inline-block rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[11px] font-bold text-gs-warning-fg">
              Waiting for approval
            </span>
          </div>
          <p className="text-[15px] font-bold text-gs-text">
            You were proposed as{' '}
            {formatLeaderRole(
              (myNomineeLeaderProposal.proposedData?.role as CommunityStewardRole) || 'steward',
              myNomineeLeaderProposal.proposedData?.roleTitle,
            )}
          </p>
          <p className="text-[13px] text-gs-muted">
            Accept to join {communityName}&rsquo;s leadership team and help manage the community.
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={nomineeBusy}
              onClick={() => void handleNomineeDecision(true)}
              className="h-11 flex-1 rounded-[22px] bg-gs-green text-[15px] font-bold text-white disabled:opacity-50"
            >
              {nomineeBusy ? 'Saving…' : 'Accept role'}
            </button>
            <button
              type="button"
              disabled={nomineeBusy}
              onClick={() => void handleNomineeDecision(false)}
              className="h-11 flex-1 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface text-[15px] font-bold text-gs-green disabled:opacity-50"
            >
              Decline
            </button>
          </div>
        </section>
      )}

      {/* 4-Segment Tab Control: Updates, People, Resources, About */}
      <div
        role="tablist"
        aria-label="Community sections"
        className="flex h-11 w-full items-center gap-1 rounded-[22px] bg-gs-field p-1"
      >
        {(
          [
            { id: 'updates', label: 'Updates' },
            { id: 'people', label: 'People' },
            { id: 'resources', label: 'Resources' },
            { id: 'about', label: 'About' },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`h-full min-w-0 flex-1 rounded-[18px] px-1.5 text-[13px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                active
                  ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                  : 'border border-transparent font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              <span className="block truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: UPDATES */}
      {activeTab === 'updates' && (
        <div className="flex flex-col gap-3">
          {!isConfirmedMember ? (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <Lock className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-[15px] font-semibold text-gs-text">
                Updates are for members of {communityName}
              </p>
              <p className="text-[13px] text-gs-muted leading-relaxed">
                {isPendingMember
                  ? 'Once your request is approved, updates from members will appear here.'
                  : 'Join this community to read and share updates with other members.'}
              </p>
              {!isPendingMember && (
                <button
                  type="button"
                  onClick={() => setShowJoinModal(true)}
                  className="inline-flex h-11 items-center justify-center rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white"
                >
                  Join
                </button>
              )}
            </section>
          ) : communityStatus === 'forming' ? (
            <>
              {visibleUpdates
                .filter((n) => n.category === 'announcement')
                .map((ann) => (
                  <article
                    key={ann.id}
                    className="rounded-2xl border border-gs-border bg-gs-surface p-3.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-warning-fg">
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
                    <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-[1.45] text-gs-text">
                      {ann.text}
                    </p>
                    <p className="mt-1.5 text-[12px] text-gs-muted">
                      {ann.authorName} · {formatRelativeTime(ann.createdAt || ann.updatedAt)}
                    </p>
                  </article>
                ))}
              <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-2.5">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                  <Lock className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="text-[15px] font-semibold text-gs-text">
                  Member posts open once the community is active
                </p>
                <p className="text-[13px] text-gs-muted leading-relaxed">
                  This community is currently forming ({workspace?.community.activationProgressPercent ?? 0}% of {workspace?.community.activationThreshold ?? 20} confirmed members). Member updates unlock once it reaches that size.
                </p>
              </section>
            </>
          ) : (
            <>
              {/* Compose bar */}
              <button
                type="button"
                onClick={openNewPostModal}
                className="flex h-[52px] w-full items-center gap-2.5 rounded-[26px] border border-gs-border bg-gs-surface px-2 text-left transition hover:bg-gs-field/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <UserAvatar
                  firstName={userOverview?.person?.firstName}
                  lastName={userOverview?.person?.lastName}
                  displayName={userFullName}
                  avatarUrl={userOverview?.profile?.avatarUrl}
                  avatarStyle={userOverview?.profile?.avatarStyle}
                  size="md"
                  fallbackClassName="bg-gs-green text-white"
                  className="h-9! w-9! text-[12px]"
                  showFrame={false}
                  showFlair={false}
                />
                <span className="min-w-0 flex-1 truncate text-[14px] text-gs-muted">
                  Share an update with {communityName}
                </span>
              </button>

              {/* Community chat link -> Messages */}
              <button
                type="button"
                onClick={() =>
                  onOpenMessages?.({
                    kind: 'community',
                    communityId,
                    name: communityName,
                  })
                }
                className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-2.5 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                  <MessageSquare className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-bold text-gs-text">Community chat</span>
                  <span className="block truncate text-[13px] text-gs-muted">
                    Open the group chat in Messages.
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>

              {/* Updates category filter & your drafts */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative inline-flex items-center">
                  <select
                    aria-label="Filter community updates"
                    value={updatesFilter}
                    onChange={(e) => setUpdatesFilter(e.target.value as UpdatesFilter)}
                    className="h-11 appearance-none rounded-[22px] border border-gs-border bg-gs-surface pl-4 pr-9 text-[14px] font-semibold text-gs-text focus:outline-2 focus:outline-gs-green"
                  >
                    <option value="all">Show: All updates</option>
                    <option value="announcement">Show: Announcements</option>
                    <option value="event">Show: Events</option>
                    <option value="request">Show: Requests</option>
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-3 h-4 w-4 text-gs-muted"
                    aria-hidden="true"
                  />
                </div>
              </div>

              {myDraftNotices.length > 0 && (
                <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setDraftsExpanded((v) => !v)}
                    className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
                  >
                    <span className="text-[14px] font-bold text-gs-text">
                      Your drafts ({myDraftNotices.length})
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 text-gs-muted transition ${draftsExpanded ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                  {draftsExpanded && (
                    <div className="divide-y divide-gs-border border-t border-gs-border pt-1">
                      {myDraftNotices.map((draft) => (
                        <div
                          key={draft.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-semibold text-gs-text">
                              {draft.title || 'Untitled draft'}
                            </p>
                            <p className="truncate text-[12px] text-gs-muted">
                              {formatCategoryLabel(draft.category)} · Saved privately for you
                            </p>
                          </div>
                          <div className="flex gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditPostModal(draft)}
                              className="min-h-11 rounded-[22px] bg-gs-green px-3.5 text-[12px] font-bold text-white"
                            >
                              Edit &amp; publish
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteOwnPost(draft)}
                              className="min-h-11 rounded-[22px] border border-gs-border px-3.5 text-[12px] font-bold text-gs-error-fg"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Notices / Posts feed */}
              {filteredUpdates.length === 0 ? (
                <div className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-2">
                  <p className="text-[14px] text-gs-muted">
                    {updatesFilter === 'all'
                      ? `No updates shared yet. Share the first update with ${communityName}.`
                      : `No ${formatCategoryLabel(updatesFilter).toLowerCase()}s posted yet.`}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {filteredUpdates.map((notice) => {
                    const isMine = notice.authorUid === uid;
                    const menuItems = [
                      ...(isMine
                        ? [
                            {
                              id: 'edit',
                              label: 'Edit',
                              onClick: () => openEditPostModal(notice),
                            },
                            {
                              id: 'delete',
                              label: 'Delete',
                              destructive: true,
                              onClick: () => void handleDeleteOwnPost(notice),
                            },
                          ]
                        : []),
                      {
                        id: 'flag_correction',
                        label: 'Flag a correction',
                        icon: <Scale className="h-4 w-4" />,
                        onClick: () => {
                          setDisputePrefill({
                            targetRecordType: 'notice',
                            targetRecordId: notice.id,
                            subjectLabel: notice.title || 'Community update',
                          });
                          setFocusDisputeId(null);
                          setActiveSubscreen('disputes');
                        },
                      },
                      ...(!isMine && !notice.myReport
                        ? [
                            {
                              id: 'report',
                              label: 'Report',
                              icon: <Flag className="h-4 w-4" />,
                              onClick: () => {
                                setReportTarget(notice);
                                setReportReason('inappropriate');
                                setReportDetails('');
                              },
                            },
                          ]
                        : []),
                    ];

                    return (
                      <article
                        key={notice.id}
                        className="rounded-2xl border border-gs-border bg-gs-surface p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div
                              aria-hidden="true"
                              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[12px] font-bold text-gs-green"
                            >
                              {getInitials(notice.authorName)}
                            </div>
                            <div className="min-w-0">
                              <div className="truncate text-[15px] font-bold text-gs-text">
                                {notice.authorName}
                              </div>
                              <div className="text-[12px] text-gs-muted">
                                {formatRelativeTime(notice.createdAt || notice.updatedAt)}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0">
                            {notice.pinned && (
                              <span className="inline-flex items-center gap-1 rounded-xl bg-gs-green-tint px-2 py-0.5 text-[11px] font-bold text-gs-green">
                                <Pin className="h-3 w-3" aria-hidden="true" />
                                <span>Pinned</span>
                              </span>
                            )}
                            {notice.category === 'announcement' && (
                              <span className="inline-flex items-center rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-warning-fg">
                                Announcement
                              </span>
                            )}
                            {notice.category === 'event' && (
                              <span className="inline-flex items-center rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
                                Event
                              </span>
                            )}
                            {notice.category === 'request' && (
                              <span className="inline-flex items-center rounded-xl bg-gs-field px-2.5 py-0.5 text-[12px] font-bold text-gs-text">
                                Request
                              </span>
                            )}
                            {menuItems.length > 0 && (
                              <OverflowMenu
                                label={`Options for ${notice.title}`}
                                items={menuItems}
                              />
                            )}
                          </div>
                        </div>

                        {notice.title && notice.title !== notice.text && (
                          <h3 className="mt-2.5 text-[15px] font-bold text-gs-text break-words">
                            {notice.title}
                          </h3>
                        )}
                        <p className="mt-1.5 whitespace-pre-wrap break-words text-[14px] leading-[1.45] text-gs-text">
                          {notice.text}
                        </p>

                        {(notice.eventDate.trim() || notice.eventLocation.trim()) && (
                          <div className="mt-2 rounded-xl bg-gs-bg px-3 py-2 text-[12px] text-gs-muted flex flex-wrap gap-x-3 gap-y-1">
                            {notice.eventDate.trim() && <span>When: {notice.eventDate}</span>}
                            {notice.eventLocation.trim() && (
                              <span>Where: {notice.eventLocation}</span>
                            )}
                          </div>
                        )}

                        {notice.myReport && (
                          <p className="mt-2 text-[12px] font-semibold text-gs-warning-fg">
                            Reported to administrators
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: PEOPLE */}
      {activeTab === 'people' && (
        <div className="flex flex-col gap-3">
          {!isConfirmedMember ? (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-2">
              <p className="text-[15px] font-semibold text-gs-text">
                Member list is for community members
              </p>
              <p className="text-[13px] text-gs-muted">
                Only confirmed members can view people who chose to be listed here.
              </p>
            </section>
          ) : communityStatus === 'forming' ? (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-2">
              <p className="text-[15px] font-semibold text-gs-text">
                People list opens once the community is active
              </p>
              <p className="text-[13px] text-gs-muted">
                Member profiles stay hidden until {workspace?.community.activationThreshold ?? 20} confirmed members join.
              </p>
            </section>
          ) : (
            <>
              {/* Pending requests waiting for member vouches (shown only when > 0) */}
              {pendingMembershipsForVouch.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveSubscreen('vouching')}
                  className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-2.5 text-left transition hover:bg-gs-bg"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-warning-bg text-gs-warning-fg">
                    <UserCheck className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-bold text-gs-text">
                      People waiting for member vouches ({pendingMembershipsForVouch.length})
                    </span>
                    <span className="block truncate text-[12px] text-gs-muted">
                      Vouch for someone you personally know from {communityName}
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                </button>
              )}

              {/* Search people */}
              <label className="flex h-12 w-full items-center gap-2 rounded-[24px] bg-gs-field px-3.5 text-gs-muted focus-within:ring-2 focus-within:ring-gs-green">
                <Search className="h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                <input
                  type="search"
                  value={peopleSearch}
                  onChange={(e) => setPeopleSearch(e.target.value)}
                  placeholder="Search people in this community"
                  aria-label="Search people in this community"
                  className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-gs-text outline-none"
                />
                {peopleSearch.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPeopleSearch('')}
                    aria-label="Clear people search"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-gs-muted hover:text-gs-text"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </label>

              {/* Show filter dropdown */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative inline-flex items-center">
                  <select
                    aria-label="Filter community people"
                    value={peopleFilter}
                    onChange={(e) => setPeopleFilter(e.target.value as PeopleFilter)}
                    className="h-11 appearance-none rounded-[22px] border border-gs-border bg-gs-surface pl-4 pr-9 text-[14px] font-semibold text-gs-text focus:outline-2 focus:outline-gs-green"
                  >
                    <option value="all">Show: All members</option>
                    <option value="leaders">Show: Leaders</option>
                    <option value="family">Show: Family</option>
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-3 h-4 w-4 text-gs-muted"
                    aria-hidden="true"
                  />
                </div>

                <button
                  type="button"
                  onClick={openDirVisibilityModal}
                  className="inline-flex min-h-11 items-center rounded-[22px] px-3 text-[13px] font-bold text-gs-green hover:underline"
                >
                  {workspace?.myDirectoryEntry?.listed ? 'Listed in People' : 'List myself'}
                </button>
              </div>

              {filteredPeople.length === 0 ? (
                <div className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-2">
                  <p className="text-[14px] text-gs-muted">
                    {peopleSearch.trim() || peopleFilter !== 'all'
                      ? 'No visible members match this filter.'
                      : 'No members have chosen to be visible in this community yet.'}
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border">
                  {filteredPeople.map((entry) => {
                    const displayName = entry.listingFields.showDisplayName
                      ? entry.displayName || 'Confirmed member'
                      : 'Confirmed member';
                    const stewInfo = stewardByUid.get(entry.ownerUid);
                    const isLeader = Boolean(stewInfo && stewInfo.role !== 'field_agent');
                    const isFamily = familyLinkedUidSet.has(entry.ownerUid);
                    const isSelf = entry.ownerUid === uid;
                    const detailParts: string[] = [];
                    if (entry.listingFields.showRoleOrCraft && entry.roleOrCraft) {
                      detailParts.push(entry.roleOrCraft);
                    }
                    if (entry.listingFields.showLocality && entry.locality) {
                      detailParts.push(entry.locality);
                    }

                    return (
                      <div
                        key={entry.id}
                        className="flex min-h-[68px] items-center gap-3 py-2.5"
                      >
                        <div
                          aria-hidden="true"
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[14px] font-bold text-gs-green"
                        >
                          {getInitials(displayName)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[15px] font-bold text-gs-text">
                            {displayName}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            {isLeader && stewInfo ? (
                              <span className="inline-flex items-center rounded-xl bg-gs-green-tint px-2 py-0.5 text-[11px] font-bold text-gs-green">
                                {formatLeaderRole(stewInfo.role, stewInfo.roleTitle)}
                              </span>
                            ) : (
                              <span className="text-[13px] text-gs-muted">Member</span>
                            )}
                            {detailParts.length > 0 && (
                              <span className="truncate text-[12px] text-gs-muted">
                                · {detailParts.join(' · ')}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {isFamily ? (
                            <span className="inline-flex items-center rounded-xl bg-gs-green-tint px-2.5 py-1 text-[12px] font-bold text-gs-green">
                              Family
                            </span>
                          ) : isSelf ? (
                            <span className="text-[12px] font-semibold text-gs-muted">You</span>
                          ) : entry.verificationTier === 'verified' ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-bold text-gs-success-fg">
                              <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
                              <span>Verified</span>
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <p className="text-[13px] leading-[1.4] text-gs-muted">
                Only members who chose to be visible are listed.
              </p>
            </>
          )}
        </div>
      )}

      {/* TAB 3: RESOURCES */}
      {activeTab === 'resources' && (
        <div className="flex flex-col gap-3">
          {!isConfirmedMember || communityStatus === 'forming' ? (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-2">
              <p className="text-[15px] font-semibold text-gs-text">
                {!isConfirmedMember
                  ? 'Resources are available to community members'
                  : 'Resources unlock once the community is active'}
              </p>
              <p className="text-[13px] text-gs-muted">
                {!isConfirmedMember
                  ? 'Join this community to view shared documents, contacts, and opportunities.'
                  : `Resources unlock once ${workspace?.community.activationThreshold ?? 20} confirmed members join.`}
              </p>
            </section>
          ) : (
            <>
              {/* Filter chips (wrap cleanly on small phones) */}
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter resources">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'documents', label: 'Documents' },
                    { id: 'contacts', label: 'Contacts' },
                    { id: 'opportunities', label: 'Opportunities' },
                  ] as const
                ).map((chip) => {
                  const active = resourceFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setResourceFilter(chip.id)}
                      className={`inline-flex h-11 items-center rounded-[22px] px-3.5 text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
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

              {/* Published community resources (Documents, Contacts, Opportunities) */}
              {filteredPublishedResources.length > 0 && (
                <div className="flex flex-col gap-3">
                  {filteredPublishedResources.map((res) => {
                    const askLabel =
                      res.resourceKind === 'opportunity' ? formatAskTypeLabel(res.askType) : '';
                    return (
                      <article
                        key={res.id}
                        className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                            {res.resourceKind === 'opportunity' ? (
                              <Compass className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
                            ) : res.resourceKind === 'contact' ? (
                              <UserCheck className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
                            ) : (
                              <FileText className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1 text-[12px] font-bold uppercase tracking-wide text-gs-muted">
                            {res.resourceKind}
                          </span>
                          <span className="text-[12px] text-gs-muted">
                            {formatTrustLabel(res.trustLabel)}
                          </span>
                        </div>

                        {askLabel && (
                          <div className="mt-2">
                            <span className="inline-block rounded-xl bg-gs-green-tint px-2.5 py-0.5 text-[12px] font-bold text-gs-green">
                              {askLabel}
                            </span>
                          </div>
                        )}

                        <h3 className="mt-2 text-[15px] font-bold text-gs-text break-words">
                          {res.title}
                        </h3>
                        <p className="mt-0.5 mb-2.5 text-[13px] leading-[1.4] text-gs-muted break-words">
                          {res.description}
                        </p>

                        {res.resourceKind === 'document' && res.documentUrl ? (
                          <a
                            href={res.documentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4.5 text-[15px] font-bold text-gs-green transition hover:bg-gs-green-tint"
                          >
                            <span>Open</span>
                            <ExternalLink className="h-4 w-4" aria-hidden="true" />
                          </a>
                        ) : res.resourceKind === 'contact' ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (res.contactDetails.trim() || res.contactName.trim()) {
                                setResourceContactModal(res);
                              } else {
                                onOpenMessages?.();
                              }
                            }}
                            className="inline-flex h-11 items-center justify-center rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4.5 text-[15px] font-bold text-gs-green transition hover:bg-gs-green-tint"
                          >
                            Message
                          </button>
                        ) : res.resourceKind === 'opportunity' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEnquiryPersona('member');
                              setEnquiryResource(res);
                            }}
                            className="inline-flex h-11 items-center justify-center rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4.5 text-[15px] font-bold text-gs-green transition hover:bg-gs-green-tint"
                          >
                            I&rsquo;m interested
                          </button>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}

              {(resourceFilter === 'all' || resourceFilter === 'contacts') &&
                resourceContacts.length > 0 && (
                  <div className="flex flex-col gap-3">
                    {resourceContacts.map((contact) => {
                      const trustText =
                        contact.verificationTier === 'verified'
                          ? 'Verified community contact'
                          : contact.verificationTier === 'community-confirmed'
                            ? 'Community verified'
                            : 'Listed contact';
                      const desc =
                        contact.bio.trim() ||
                        contact.roleOrCraft.trim() ||
                        contact.skills.trim() ||
                        (placeShortLabel ? `Community contact in ${placeShortLabel}.` : 'Community contact.');

                      return (
                        <article
                          key={contact.id}
                          className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                              <Building2 className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1 text-[12px] font-bold uppercase tracking-wide text-gs-muted">
                              CONTACT
                            </span>
                            <span className="text-[12px] text-gs-muted">{trustText}</span>
                          </div>

                          <h3 className="mt-2 text-[15px] font-bold text-gs-text break-words">
                            {contact.displayName}
                          </h3>
                          <p className="mt-0.5 mb-2.5 text-[13px] leading-[1.4] text-gs-muted break-words">
                            {desc}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              if (contact.contactNote.trim()) {
                                setContactModalEntry(contact);
                              } else {
                                onOpenMessages?.();
                              }
                            }}
                            className="inline-flex h-11 items-center justify-center rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4.5 text-[15px] font-bold text-gs-green transition hover:bg-gs-green-tint"
                          >
                            Message
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}

              {filteredPublishedResources.length === 0 &&
                !((resourceFilter === 'all' || resourceFilter === 'contacts') &&
                  resourceContacts.length > 0) && (
                <section className="rounded-2xl border border-gs-border bg-gs-surface p-5 text-center space-y-1.5">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                    {resourceFilter === 'opportunities' ? (
                      <Compass className="h-5 w-5" aria-hidden="true" />
                    ) : resourceFilter === 'contacts' ? (
                      <UserCheck className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    )}
                  </div>
                  <p className="text-[15px] font-semibold text-gs-text">
                    {resourceFilter === 'documents'
                      ? 'No documents shared yet'
                      : resourceFilter === 'opportunities'
                        ? 'No opportunities listed yet'
                        : resourceFilter === 'contacts'
                          ? 'No verified community contacts listed yet'
                          : 'No resources shared yet'}
                  </p>
                  <p className="text-[13px] text-gs-muted">
                    {isStewardOrAgent
                      ? 'Community administrators can add contacts and resources from Manage community.'
                      : 'Shared documents, verified contacts, and opportunities from this community will appear here.'}
                  </p>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 4: ABOUT */}
      {activeTab === 'about' && (
        <div className="flex flex-col gap-3">
          {/* About description card */}
          <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
            <h2 className="text-[15px] font-bold text-gs-text">About</h2>
            {isConfirmedMember ? (
              <p className="mt-1.5 whitespace-pre-wrap text-[14px] leading-[1.45] text-gs-text">
                {workspace?.community.description?.trim() ||
                  'No community description added yet.'}
              </p>
            ) : publicProfile?.enabled &&
              publicProfile.visibility.showDescription &&
              publicProfile.description.trim() ? (
              <p className="mt-1.5 whitespace-pre-wrap text-[14px] leading-[1.45] text-gs-text">
                {publicProfile.description}
              </p>
            ) : (
              <p className="mt-1.5 flex items-center gap-1.5 text-[14px] text-gs-muted">
                <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Community details are shared with members after joining.</span>
              </p>
            )}

            {(isConfirmedMember && workspace?.community.rulesText?.trim()) ||
            (publicProfile?.enabled &&
              publicProfile.visibility.showRules &&
              publicProfile.rulesText.trim()) ? (
              <button
                type="button"
                onClick={() => setShowRulesModal(true)}
                className="mt-2.5 inline-flex min-h-11 items-center gap-1.5 text-[14px] font-bold text-gs-green hover:underline"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                <span>Read community rules</span>
              </button>
            ) : null}
          </section>

          {/* Leadership and decisions card */}
          <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
            <h2 className="mb-1 text-[15px] font-bold text-gs-text">Leadership and decisions</h2>
            {visibleLeaders.length === 0 ? (
              <p className="py-2 text-[14px] text-gs-muted">
                No community leaders have chosen to show their name yet.
              </p>
            ) : (
              <div className="divide-y divide-gs-border">
                {visibleLeaders.map((leader) => (
                  <div key={leader.uid} className="flex min-h-[56px] items-center gap-3 py-1.5">
                    <div
                      aria-hidden="true"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[12px] font-bold text-gs-green"
                    >
                      {getInitials(leader.displayName)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[15px] font-semibold text-gs-text">
                          {leader.displayName}
                        </span>
                        {leader.isVetted && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-gs-green-tint px-2 py-0.5 text-[11px] font-bold text-gs-green">
                            <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Vetted steward</span>
                          </span>
                        )}
                      </div>
                      <div className="text-[12px] text-gs-muted">{leader.role}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-1 border-t border-gs-border pt-3 space-y-3">
              {!workspace || (workspace.polls || []).length === 0 ? (
                <p className="text-[13px] text-gs-muted">No open polls right now.</p>
              ) : (
                workspace.polls.map((poll) => {
                  const myVoteOptionId = workspace.myPollVotes?.[poll.id]?.optionId || '';
                  const isOpen = poll.status === 'open';
                  const showResults = !isOpen || Boolean(myVoteOptionId);

                  return (
                    <div
                      key={poll.id}
                      className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] font-bold text-gs-text break-words">
                            {poll.question}
                          </div>
                          {poll.closesNote && (
                            <div className="mt-0.5 text-[12px] text-gs-muted">
                              {poll.closesNote}
                            </div>
                          )}
                        </div>
                        <span
                          className={`shrink-0 rounded-xl px-2.5 py-0.5 text-[11px] font-bold ${
                            isOpen
                              ? 'bg-gs-success-bg text-gs-success-fg'
                              : 'bg-gs-field text-gs-muted'
                          }`}
                        >
                          {isOpen ? 'Open' : 'Closed'}
                        </span>
                      </div>

                      {showResults ? (
                        <div className="space-y-2">
                          {poll.options.map((opt) => {
                            const pct =
                              poll.totalVotes > 0
                                ? Math.round((opt.votes / poll.totalVotes) * 100)
                                : 0;
                            const isMine = myVoteOptionId === opt.id;
                            return (
                              <div key={opt.id} className="space-y-1">
                                <div className="flex items-center justify-between gap-2 text-[13px]">
                                  <span className="min-w-0 break-words font-medium text-gs-text">
                                    {opt.label}
                                    {isMine ? ' (Your vote)' : ''}
                                  </span>
                                  <span className="shrink-0 font-bold text-gs-text tabular-nums">
                                    {pct}%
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
                          <p className="text-[12px] text-gs-muted">
                            {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {poll.options.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={pollBusyId === poll.id}
                              onClick={() => void handleVotePoll(poll, opt.id)}
                              className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3.5 py-2 text-left text-[14px] font-semibold text-gs-text transition hover:border-gs-green hover:bg-gs-green-tint disabled:opacity-50"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {isConfirmedMember && (
              <div className="mt-3 divide-y divide-gs-border border-t border-gs-border">
                <button
                  type="button"
                  onClick={() => {
                    setDisputePrefill(null);
                    setFocusDisputeId(null);
                    setActiveSubscreen('disputes');
                  }}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left transition hover:bg-gs-bg/60"
                >
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-gs-text">
                      Corrections &amp; disputes
                    </div>
                    <div className="text-[12px] text-gs-muted">
                      Flag records or keep differing accounts side by side
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {openDisputesCount > 0 && (
                      <span className="rounded-xl bg-gs-warning-bg px-2.5 py-0.5 text-[12px] font-bold text-gs-warning-fg">
                        {openDisputesCount}
                      </span>
                    )}
                    <ChevronRight className="h-5 w-5 text-gs-muted" aria-hidden="true" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSubscreen('records')}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 py-2 text-left transition hover:bg-gs-bg/60"
                >
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-gs-text">
                      Community records &amp; notes
                    </div>
                    <div className="text-[12px] text-gs-muted">
                      Submit heritage notes or vouch for community records
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {(workspace?.verifications.length || 0) > 0 && (
                      <span className="text-[12px] font-semibold text-gs-muted">
                        {workspace?.verifications.length}
                      </span>
                    )}
                    <ChevronRight className="h-5 w-5 text-gs-muted" aria-hidden="true" />
                  </div>
                </button>
              </div>
            )}
          </section>

          {/* Heritage map card (visible to confirmed members or when shared publicly) */}
          {canSeeHeritageMap && (
            <button
              type="button"
              onClick={() => setActiveSubscreen('heritage_map')}
              className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-2.5 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <Globe2 className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-bold text-gs-text">Heritage map</span>
                <span className="block truncate text-[12px] text-gs-muted">
                  {heritageLinksForDisplay.length > 0
                    ? `${heritageLinksForDisplay.length} community origin ${heritageLinksForDisplay.length === 1 ? 'link' : 'links'} · View map`
                    : 'View or add community and ward origin links'}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            </button>
          )}

          {/* Place link card */}
          {placeFullLabel && (
            <button
              type="button"
              onClick={() => {
                if (onOpenPlace && placeShortLabel) {
                  onOpenPlace({
                    name: placeShortLabel,
                    district: placeSource.district?.trim() || undefined,
                    region: placeSource.region?.trim() || undefined,
                    country: placeSource.country?.trim() || undefined,
                    communityId,
                  });
                } else {
                  onNavigateToPlaces?.();
                }
              }}
              className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-2.5 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <MapPin className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] text-gs-muted">Place</span>
                <span className="block truncate text-[15px] font-bold text-gs-text">
                  {placeFullLabel}
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            </button>
          )}

          {stewardRequestsEnabled && !isGovSteward && onOpenStewardRequest && (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2.5">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <h2 className="text-[15px] font-bold text-gs-text">
                    Are you a steward of this community?
                  </h2>
                  <p className="text-[13px] leading-relaxed text-gs-muted">
                    Your request goes to {communityName}&apos;s current stewards and GeoSmart administrators for verification.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onOpenStewardRequest({
                    requestKind: 'join_steward',
                    communityId,
                    communityName,
                    placeName: placeShortLabel,
                    country: placeSource.country,
                    region: placeSource.region,
                    district: placeSource.district,
                    village: placeSource.village,
                  })
                }
                className="min-h-11 w-full rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
              >
                Request steward role
              </button>
            </section>
          )}
        </div>
      )}

      {/* MODAL: Join Community */}
      {showJoinModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-community-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !joinSubmitting) setShowJoinModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <div className="min-w-0">
                <h2 id="join-community-title" className="truncate text-[17px] font-bold text-gs-text">
                  Join {communityName}
                </h2>
                {placeFullLabel && (
                  <p className="mt-0.5 truncate text-[12px] text-gs-muted">{placeFullLabel}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowJoinModal(false)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleJoinSubmit} className="space-y-4 overflow-y-auto p-5">
              {joinError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-gs-error-bg px-3 py-2.5 text-[13px] text-gs-error-fg"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{joinError}</span>
                </div>
              )}

              {inviteRequiredBlocked && (
                <div className="flex items-start gap-2 rounded-xl bg-gs-warning-bg p-3 text-[13px] text-gs-warning-fg">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    This community is by invitation only. Ask an administrator for an invite link to join.
                  </span>
                </div>
              )}

              {!inviteRequiredBlocked && !joinEligibility.matches && (
                <div className="space-y-2 rounded-xl bg-gs-warning-bg p-3 text-[13px] text-gs-warning-fg">
                  <p className="font-semibold">{joinEligibility.reason}</p>
                  {onNavigateToPlaces && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowJoinModal(false);
                        onNavigateToPlaces();
                      }}
                      className="min-h-10 rounded-[20px] bg-gs-surface px-4 text-[13px] font-bold text-gs-green"
                    >
                      Check your place of origin
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-2">
                <p className="text-[13px] font-bold text-gs-text">How are you connected?</p>
                <button
                  type="button"
                  onClick={() => setJoinMemberType('resident')}
                  className={`w-full min-h-11 rounded-xl border p-3.5 text-left transition ${
                    joinMemberType === 'resident'
                      ? 'border-gs-green bg-gs-green-tint'
                      : 'border-gs-border bg-gs-surface hover:bg-gs-bg'
                  }`}
                >
                  <span className="block text-[14px] font-bold text-gs-text">Resident member</span>
                  <span className="mt-0.5 block text-[12px] text-gs-muted">
                    I live in this community or home area.
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setJoinMemberType('extended')}
                  className={`w-full min-h-11 rounded-xl border p-3.5 text-left transition ${
                    joinMemberType === 'extended'
                      ? 'border-gs-green bg-gs-green-tint'
                      : 'border-gs-border bg-gs-surface hover:bg-gs-bg'
                  }`}
                >
                  <span className="block text-[14px] font-bold text-gs-text">Extended member</span>
                  <span className="mt-0.5 block text-[12px] text-gs-muted">
                    My home place is here by origin or family ties, and I live elsewhere.
                  </span>
                </button>
              </div>

              {primaryHomePlace && joinEligibility.matches && (
                <div className="flex items-start gap-2 rounded-xl bg-gs-success-bg p-3 text-[12px] text-gs-success-fg">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Home place: {formatHomePlaceSummary(primaryHomePlace)}</span>
                </div>
              )}

              <p className="text-[12px] leading-relaxed text-gs-muted">
                Your request waits for community administrator approval. Joining is voluntary and you can leave at any time.
              </p>

              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={joinSubmitting}
                  onClick={() => setShowJoinModal(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text hover:bg-gs-field sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={joinSubmitting || inviteRequiredBlocked || !joinEligibility.matches}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {joinSubmitting ? 'Sending request…' : 'Send join request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Leave Community Confirmation */}
      {showLeaveModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-community-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !leaveBusy) setShowLeaveModal(false);
          }}
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gs-error-bg text-gs-error-fg">
              <LogOut className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-2 text-center">
              <h2 id="leave-community-title" className="text-[17px] font-bold text-gs-text">
                Leave {communityName}?
              </h2>
              <p className="text-[13px] leading-relaxed text-gs-muted">
                You will be removed from the member list and hidden from People. Your personal profile, family tree, and places stay untouched.
              </p>
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                disabled={leaveBusy}
                onClick={() => setShowLeaveModal(false)}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-bold text-gs-text hover:bg-gs-field"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={leaveBusy}
                onClick={() => void handleWithdrawOrLeave()}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg px-4 text-[14px] font-bold text-white disabled:opacity-50"
              >
                {leaveBusy ? 'Leaving…' : 'Leave community'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Compose / Edit Update */}
      {showComposeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="compose-update-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !postBusy) setShowComposeModal(false);
          }}
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="compose-update-title" className="text-[17px] font-bold text-gs-text">
                {editingNotice ? 'Edit update' : `Share an update with ${communityName}`}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowComposeModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSavePost} className="space-y-3.5 overflow-y-auto p-5">
              {postError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-gs-error-bg px-3 py-2.5 text-[13px] text-gs-error-fg"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{postError}</span>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-[13px] font-bold text-gs-text">Type</label>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'announcement', label: 'Announcement' },
                      { id: 'event', label: 'Event' },
                      { id: 'request', label: 'Request' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setPostCategory(cat.id)}
                      className={`h-11 rounded-[22px] px-4 text-[13px] font-semibold transition ${
                        postCategory === cat.id
                          ? 'bg-gs-green text-white'
                          : 'border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field/50'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
              </div>

              {postCategory === 'event' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">
                      When (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={postEventDate}
                      onChange={(e) => setPostEventDate(e.target.value)}
                      placeholder="e.g. Saturday 10:00 AM"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[13px] font-bold text-gs-text">
                      Where (optional)
                    </label>
                    <input
                      type="text"
                      maxLength={140}
                      value={postEventLocation}
                      onChange={(e) => setPostEventLocation(e.target.value)}
                      placeholder="e.g. Village square"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Title</label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder="Short headline"
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Message</label>
                <textarea
                  rows={4}
                  required
                  maxLength={4000}
                  value={postText}
                  onChange={(e) => setPostText(e.target.value)}
                  placeholder={`Write an update for ${communityName}`}
                  className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[14px] text-gs-text outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                <button
                  type="button"
                  disabled={postBusy}
                  onClick={() => setShowComposeModal(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-4 text-[14px] font-bold text-gs-text hover:bg-gs-field sm:w-auto"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={postBusy}
                  onClick={() => void submitPost('draft')}
                  className="min-h-11 rounded-[22px] border border-gs-green px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint disabled:opacity-50 sm:w-auto"
                >
                  Save draft
                </button>
                <button
                  type="submit"
                  disabled={postBusy}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {postBusy
                    ? 'Sharing…'
                    : editingNotice?.status === 'draft'
                      ? 'Publish update'
                      : editingNotice
                        ? 'Save changes'
                        : 'Share update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Report Notice */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-notice-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !reportBusy) setReportTarget(null);
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="report-notice-title" className="text-[17px] font-bold text-gs-text">
                Report update
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setReportTarget(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleReportSubmit} className="space-y-3.5 p-5">
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">Reason</label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value as CommunityNoticeReportReason)}
                  className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                >
                  {REPORT_REASONS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[13px] font-bold text-gs-text">
                  Details (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={600}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Share why this needs review"
                  className="w-full rounded-xl border border-gs-border bg-gs-field p-3 text-[14px] text-gs-text"
                />
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={reportBusy}
                  onClick={() => setReportTarget(null)}
                  className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reportBusy}
                  className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {reportBusy ? 'Sending…' : 'Send report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Community Rules */}
      {showRulesModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="community-rules-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowRulesModal(false);
          }}
        >
          <div className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h2 id="community-rules-title" className="text-[17px] font-bold text-gs-text">
                {communityName} rules
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowRulesModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-y-auto p-5">
              <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-gs-text">
                {workspace?.community.rulesText || publicProfile?.rulesText || 'No rules published yet.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Contact details / Message */}
      {contactModalEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-detail-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setContactModalEntry(null);
          }}
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <h2 id="contact-detail-title" className="text-[17px] font-bold text-gs-text">
                {contactModalEntry.displayName}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setContactModalEntry(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {contactModalEntry.roleOrCraft && (
              <p className="text-[13px] font-semibold text-gs-muted">
                {contactModalEntry.roleOrCraft}
              </p>
            )}
            <div className="rounded-xl bg-gs-bg p-3 text-[14px] text-gs-text">
              {contactModalEntry.contactNote}
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setContactModalEntry(null);
                  onOpenMessages?.();
                }}
                className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white"
              >
                Open Messages
              </button>
              <button
                type="button"
                onClick={() => setContactModalEntry(null)}
                className="min-h-11 w-full rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Personal People Listing Visibility (Full 9-field opt-in per Rule 12) */}
      {showDirVisibilityModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dir-vis-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !dirSaving) setShowDirVisibilityModal(false);
          }}
        >
          <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between gap-2 border-b border-gs-border px-5 py-4 shrink-0">
              <h2 id="dir-vis-title" className="text-[17px] font-bold text-gs-text">
                Your visibility in People
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowDirVisibilityModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5">
              <p className="text-[13px] leading-relaxed text-gs-muted">
                Nothing is listed by default. Choose field by field what confirmed members of {communityName} can see.
              </p>
              {dirError && (
                <div
                  role="alert"
                  className="rounded-xl bg-gs-error-bg px-3 py-2 text-[13px] text-gs-error-fg"
                >
                  {dirError}
                </div>
              )}

              {/* Primary 3 opt-in fields */}
              <div className="space-y-3">
                <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2">
                  <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dirShowDisplayName}
                      onChange={(e) => setDirShowDisplayName(e.target.checked)}
                      className="h-4 w-4 accent-gs-green"
                    />
                    <span className="text-[13px] font-bold text-gs-text">Show my name</span>
                  </label>
                  {dirShowDisplayName && (
                    <input
                      type="text"
                      maxLength={120}
                      value={dirDisplayName}
                      onChange={(e) => setDirDisplayName(e.target.value)}
                      placeholder="Display name"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                    />
                  )}
                </div>

                <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2">
                  <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dirShowRoleOrCraft}
                      onChange={(e) => setDirShowRoleOrCraft(e.target.checked)}
                      className="h-4 w-4 accent-gs-green"
                    />
                    <span className="text-[13px] font-bold text-gs-text">Show role or craft</span>
                  </label>
                  {dirShowRoleOrCraft && (
                    <input
                      type="text"
                      maxLength={120}
                      value={dirRoleOrCraft}
                      onChange={(e) => setDirRoleOrCraft(e.target.value)}
                      placeholder="e.g. Teacher, farmer, engineer"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                    />
                  )}
                </div>

                <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2">
                  <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dirShowLocality}
                      onChange={(e) => setDirShowLocality(e.target.checked)}
                      className="h-4 w-4 accent-gs-green"
                    />
                    <span className="text-[13px] font-bold text-gs-text">Show area or town</span>
                  </label>
                  {dirShowLocality && (
                    <input
                      type="text"
                      maxLength={120}
                      value={dirLocality}
                      onChange={(e) => setDirLocality(e.target.value)}
                      placeholder="e.g. Orba"
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                    />
                  )}
                </div>
              </div>

              {/* Expandable More details (optional) — remaining 6 opt-in fields */}
              <div className="rounded-xl border border-gs-border bg-gs-surface">
                <button
                  type="button"
                  onClick={() => setShowMoreDirFields((v) => !v)}
                  className="flex min-h-11 w-full items-center justify-between px-3.5 py-2 text-left text-[13px] font-bold text-gs-green"
                >
                  <span>More details (optional)</span>
                  <ChevronDown
                    className={`h-4 w-4 transition ${showMoreDirFields ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {showMoreDirFields && (
                  <div className="space-y-3 border-t border-gs-border p-3">
                    <label className="flex min-h-10 items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dirShowMemberType}
                        onChange={(e) => setDirShowMemberType(e.target.checked)}
                        className="h-4 w-4 accent-gs-green"
                      />
                      <span className="text-[13px] font-semibold text-gs-text">
                        Show resident / extended status
                      </span>
                    </label>

                    <div className="space-y-1.5">
                      <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dirShowSkills}
                          onChange={(e) => setDirShowSkills(e.target.checked)}
                          className="h-4 w-4 accent-gs-green"
                        />
                        <span className="text-[13px] font-semibold text-gs-text">Show skills</span>
                      </label>
                      {dirShowSkills && (
                        <input
                          type="text"
                          maxLength={200}
                          value={dirSkills}
                          onChange={(e) => setDirSkills(e.target.value)}
                          placeholder="e.g. Carpentry, nursing, accounting"
                          className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dirShowHeritageOrigin}
                          onChange={(e) => setDirShowHeritageOrigin(e.target.checked)}
                          className="h-4 w-4 accent-gs-green"
                        />
                        <span className="text-[13px] font-semibold text-gs-text">
                          Show compound / kindred origin
                        </span>
                      </label>
                      {dirShowHeritageOrigin && (
                        <input
                          type="text"
                          maxLength={140}
                          value={dirHeritageOrigin}
                          onChange={(e) => setDirHeritageOrigin(e.target.value)}
                          placeholder="e.g. Umuagu quarter"
                          className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dirShowBio}
                          onChange={(e) => setDirShowBio(e.target.checked)}
                          className="h-4 w-4 accent-gs-green"
                        />
                        <span className="text-[13px] font-semibold text-gs-text">Show short bio</span>
                      </label>
                      {dirShowBio && (
                        <textarea
                          rows={2}
                          maxLength={300}
                          value={dirBio}
                          onChange={(e) => setDirBio(e.target.value)}
                          placeholder="A short introduction for neighbours"
                          className="w-full rounded-xl border border-gs-border bg-gs-field p-2.5 text-[14px] text-gs-text"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dirShowLanguages}
                          onChange={(e) => setDirShowLanguages(e.target.checked)}
                          className="h-4 w-4 accent-gs-green"
                        />
                        <span className="text-[13px] font-semibold text-gs-text">
                          Show languages
                        </span>
                      </label>
                      {dirShowLanguages && (
                        <input
                          type="text"
                          maxLength={140}
                          value={dirLanguagesText}
                          onChange={(e) => setDirLanguagesText(e.target.value)}
                          placeholder="e.g. Igbo, English (comma-separated)"
                          className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="flex min-h-8 items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dirShowContactNote}
                          onChange={(e) => setDirShowContactNote(e.target.checked)}
                          className="h-4 w-4 accent-gs-green"
                        />
                        <span className="text-[13px] font-semibold text-gs-text">
                          Show contact note
                        </span>
                      </label>
                      {dirShowContactNote && (
                        <input
                          type="text"
                          maxLength={160}
                          value={dirContactNote}
                          onChange={(e) => setDirContactNote(e.target.value)}
                          placeholder="How community members can reach you"
                          className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  disabled={dirSaving}
                  onClick={() => void handleSaveDirectoryListing('show')}
                  className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white disabled:opacity-50"
                >
                  {dirSaving ? 'Saving…' : 'Save & show me in People'}
                </button>
                {workspace?.myDirectoryEntry && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    {workspace.myDirectoryEntry.listed && (
                      <button
                        type="button"
                        disabled={dirSaving}
                        onClick={() => void handleSaveDirectoryListing('hide')}
                        className="min-h-11 flex-1 rounded-[22px] border border-gs-border px-4 text-[13px] font-bold text-gs-text hover:bg-gs-field"
                      >
                        Hide me
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={dirSaving}
                      onClick={() => void handleSaveDirectoryListing('withdraw')}
                      className="min-h-11 flex-1 rounded-[22px] border border-gs-error-fg/25 px-4 text-[13px] font-bold text-gs-error-fg hover:bg-gs-error-bg"
                    >
                      Remove listing completely
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      {/* MODAL: Published Resource Contact Details */}
      {resourceContactModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="resource-contact-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setResourceContactModal(null);
          }}
        >
          <div className="w-full max-w-sm space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <h2 id="resource-contact-title" className="text-[17px] font-bold text-gs-text">
                {resourceContactModal.contactName || resourceContactModal.title}
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setResourceContactModal(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-[13px] text-gs-muted">{resourceContactModal.description}</p>
            {resourceContactModal.contactDetails && (
              <div className="rounded-xl bg-gs-bg p-3 text-[14px] text-gs-text">
                {resourceContactModal.contactDetails}
              </div>
            )}
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  setResourceContactModal(null);
                  onOpenMessages?.();
                }}
                className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white"
              >
                Open Messages
              </button>
              <button
                type="button"
                onClick={() => setResourceContactModal(null)}
                className="min-h-11 w-full rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Opportunity Enquiry ("I'm interested") */}
      {enquiryResource && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="opportunity-enquiry-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEnquiryResource(null);
          }}
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <h2 id="opportunity-enquiry-title" className="text-[17px] font-bold text-gs-text">
                Enquire about this opportunity
              </h2>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setEnquiryResource(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="text-[14px] font-semibold text-gs-text">{enquiryResource.title}</p>
            <div className="space-y-2">
              <p className="text-[13px] font-bold text-gs-text">Who are you enquiring as?</p>
              {(
                [
                  { id: 'member', label: 'Community member' },
                  { id: 'diaspora', label: 'Diaspora member' },
                  { id: 'partner', label: 'Investor or partner' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setEnquiryPersona(p.id)}
                  className={`flex min-h-11 w-full items-center justify-between rounded-xl px-3.5 text-left text-[14px] font-semibold ${
                    enquiryPersona === p.id
                      ? 'border-2 border-gs-green bg-gs-green-tint text-gs-text'
                      : 'border border-gs-border bg-gs-surface text-gs-text'
                  }`}
                >
                  <span>{p.label}</span>
                  {enquiryPersona === p.id && <Check className="h-4 w-4 text-gs-green" aria-hidden="true" />}
                </button>
              ))}
            </div>
            <p className="text-[12px] leading-relaxed text-gs-muted">
              Enquiries go to verified community contacts in {communityName}. GeoSmart provides introductions only and does not take payments inside the app.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setEnquiryResource(null)}
                className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setEnquiryResource(null);
                  onOpenMessages?.();
                }}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white"
              >
                Message community contact
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
