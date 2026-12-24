import React, { Suspense, lazy, useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  Users,
  Plus,
  Trash2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  GitFork,
  GitCommitVertical,
  List,
  Mail,
  Search,
  ChevronRight,
  X,
  GitBranchPlus,
  Shield,
  Lock,
} from 'lucide-react';
import type {
  ChildProfileRecord,
  FamilyMemberWithPerson,
  FamilyTreeGraph,
  FamilyTreeNode,
  OwnedBranchContribution,
  PlaceTarget,
  RelationshipConfidence,
  RelationshipType,
  SharedBranchMemberRecord,
  SharedBranchSummary,
} from '../types.ts';
import { KinshipDiscoveryBanner } from './KinshipDiscoveryBanner.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { CommonTraitsView } from './FamilyTreeTraitsPanel.tsx';
import { useInvitationNotifications } from './InvitationNotificationsContext.tsx';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  clearFormDraft,
  enqueueOfflineMutation,
  isLikelyNetworkFailure,
  loadFormDraft,
  OFFLINE_SYNC_COMPLETE_EVENT,
  saveFormDraft,
} from '../lib/offline-sync.ts';

import type { FamilySubView } from '../lib/workspace-routes.ts';
import {
  filterFamilyTreeGraph,
  getFamilyTreeFilterOptions,
} from '../lib/family-tree-list.ts';
import {
  buildConnectedFamilyTree,
  buildPerspectiveSharedBranchTree,
  mergeOwnedContributionsIntoTree,
  type PerspectiveSharedBranchResult,
} from '../lib/shared-branch-tree.ts';

import type { ChartViewportSnapshot } from './FamilyTreeCanvas.tsx';

const FamilyTreeCanvas = lazy(() =>
  import('./FamilyTreeCanvas.tsx').then((m) => ({ default: m.FamilyTreeCanvas })),
);
const FamilyMemberDetailModal = lazy(() =>
  import('./FamilyMemberDetailModal.tsx').then((m) => ({ default: m.FamilyMemberDetailModal })),
);
const FamilyInvitationsModal = lazy(() =>
  import('./FamilyInvitationsModal.tsx').then((m) => ({ default: m.FamilyInvitationsModal })),
);
const FamilyWallView = lazy(() =>
  import('./FamilyWallView.tsx').then((m) => ({ default: m.FamilyWallView })),
);
const ChildProfileModal = lazy(() =>
  import('./ChildProfileModal.tsx').then((m) => ({ default: m.ChildProfileModal })),
);
const ChildHandoverReviewModal = lazy(() =>
  import('./ChildHandoverReviewModal.tsx').then((m) => ({ default: m.ChildHandoverReviewModal })),
);
const KinSuggestionsInbox = lazy(() =>
  import('./KinSuggestionsInbox.tsx').then((m) => ({ default: m.KinSuggestionsInbox })),
);
import {
  familyGenderOptions,
  getDisplayRelationshipLabel,
  getGenerationTitle,
  getPartnerCandidatesForAnchor,
  getRelationshipGenerationDelta,
  getRelationshipOptions,
  resolveKinshipForChain,
  validateFamilyRecordConstraints,
} from '../lib/family-relationships.ts';
import {
  addFamilyMemberFs,
  addMemberToSharedBranchFs,
  adoptOwnedBranchContributionFs,
  dismissOwnedBranchContributionFs,
  getBranchesSharedWithMeFs,
  getOwnedBranchContributionsFs,
  getUserFamilyFs,
  getUserFamilyTreeFs,
  leaveSharedBranchFs,
  listCloseFamilyChildProfilesFs,
  listGuardianChildProfilesFs,
  listIncomingKinSuggestionsFs,
  listMyClaimedChildProfilesFs,
  reconcileOwnedSharedBranchesFs,
  removeMemberFromSharedBranchFs,
  removeRelationshipFs,
  updateMemberInSharedBranchFs,
} from '../lib/firestore-repo.ts';
import {
  formatEighteenthBirthdayFriendly,
  isAtLeast18Ymd,
  isUnder18Ymd,
} from '../lib/age-utils.ts';

interface FamilyViewProps {
  activeSubView?: FamilySubView;
  onSubViewChange?: (view: FamilySubView) => void;
  onNavigateToPlaces?: () => void;
  onOpenPlace?: (target: PlaceTarget) => void;
  onOpenMessages?: (target?: import('../types.ts').OpenChatTarget) => void;
  onOpenMyTraitsInProfile?: () => void;
  closeRelativeProfileSignal?: number;
  onRelativeProfileOpenChange?: (isOpen: boolean) => void;
  externalSearchQuery?: string;
  onClearExternalSearch?: () => void;
  onSearchEverywhere?: (q: string) => void;
  openSuggestionsNonce?: number;
  requestedWallAction?: { type: 'stories' | 'events'; promptId?: string; returnTo?: 'home'; nonce: number } | null;
  onConsumeWallAction?: () => void;
  onReturnHome?: () => void;
  requestedAddMember?: {
    anchorPersonId: number;
    relationshipType: RelationshipType;
    promptHint?: string;
    nonce: number;
  } | null;
  onConsumeAddMember?: () => void;
}

export const FamilyView: React.FC<FamilyViewProps> = ({
  activeSubView,
  onSubViewChange,
  onNavigateToPlaces,
  onOpenPlace,
  onOpenMessages,
  onOpenMyTraitsInProfile,
  closeRelativeProfileSignal = 0,
  onRelativeProfileOpenChange,
  externalSearchQuery,
  onClearExternalSearch,
  onSearchEverywhere,
  openSuggestionsNonce = 0,
  requestedWallAction = null,
  onConsumeWallAction,
  onReturnHome,
  requestedAddMember = null,
  onConsumeAddMember,
}) => {
  const { currentUser, idToken, refreshOverview, userOverview } = useAuth();
  const { t } = useTranslation();
  const { pendingCount, markInvitationActivityRead, refreshInvitationNotifications } = useInvitationNotifications();

  // Sub-view: unified 4-tab switcher ('overview' = Members | 'tree' = Tree | 'wall' = Updates | 'traits' = Traits)
  const [internalSubView, setInternalSubView] = useState<FamilySubView>('overview');
  const subView = activeSubView ?? internalSubView;
  const setSubView = (view: FamilySubView) => {
    if (activeSubView === undefined) setInternalSubView(view);
    onSubViewChange?.(view);
  };

  // Tree view mode ('canvas' = Chart | 'hierarchy' = Lineage | 'list' = List) + branch selector
  const [treeViewMode, setTreeViewMode] = useState<'canvas' | 'hierarchy' | 'list'>('canvas');
  const [selectedBranchKey, setSelectedBranchKey] = useState<string>('own');
  const [isChartFullScreen, setIsChartFullScreen] = useState(false);
  const chartViewportRef = useRef<ChartViewportSnapshot | null>(null);

  useEffect(() => {
    if (subView !== 'tree' || treeViewMode !== 'canvas') {
      setIsChartFullScreen(false);
      chartViewportRef.current = null;
    }
  }, [subView, treeViewMode]);

  // Data states
  const [treeData, setTreeData] = useState<FamilyTreeGraph | null>(null);
  const [members, setMembers] = useState<FamilyMemberWithPerson[]>([]);
  const [sharedBranches, setSharedBranches] = useState<SharedBranchSummary[]>([]);
  const [ownedBranchContributions, setOwnedBranchContributions] = useState<OwnedBranchContribution[]>([]);
  const [busyContributionKey, setBusyContributionKey] = useState<string | null>(null);
  const [pendingSuggestionsCount, setPendingSuggestionsCount] = useState(0);
  const [guardianChildren, setGuardianChildren] = useState<ChildProfileRecord[]>([]);
  const [closeFamilyChildren, setCloseFamilyChildren] = useState<ChildProfileRecord[]>([]);
  const [claimedChildren, setClaimedChildren] = useState<ChildProfileRecord[]>([]);
  const [showChildModal, setShowChildModal] = useState(false);
  const [editingChild, setEditingChild] = useState<ChildProfileRecord | null>(null);
  const [reviewingChild, setReviewingChild] = useState<ChildProfileRecord | null>(null);
  const [showSuggestionsModal, setShowSuggestionsModal] = useState(false);

  useEffect(() => {
    if (openSuggestionsNonce > 0) {
      setShowSuggestionsModal(true);
    }
  }, [openSuggestionsNonce]);

  const lastHandledAddMemberNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!requestedAddMember || requestedAddMember.nonce <= lastHandledAddMemberNonceRef.current) {
      return;
    }
    lastHandledAddMemberNonceRef.current = requestedAddMember.nonce;
    openAddModalFor(requestedAddMember.anchorPersonId, requestedAddMember.relationshipType, {
      promptHint: requestedAddMember.promptHint,
    });
    onConsumeAddMember?.();
  }, [requestedAddMember, onConsumeAddMember]);
  const [loading, setLoading] = useState(true);
  const isCurrentUserMinor = isUnder18Ymd(userOverview?.profile.birthDate);

  // Shared branch add/edit modal state
  const [sharedBranchModal, setSharedBranchModal] = useState<{
    mode: 'add' | 'edit';
    branch: SharedBranchSummary;
    member?: SharedBranchMemberRecord;
  } | null>(null);
  const [sbFirstName, setSbFirstName] = useState('');
  const [sbLastName, setSbLastName] = useState('');
  const [sbGender, setSbGender] = useState('unspecified');
  const [sbIsLiving, setSbIsLiving] = useState(true);
  const [sbAnchorId, setSbAnchorId] = useState<number>(0);
  const [sbRelType, setSbRelType] = useState<RelationshipType>('relative');
  const [sbConfidence, setSbConfidence] = useState<RelationshipConfidence>('confirmed');
  const [sbOriginName, setSbOriginName] = useState('');
  const [sbOriginCountry, setSbOriginCountry] = useState('');
  const [sbNotes, setSbNotes] = useState('');
  const [sbSaving, setSbSaving] = useState(false);
  const [sbError, setSbError] = useState<string | null>(null);

  // Modals & deeper Relative Profile screen
  const [showAddModal, setShowAddModal] = useState(false);
  const [showInvitationsModal, setShowInvitationsModal] = useState(false);
  const [selectedNode, setSelectedNode] = useState<FamilyTreeNode | null>(null);
  const [selectedNodeEditMode, setSelectedNodeEditMode] = useState(false);

  // Notifications
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // In-app Disconnect Confirmation Modal
  const [disconnectTarget, setDisconnectTarget] = useState<{ id: number; name: string } | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  // Add Member Form states
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [otherNames, setOtherNames] = useState('');
  const [gender, setGender] = useState('unspecified');
  const [isLiving, setIsLiving] = useState(true);
  const [birthDate, setBirthDate] = useState('');
  const [deathDate, setDeathDate] = useState('');
  const [originPlaceName, setOriginPlaceName] = useState('');
  const [originPlaceCountry, setOriginPlaceCountry] = useState('');
  const [notes, setNotes] = useState('');
  const [anchorPersonNumericId, setAnchorPersonNumericId] = useState<number>(0);
  const [coAnchorPersonNumericId, setCoAnchorPersonNumericId] = useState<number>(0);
  const [relationshipType, setRelationshipType] = useState<RelationshipType>('parent');
  const [relationshipConfidence, setRelationshipConfidence] = useState<RelationshipConfidence>('confirmed');
  const [activePromptHint, setActivePromptHint] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);

  const FAMILY_DRAFT_KEY = 'add-family-member';

  interface AddFamilyMemberDraft {
    firstName: string;
    lastName: string;
    otherNames: string;
    gender: string;
    isLiving: boolean;
    birthDate: string;
    deathDate: string;
    originPlaceName: string;
    originPlaceCountry: string;
    notes: string;
    anchorPersonNumericId: number;
    coAnchorPersonNumericId: number;
    relationshipType: RelationshipType;
    relationshipConfidence: RelationshipConfidence;
  }

  const normalizedAddAnchorId =
    relationshipType === 'child' && coAnchorPersonNumericId === -1 && anchorPersonNumericId > 0
      ? 0
      : anchorPersonNumericId;
  const normalizedAddCoAnchorId =
    relationshipType === 'child'
      ? coAnchorPersonNumericId === -1 && anchorPersonNumericId > 0
        ? anchorPersonNumericId
        : coAnchorPersonNumericId > 0 && coAnchorPersonNumericId !== normalizedAddAnchorId
        ? coAnchorPersonNumericId
        : 0
      : 0;

  const addValidation = useMemo(
    () =>
      validateFamilyRecordConstraints(
        {
          firstName,
          lastName,
          anchorPersonNumericId: normalizedAddAnchorId,
          coAnchorPersonNumericId: normalizedAddCoAnchorId,
          relationshipType,
          isLiving,
          birthDate: !isLiving ? birthDate : null,
          deathDate: !isLiving ? deathDate : null,
        },
        members,
      ),
    [
      firstName,
      lastName,
      normalizedAddAnchorId,
      normalizedAddCoAnchorId,
      relationshipType,
      isLiving,
      birthDate,
      deathDate,
      members,
    ],
  );

  const getDefaultCoParentForChild = (anchorId: number): number => {
    const selfName = treeData ? `${treeData.self.firstName} ${treeData.self.lastName}`.trim() : undefined;
    const spousesOfAnchor = getPartnerCandidatesForAnchor(anchorId, members, selfName).filter((c) => c.isSpouse);
    return spousesOfAnchor.length === 1 ? spousesOfAnchor[0].personId : 0;
  };

  const resetAddForm = () => {
    setFirstName('');
    setLastName('');
    setOtherNames('');
    setGender('unspecified');
    setIsLiving(true);
    setBirthDate('');
    setDeathDate('');
    setOriginPlaceName('');
    setOriginPlaceCountry('');
    setNotes('');
    setAnchorPersonNumericId(0);
    setCoAnchorPersonNumericId(0);
    setRelationshipType('parent');
    setRelationshipConfidence('confirmed');
    setActivePromptHint(null);
    setModalError(null);
    setDraftRestored(false);
  };

  const openAddModalFor = (
    anchorId = 0,
    defaultRel: RelationshipType = 'parent',
    options?: { promptHint?: string; defaultLiving?: boolean; defaultGender?: string },
  ) => {
    resetAddForm();
    const isGenericOpen = !options?.promptHint && anchorId === 0 && defaultRel === 'parent';
    const saved = loadFormDraft<AddFamilyMemberDraft>(currentUser?.uid, FAMILY_DRAFT_KEY);
    if (saved?.data) {
      const d = saved.data;
      setFirstName(d.firstName || '');
      setLastName(d.lastName || '');
      setOtherNames(d.otherNames || '');
      setGender(options?.defaultGender || d.gender || 'unspecified');
      setIsLiving(options?.defaultLiving !== undefined ? options.defaultLiving : Boolean(d.isLiving ?? true));
      setBirthDate(d.birthDate || '');
      setDeathDate(d.deathDate || '');
      setOriginPlaceName(d.originPlaceName || '');
      setOriginPlaceCountry(d.originPlaceCountry || '');
      setNotes(d.notes || '');
      setRelationshipConfidence(d.relationshipConfidence || 'confirmed');
      if (isGenericOpen) {
        setAnchorPersonNumericId(d.anchorPersonNumericId || 0);
        setRelationshipType(d.relationshipType || 'parent');
        setCoAnchorPersonNumericId(d.coAnchorPersonNumericId || 0);
      } else {
        setAnchorPersonNumericId(anchorId);
        setRelationshipType(defaultRel);
        setCoAnchorPersonNumericId(defaultRel === 'child' ? getDefaultCoParentForChild(anchorId) : 0);
      }
      if (options?.promptHint) setActivePromptHint(options.promptHint);
      setDraftRestored(true);
    } else {
      setAnchorPersonNumericId(anchorId);
      setRelationshipType(defaultRel);
      setCoAnchorPersonNumericId(defaultRel === 'child' ? getDefaultCoParentForChild(anchorId) : 0);
      if (options?.defaultLiving !== undefined) setIsLiving(options.defaultLiving);
      if (options?.defaultGender) setGender(options.defaultGender);
      if (options?.promptHint) setActivePromptHint(options.promptHint);
    }
    setShowAddModal(true);
  };

  useEffect(() => {
    if (!showAddModal || !currentUser?.uid) return;
    const hasTypedContent = Boolean(
      firstName.trim() ||
        lastName.trim() ||
        otherNames.trim() ||
        birthDate.trim() ||
        deathDate.trim() ||
        originPlaceName.trim() ||
        originPlaceCountry.trim() ||
        notes.trim(),
    );
    if (!hasTypedContent) return;
    const timer = window.setTimeout(() => {
      saveFormDraft<AddFamilyMemberDraft>(currentUser.uid, FAMILY_DRAFT_KEY, {
        firstName,
        lastName,
        otherNames,
        gender,
        isLiving,
        birthDate,
        deathDate,
        originPlaceName,
        originPlaceCountry,
        notes,
        anchorPersonNumericId,
        coAnchorPersonNumericId,
        relationshipType,
        relationshipConfidence,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    showAddModal,
    currentUser?.uid,
    firstName,
    lastName,
    otherNames,
    gender,
    isLiving,
    birthDate,
    deathDate,
    originPlaceName,
    originPlaceCountry,
    notes,
    anchorPersonNumericId,
    coAnchorPersonNumericId,
    relationshipType,
    relationshipConfidence,
  ]);

  const openMemberDetail = (personId: number, editMode = false) => {
    const matched =
      personId === 0
        ? treeData?.self
        : treeData?.nodes.find((n) => n.personId === personId);
    if (!matched) return;
    setSelectedNodeEditMode(editMode);
    setSelectedNode(matched);
  };

  const resolveSharedMemberGraphId = (member: SharedBranchMemberRecord): number =>
    member.sourceMemberNumericId > 0 ? member.sourceMemberNumericId : member.numericId;

  const resolveDefaultAnchorForBranch = (branch: SharedBranchSummary): number => {
    if (currentUser?.uid) {
      const selfInBranch = branch.members.find(
        (m) => m.linkedUid && m.linkedUid === currentUser.uid,
      );
      if (selfInBranch) return resolveSharedMemberGraphId(selfInBranch);
    }
    if (branch.viewerMemberNumericId && branch.viewerMemberNumericId > 0) {
      const matched = branch.members.find(
        (m) => resolveSharedMemberGraphId(m) === branch.viewerMemberNumericId,
      );
      if (matched) return resolveSharedMemberGraphId(matched);
    }
    return 0;
  };

  const resolveAnchorIdInSharedBranch = (
    branch: SharedBranchSummary,
    ownAnchorPersonId: number,
  ): number => {
    if (!ownAnchorPersonId || ownAnchorPersonId <= 0) {
      return resolveDefaultAnchorForBranch(branch);
    }
    const anchorMember = members.find((m) => m.personId === ownAnchorPersonId);
    if (anchorMember?.linkedUid) {
      if (anchorMember.linkedUid === branch.ownerUid) return 0;
      const matched = branch.members.find((bm) => bm.linkedUid === anchorMember.linkedUid);
      if (matched) return resolveSharedMemberGraphId(matched);
    }
    if (anchorMember) {
      const fn = (anchorMember.firstName || '').trim().toLowerCase();
      const matchedByName = branch.members.find(
        (bm) => (bm.firstName || '').trim().toLowerCase() === fn,
      );
      if (matchedByName) return resolveSharedMemberGraphId(matchedByName);
    }
    return resolveDefaultAnchorForBranch(branch);
  };

  const openSharedBranchModal = (
    mode: 'add' | 'edit',
    branch: SharedBranchSummary,
    member?: SharedBranchMemberRecord,
    defaultAnchorId?: number,
    defaultRelType?: RelationshipType,
    prefill?: {
      firstName?: string;
      lastName?: string;
      gender?: string;
      isLiving?: boolean;
      confidence?: RelationshipConfidence;
      originPlaceName?: string;
      originPlaceCountry?: string;
      notes?: string;
    },
  ) => {
    setSbError(null);
    if (mode === 'edit' && member) {
      setSbFirstName(member.firstName || '');
      setSbLastName(member.lastName || '');
      setSbGender(member.gender || 'unspecified');
      setSbIsLiving(member.isLiving !== false);
      setSbAnchorId(member.anchorPersonNumericId || 0);
      setSbRelType(member.anchorRelationshipType || member.relationshipType || 'relative');
      setSbConfidence(member.relationshipConfidence || 'confirmed');
      setSbOriginName(member.originPlaceName || '');
      setSbOriginCountry(member.originPlaceCountry || '');
      setSbNotes(member.notes || '');
    } else {
      setSbFirstName(prefill?.firstName || '');
      setSbLastName(prefill?.lastName || '');
      setSbGender(prefill?.gender || 'unspecified');
      setSbIsLiving(prefill?.isLiving !== undefined ? prefill.isLiving : true);
      setSbAnchorId(defaultAnchorId !== undefined ? defaultAnchorId : resolveDefaultAnchorForBranch(branch));
      setSbRelType(defaultRelType || 'child');
      setSbConfidence(prefill?.confidence || 'confirmed');
      setSbOriginName(prefill?.originPlaceName || '');
      setSbOriginCountry(prefill?.originPlaceCountry || '');
      setSbNotes(prefill?.notes || '');
    }
    setSharedBranchModal({ mode, branch, member });
  };

  const handleSaveSharedBranchMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !sharedBranchModal) return;
    setSbSaving(true);
    setSbError(null);
    try {
      if (sharedBranchModal.mode === 'add') {
        await addMemberToSharedBranchFs(currentUser.uid, {
          branchKey: sharedBranchModal.branch.branchKey,
          permissionId: sharedBranchModal.branch.permissionId,
          firstName: sbFirstName.trim(),
          lastName: sbLastName.trim(),
          gender: sbGender,
          isLiving: sbIsLiving,
          relationshipType: sbAnchorId === 0 ? sbRelType : 'relative',
          anchorPersonNumericId: sbAnchorId,
          anchorRelationshipType: sbRelType,
          relationshipConfidence: sbConfidence,
          originPlaceName: !sbIsLiving ? sbOriginName.trim() : '',
          originPlaceCountry: !sbIsLiving ? sbOriginCountry.trim() : '',
          notes: !sbIsLiving ? sbNotes.trim() : '',
        });
        setSuccessMsg(`Added relative to "${sharedBranchModal.branch.branchLabel}".`);
      } else if (sharedBranchModal.member) {
        await updateMemberInSharedBranchFs(currentUser.uid, {
          branchKey: sharedBranchModal.branch.branchKey,
          permissionId: sharedBranchModal.branch.permissionId,
          memberId: sharedBranchModal.member.id,
          firstName: sharedBranchModal.member.linkedUid ? undefined : sbFirstName.trim(),
          lastName: sharedBranchModal.member.linkedUid ? undefined : sbLastName.trim(),
          gender: sharedBranchModal.member.linkedUid ? undefined : sbGender,
          relationshipType: sbAnchorId === 0 ? sbRelType : sharedBranchModal.member.relationshipType || 'relative',
          anchorPersonNumericId: sbAnchorId,
          anchorRelationshipType: sbRelType,
          relationshipConfidence: sbConfidence,
          originPlaceName: !sharedBranchModal.member.isLiving ? sbOriginName.trim() : undefined,
          originPlaceCountry: !sharedBranchModal.member.isLiving ? sbOriginCountry.trim() : undefined,
          notes: !sharedBranchModal.member.isLiving || sharedBranchModal.member.linkedUid ? sbNotes.trim() : undefined,
        });
        setSuccessMsg(`Updated relative in "${sharedBranchModal.branch.branchLabel}".`);
      }
      setSharedBranchModal(null);
      await loadFamilyData();
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      setSbError(formatFirestoreUiError(err, 'Failed to save shared branch change.'));
    } finally {
      setSbSaving(false);
    }
  };

  // Load Tree, Members, Shared Branches, Owner Contributions, Child Profiles & Incoming Kin Suggestions
  const loadFamilyData = async (): Promise<FamilyTreeGraph | null> => {
    if (!currentUser?.uid) return null;
    setLoading(true);
    try {
      const [tData, lData, sbData, ownedContribs, gChildren, cfChildren, clChildren, incomingSuggestions] = await Promise.all([
        getUserFamilyTreeFs(currentUser.uid),
        getUserFamilyFs(currentUser.uid),
        getBranchesSharedWithMeFs(currentUser.uid).catch((err) => {
          console.warn('getBranchesSharedWithMeFs failed:', err);
          return [] as SharedBranchSummary[];
        }),
        getOwnedBranchContributionsFs(currentUser.uid).catch((err) => {
          console.warn('getOwnedBranchContributionsFs failed:', err);
          return [] as OwnedBranchContribution[];
        }),
        listGuardianChildProfilesFs(currentUser.uid).catch(() => [] as ChildProfileRecord[]),
        listCloseFamilyChildProfilesFs(currentUser.uid).catch(() => [] as ChildProfileRecord[]),
        listMyClaimedChildProfilesFs(currentUser.uid).catch(() => [] as ChildProfileRecord[]),
        listIncomingKinSuggestionsFs(currentUser.uid).catch(() => []),
      ]);
      setTreeData(tData);
      setMembers(lData);
      setSharedBranches(sbData);
      setOwnedBranchContributions(ownedContribs);
      setGuardianChildren(gChildren);
      setCloseFamilyChildren(cfChildren);
      setClaimedChildren(clChildren);
      setPendingSuggestionsCount(
        incomingSuggestions.filter((item) => item.status === 'pending').length,
      );
      void reconcileOwnedSharedBranchesFs(currentUser.uid, lData);
      return tData;
    } catch (err) {
      console.error('Failed to load family data:', err);
      setErrorMsg('Failed to load family connections.');
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleAdoptOwnedContribution = async (contrib: OwnedBranchContribution) => {
    if (!currentUser?.uid) return;
    const key = `${contrib.branchKey}::${contrib.member.id}`;
    setBusyContributionKey(key);
    setErrorMsg(null);
    try {
      await adoptOwnedBranchContributionFs(currentUser.uid, {
        branchKey: contrib.branchKey,
        memberId: contrib.member.id,
      });
      await loadFamilyData();
      await refreshOverview();
      const name = `${contrib.member.firstName} ${contrib.member.lastName}`.trim();
      setSuccessMsg(`Saved ${name} to your main family tree.`);
      setTimeout(() => setSuccessMsg(null), 5000);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not save this relative to your tree.'));
    } finally {
      setBusyContributionKey(null);
    }
  };

  const handleDismissOwnedContribution = async (contrib: OwnedBranchContribution) => {
    if (!currentUser?.uid) return;
    const key = `${contrib.branchKey}::${contrib.member.id}`;
    setBusyContributionKey(key);
    setErrorMsg(null);
    try {
      await dismissOwnedBranchContributionFs(currentUser.uid, {
        branchKey: contrib.branchKey,
        memberId: contrib.member.id,
      });
      await loadFamilyData();
      const name = `${contrib.member.firstName} ${contrib.member.lastName}`.trim();
      setSuccessMsg(`Removed ${name} from "${contrib.branchLabel}".`);
      setTimeout(() => setSuccessMsg(null), 5000);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not remove this relative right now.'));
    } finally {
      setBusyContributionKey(null);
    }
  };

  useEffect(() => {
    loadFamilyData();
  }, [currentUser?.uid]);

  useEffect(() => {
    onRelativeProfileOpenChange?.(Boolean(selectedNode));
  }, [selectedNode, onRelativeProfileOpenChange]);

  useEffect(() => {
    if (closeRelativeProfileSignal > 0) {
      setSelectedNode(null);
      setSelectedNodeEditMode(false);
    }
  }, [closeRelativeProfileSignal]);

  useEffect(() => {
    const onSynced = () => {
      void loadFamilyData();
      void refreshOverview();
    };
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSynced);
    return () => window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSynced);
  }, [currentUser?.uid]);

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    if (addValidation.errors.length > 0) {
      setModalError(addValidation.errors[0]);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setModalError(null);
    setSuccessMsg(null);

    const payload: Parameters<typeof addFamilyMemberFs>[1] = {
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      otherNames: !isLiving ? otherNames.trim() || null : null,
      gender,
      isLiving,
      birthDate: !isLiving ? birthDate.trim() || null : null,
      deathDate: !isLiving ? deathDate.trim() || null : null,
      relationshipType,
      relationshipConfidence,
      anchorPersonNumericId: normalizedAddAnchorId,
      anchorRelationshipType: relationshipType,
      coAnchorPersonNumericId: normalizedAddCoAnchorId,
      originPlace:
        !isLiving && (originPlaceName.trim() || originPlaceCountry.trim())
          ? {
              name: originPlaceName.trim(),
              country: originPlaceCountry.trim(),
            }
          : undefined,
      notes: !isLiving ? notes.trim() || null : null,
    };

    const fullName = `${payload.firstName} ${payload.lastName}`.trim();

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await enqueueOfflineMutation(currentUser.uid, {
        kind: 'add_family_member',
        label: fullName || t('family.addRelative'),
        data: payload,
      });
      clearFormDraft(currentUser.uid, FAMILY_DRAFT_KEY);
      setShowAddModal(false);
      resetAddForm();
      setSuccessMsg(t('family.savedOffline', { name: fullName || t('family.addRelative') }));
      setTimeout(() => setSuccessMsg(null), 5000);
      setSubmitting(false);
      return;
    }

    try {
      await addFamilyMemberFs(currentUser.uid, payload);
      clearFormDraft(currentUser.uid, FAMILY_DRAFT_KEY);
      await loadFamilyData();
      await refreshOverview();
      setShowAddModal(false);
      resetAddForm();
      setSuccessMsg('Family member connected successfully.');
      setTimeout(() => setSuccessMsg(null), 4000);
    } catch (err: any) {
      if (isLikelyNetworkFailure(err)) {
        await enqueueOfflineMutation(currentUser.uid, {
          kind: 'add_family_member',
          label: fullName || t('family.addRelative'),
          data: payload,
        });
        clearFormDraft(currentUser.uid, FAMILY_DRAFT_KEY);
        setShowAddModal(false);
        resetAddForm();
        setSuccessMsg(t('family.savedOffline', { name: fullName || t('family.addRelative') }));
        setTimeout(() => setSuccessMsg(null), 5000);
      } else {
        console.error('Error adding family member:', err);
        const message = formatFirestoreUiError(err, 'Failed to connect family member.');
        setModalError(message);
        setErrorMsg(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const executeRemove = async (relationshipIdOrPersonId: number, memberName: string) => {
    if (!currentUser?.uid) return;

    try {
      await removeRelationshipFs(currentUser.uid, relationshipIdOrPersonId);
      await loadFamilyData();
      await refreshOverview();
      setSelectedNode(null);
      setSuccessMsg(`Disconnected ${memberName} from your family tree.`);
      setTimeout(() => setSuccessMsg(null), 3500);
    } catch (err: any) {
      console.error('Error removing connection:', err);
      setErrorMsg(formatFirestoreUiError(err, 'Failed to remove connection.'));
      setTimeout(() => setErrorMsg(null), 4000);
      throw err;
    }
  };

  const handleRemove = async (relationshipIdOrPersonId: number, memberName: string) => {
    await executeRemove(relationshipIdOrPersonId, memberName);
  };

  const openInvitations = () => {
    setShowInvitationsModal(true);
  };

  // Group members dynamically by resolved generation
  const getMemberGen = (m: FamilyMemberWithPerson): number =>
    typeof m.generation === 'number'
      ? m.generation
      : getRelationshipGenerationDelta(m.relationshipType) ?? 0;

  const trimmedExternalQuery = (externalSearchQuery || '').trim().toLowerCase();
  const filteredMembers = useMemo(() => {
    const base = [...members].sort((a, b) => {
      const genDiff = getMemberGen(b) - getMemberGen(a);
      if (genDiff !== 0) return genDiff;
      return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
    });
    if (!trimmedExternalQuery) return base;
    return base.filter((m) =>
      `${m.firstName} ${m.lastName} ${m.otherNames || ''} ${getDisplayRelationshipLabel(m)} ${m.relationshipType || ''} ${m.placeOfOrigin?.name || ''} ${m.placeOfOrigin?.country || ''}`
        .toLowerCase()
        .includes(trimmedExternalQuery),
    );
  }, [members, trimmedExternalQuery]);

  const ownBranchLabel = useMemo(() => {
    const surname =
      treeData?.self.lastName?.trim() ||
      userOverview?.person.lastName?.trim() ||
      '';
    return surname ? `${surname} branch` : 'Your branch';
  }, [treeData?.self.lastName, userOverview?.person.lastName]);

  const connectedTreeBundle = useMemo(() => {
    if (!treeData || !currentUser?.uid) return null;
    const connected = buildConnectedFamilyTree(treeData, sharedBranches, currentUser.uid);
    if (ownedBranchContributions.length === 0) {
      return { ...connected, contributionNodeByKey: new Map<string, FamilyTreeNode>() };
    }
    const ownerName =
      `${treeData.self.firstName || ''} ${treeData.self.lastName || ''}`.trim() ||
      userOverview?.person.firstName ||
      'You';
    const merged = mergeOwnedContributionsIntoTree(
      connected.tree,
      ownedBranchContributions,
      currentUser.uid,
      ownerName,
    );
    return {
      ...connected,
      tree: merged.tree,
      addedSharedCount: connected.addedSharedCount + ownedBranchContributions.length,
      contributionNodeByKey: merged.nodeByContributionKey,
    };
  }, [treeData, sharedBranches, ownedBranchContributions, currentUser?.uid, userOverview?.person.firstName]);

  const perspectiveSharedBranchMap = useMemo(() => {
    const map = new Map<string, PerspectiveSharedBranchResult>();
    if (!currentUser?.uid) return map;
    const viewerCtx = {
      uid: currentUser.uid,
      firstName: treeData?.self.firstName || userOverview?.person.firstName || 'You',
      lastName: treeData?.self.lastName || userOverview?.person.lastName || '',
      gender: treeData?.self.gender || userOverview?.person.gender || 'unspecified',
      avatarUrl: treeData?.self.avatarUrl || userOverview?.profile.avatarUrl || null,
      placeOfOrigin: treeData?.self.placeOfOrigin || null,
    };
    for (const branch of sharedBranches) {
      map.set(branch.branchKey, buildPerspectiveSharedBranchTree(branch, viewerCtx, treeData));
    }
    return map;
  }, [
    sharedBranches,
    currentUser?.uid,
    treeData,
    userOverview?.person.firstName,
    userOverview?.person.lastName,
    userOverview?.person.gender,
    userOverview?.profile.avatarUrl,
  ]);

  const filteredSharedBranches = useMemo(() => {
    return sharedBranches
      .map((branch) => {
        const perspective = perspectiveSharedBranchMap.get(branch.branchKey);
        const sortedMembers = [...branch.members].sort((a, b) => {
          const infoA = perspective?.memberInfoById.get(a.id);
          const infoB = perspective?.memberInfoById.get(b.id);
          const genDiff = (infoB?.generation ?? 0) - (infoA?.generation ?? 0);
          if (genDiff !== 0) return genDiff;
          return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
        });

        const matchedMembers = !trimmedExternalQuery
          ? sortedMembers
          : sortedMembers.filter((bm) => {
              const info = perspective?.memberInfoById.get(bm.id);
              const haystack = [
                bm.firstName,
                bm.lastName,
                info?.displayLabel || '',
                info?.contextLabel || '',
                info?.ownerPerspectiveLabel || '',
                bm.relationshipType || '',
                bm.originPlaceName || '',
                bm.originPlaceCountry || '',
                branch.branchLabel,
                branch.ownerName,
              ]
                .join(' ')
                .toLowerCase();
              return haystack.includes(trimmedExternalQuery);
            });

        const ownerAlreadyInOwnMembers = members.some(
          (m) => m.linkedUid && m.linkedUid === branch.ownerUid,
        );
        const ownerNode =
          perspective?.tree.nodes.find((n) => n.sharedBranchMeta?.isBranchOwnerNode) || null;
        const includeOwnerNode =
          !ownerAlreadyInOwnMembers &&
          ownerNode &&
          (!trimmedExternalQuery ||
            [
              ownerNode.firstName,
              ownerNode.lastName,
              ownerNode.displayRelationshipLabel || '',
              branch.ownerName,
              branch.branchLabel,
            ]
              .join(' ')
              .toLowerCase()
              .includes(trimmedExternalQuery));

        return {
          branch,
          perspective,
          members: matchedMembers,
          ownerNode: includeOwnerNode ? ownerNode : null,
        };
      })
      .filter((entry) => !trimmedExternalQuery || entry.members.length > 0 || Boolean(entry.ownerNode));
  }, [sharedBranches, perspectiveSharedBranchMap, trimmedExternalQuery, members]);

  const filteredOwnedContributions = useMemo(() => {
    if (!trimmedExternalQuery) return ownedBranchContributions;
    return ownedBranchContributions.filter((c) => {
      const m = c.member;
      const node = connectedTreeBundle?.contributionNodeByKey.get(`${c.branchKey}::${m.id}`);
      const haystack = [
        m.firstName,
        m.lastName,
        node?.displayRelationshipLabel || '',
        m.relationshipType || '',
        m.createdByName || '',
        c.branchLabel,
        m.originPlaceName || '',
        m.originPlaceCountry || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(trimmedExternalQuery);
    });
  }, [ownedBranchContributions, trimmedExternalQuery, connectedTreeBundle]);

  const totalFilteredSharedCount = useMemo(
    () =>
      filteredSharedBranches.reduce(
        (sum, entry) => sum + entry.members.length + (entry.ownerNode ? 1 : 0),
        0,
      ),
    [filteredSharedBranches],
  );

  const totalFilteredPeopleCount =
    filteredMembers.length + totalFilteredSharedCount + filteredOwnedContributions.length;

  const contributableSharedBranches = useMemo(
    () =>
      sharedBranches.filter(
        (b) => b.myPermission === 'add' || b.myPermission === 'edit',
      ),
    [sharedBranches],
  );

  const baseFamilyTree = useMemo(() => {
    if (!treeData) return null;
    if (selectedBranchKey === 'own_only') return treeData;
    return connectedTreeBundle?.tree || treeData;
  }, [treeData, connectedTreeBundle, selectedBranchKey]);

  const treeFilterOptions = useMemo(
    () => (baseFamilyTree ? getFamilyTreeFilterOptions(baseFamilyTree) : []),
    [baseFamilyTree],
  );

  const lineageTreeFilterOptions = useMemo(
    () => treeFilterOptions.filter((o) => o.group === 'lineage'),
    [treeFilterOptions],
  );

  const statusTreeFilterOptions = useMemo(
    () => treeFilterOptions.filter((o) => o.group === 'status'),
    [treeFilterOptions],
  );

  const activeSharedBranch = useMemo(
    () =>
      selectedBranchKey !== 'own' &&
      selectedBranchKey !== 'own_only' &&
      !selectedBranchKey.startsWith('group:')
        ? sharedBranches.find((b) => b.branchKey === selectedBranchKey) || null
        : null,
    [selectedBranchKey, sharedBranches],
  );

  const activeSharedBranchPerspective = useMemo(
    () => (activeSharedBranch ? perspectiveSharedBranchMap.get(activeSharedBranch.branchKey) || null : null),
    [activeSharedBranch, perspectiveSharedBranchMap],
  );

  const effectiveTreeFilterKey = useMemo(() => {
    if (selectedBranchKey === 'own') return 'own';
    if (selectedBranchKey === 'own_only' && (connectedTreeBundle?.addedSharedCount || 0) > 0) {
      return 'own_only';
    }
    if (activeSharedBranch) return selectedBranchKey;
    if (treeFilterOptions.some((o) => o.key === selectedBranchKey)) {
      return selectedBranchKey;
    }
    return 'own';
  }, [selectedBranchKey, activeSharedBranch, treeFilterOptions, connectedTreeBundle?.addedSharedCount]);

  const filteredTreeResult = useMemo(() => {
    if (!baseFamilyTree) return null;
    const filterKey = effectiveTreeFilterKey === 'own_only' ? 'own' : effectiveTreeFilterKey;
    return filterFamilyTreeGraph(baseFamilyTree, filterKey);
  }, [baseFamilyTree, effectiveTreeFilterKey]);

  const totalTreePeopleCount = connectedTreeBundle
    ? connectedTreeBundle.tree.nodes.length
    : treeData
    ? treeData.nodes.length
    : 0;
  const ownOnlyPeopleCount = treeData ? treeData.nodes.length : 0;

  const suggestedEditsBanner =
    pendingSuggestionsCount > 0 ? (
      <button
        type="button"
        onClick={() => setShowSuggestionsModal(true)}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-gs-warning-bg px-3.5 py-2.5 text-left text-[13px] font-semibold text-gs-warning-fg hover:opacity-95 transition"
      >
        <span>
          {pendingSuggestionsCount} suggested {pendingSuggestionsCount === 1 ? 'edit' : 'edits'} to review
        </span>
        <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
    ) : null;

  const tabsHeader = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-bold tracking-tight text-gs-text">
          {t('family.title')}
        </h1>
        {subView === 'overview' && (
          <button
            type="button"
            onClick={openInvitations}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[22px] border border-gs-border bg-gs-surface px-3.5 text-[13px] font-semibold text-gs-text hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
          >
            <Mail className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
            <span>{t('family.invitations')}</span>
            {pendingCount > 0 && (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-gs-green-tint px-1.5 py-0.5 text-[11px] font-bold text-gs-green tabular-nums">
                {pendingCount > 99 ? '99+' : pendingCount}
              </span>
            )}
          </button>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Family views"
        className="flex min-h-11 items-stretch gap-1 rounded-[22px] bg-gs-field p-1"
      >
        {(
          [
            { id: 'overview', label: 'Members' },
            { id: 'tree', label: 'Tree' },
            { id: 'wall', label: 'Updates' },
            { id: 'traits', label: 'Traits' },
          ] as const
        ).map((tab) => {
          const isActive = subView === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSubView(tab.id)}
              className={`flex min-h-10 flex-1 items-center justify-center rounded-[18px] px-1.5 py-1.5 text-center text-[13px] leading-tight whitespace-normal break-words transition focus-visible:outline-2 focus-visible:outline-gs-green ${
                isActive
                  ? 'border border-gs-border bg-gs-surface font-bold text-gs-text'
                  : 'font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      {selectedNode ? (
        <Suspense
          fallback={
            <div className="max-w-3xl mx-auto px-4 py-12 text-center text-xs text-gs-muted">
              {t('app.loadingView')}
            </div>
          }
        >
          <FamilyMemberDetailModal
            key={selectedNode.personId}
            node={selectedNode}
            selfNode={treeData?.self || null}
            initialEditOpen={selectedNodeEditMode}
            onClose={() => {
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
            }}
            idToken={idToken}
            existingMembers={members}
            onMessage={() => {
              const targetUid = selectedNode.linkedUid?.trim();
              const fullName = `${selectedNode.firstName || ''} ${selectedNode.lastName || ''}`.trim();
              const avatarUrl = selectedNode.avatarUrl || undefined;
              const subtitle = selectedNode.displayRelationshipLabel || 'Family';
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
              if (targetUid) {
                onOpenMessages?.({
                  kind: 'direct',
                  uid: targetUid,
                  displayName: fullName || 'Family member',
                  avatarUrl,
                  subtitle,
                });
              } else {
                onOpenMessages?.();
              }
            }}
            onNavigateToPlaces={() => {
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
              onNavigateToPlaces?.();
            }}
            onOpenPlace={
              onOpenPlace
                ? (target) => {
                    setSelectedNode(null);
                    setSelectedNodeEditMode(false);
                    onOpenPlace(target);
                  }
                : undefined
            }
            onAddRelativeFor={(anchorId, relType) => {
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
              openAddModalFor(anchorId, relType || 'parent');
            }}
            onSelectPerson={(personId) => {
              const fromConnected = connectedTreeBundle?.tree.nodes.find((n) => n.personId === personId);
              if (fromConnected?.sharedBranchMeta) {
                setSelectedNodeEditMode(false);
                setSelectedNode(fromConnected);
                return;
              }
              if (activeSharedBranchPerspective) {
                const fromShared = activeSharedBranchPerspective.tree.nodes.find((n) => n.personId === personId);
                if (fromShared) {
                  setSelectedNodeEditMode(false);
                  setSelectedNode(fromShared);
                  return;
                }
              }
              openMemberDetail(personId);
            }}
            onEditSharedBranchMember={(branchKey, memberId) => {
              const targetBranch = sharedBranches.find((b) => b.branchKey === branchKey);
              const targetMember = targetBranch?.members.find((m) => m.id === memberId);
              if (targetBranch && targetMember) {
                setSelectedNode(null);
                setSelectedNodeEditMode(false);
                openSharedBranchModal('edit', targetBranch, targetMember);
              }
            }}
            onAddRelativeInSharedBranch={(branchKey, anchorMemberId, defaultRelType) => {
              const targetBranch = sharedBranches.find((b) => b.branchKey === branchKey);
              if (!targetBranch) return;
              const anchorMember = anchorMemberId
                ? targetBranch.members.find((m) => m.id === anchorMemberId)
                : undefined;
              const anchorGraphId = anchorMember
                ? resolveSharedMemberGraphId(anchorMember)
                : 0;
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
              openSharedBranchModal(
                'add',
                targetBranch,
                undefined,
                anchorGraphId,
                defaultRelType || 'child',
              );
            }}
            onRemoveSharedBranchMember={async (branchKey, permissionId, memberId, name) => {
              if (!currentUser?.uid) return;
              await removeMemberFromSharedBranchFs(currentUser.uid, {
                branchKey,
                permissionId,
                memberId,
              });
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
              await loadFamilyData();
              setSuccessMsg(`Removed ${name} from the shared branch.`);
              setTimeout(() => setSuccessMsg(null), 4000);
            }}
            onLeaveSharedBranch={async (branchKey, permissionId, branchLabel) => {
              if (!currentUser?.uid) return;
              await leaveSharedBranchFs(currentUser.uid, {
                branchKey,
                permissionId,
              });
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
              if (selectedBranchKey === branchKey) {
                setSelectedBranchKey('own');
              }
              await loadFamilyData();
              setSuccessMsg(`Left "${branchLabel}".`);
              setTimeout(() => setSuccessMsg(null), 4000);
            }}
            onAdoptOwnedContribution={async (branchKey, memberId) => {
              const target = ownedBranchContributions.find(
                (c) => c.branchKey === branchKey && c.member.id === memberId,
              );
              if (!target) return;
              await handleAdoptOwnedContribution(target);
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
            }}
            onDismissOwnedContribution={async (branchKey, memberId) => {
              const target = ownedBranchContributions.find(
                (c) => c.branchKey === branchKey && c.member.id === memberId,
              );
              if (!target) return;
              await handleDismissOwnedContribution(target);
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
            }}
            contributableBranches={contributableSharedBranches}
            onShareExistingMemberToBranch={(branchKey, memberNode) => {
              const targetBranch = sharedBranches.find((b) => b.branchKey === branchKey);
              if (!targetBranch) return;
              const matchedPersonal = members.find((m) => m.personId === memberNode.personId);
              const anchorGraphId = resolveAnchorIdInSharedBranch(
                targetBranch,
                matchedPersonal?.anchorPersonNumericId || memberNode.anchorPersonNumericId || 0,
              );
              const rawRel =
                (matchedPersonal?.anchorPersonNumericId
                  ? matchedPersonal.anchorRelationshipType || matchedPersonal.relationshipType
                  : matchedPersonal?.relationshipType) ||
                memberNode.anchorRelationshipType ||
                (memberNode.relationshipType !== 'self' ? memberNode.relationshipType : undefined) ||
                'relative';
              const defaultRel: RelationshipType = rawRel;
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
              openSharedBranchModal('add', targetBranch, undefined, anchorGraphId, defaultRel, {
                firstName: memberNode.firstName,
                lastName: memberNode.lastName,
                gender: memberNode.gender || 'unspecified',
                isLiving: memberNode.isLiving !== false,
                confidence: memberNode.relationshipConfidence || 'confirmed',
                originPlaceName:
                  !memberNode.isLiving ? matchedPersonal?.placeOfOrigin?.name || '' : '',
                originPlaceCountry:
                  !memberNode.isLiving ? matchedPersonal?.placeOfOrigin?.country || '' : '',
                notes: !memberNode.isLiving ? memberNode.notes || '' : '',
              });
            }}
            onUpdated={async () => {
              const nextTree = await loadFamilyData();
              if (nextTree) {
                setSelectedNode((prev) =>
                  prev ? nextTree.nodes.find((n) => n.personId === prev.personId) || prev : null,
                );
              }
              await refreshOverview();
              await refreshInvitationNotifications();
            }}
            onRemove={handleRemove}
          />
        </Suspense>
      ) : (
        <div
          className={`max-w-3xl mx-auto px-4 pt-2 space-y-3 ${
            subView === 'overview' || subView === 'tree' ? 'pb-24' : 'pb-10'
          }`}
        >
          {tabsHeader}

          {successMsg && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-gs-success-bg border border-gs-green/25 text-gs-success-fg text-xs font-semibold flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="leading-relaxed">{successMsg}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => setSuccessMsg(null)}
                className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-full text-gs-success-fg hover:bg-gs-surface/60 transition shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-gs-error-bg border border-gs-error-fg/20 text-gs-error-fg text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {subView === 'invitations' ? null : subView === 'wall' ? (
            <Suspense fallback={<div className="p-8 text-center text-xs text-gs-muted">{t('app.loadingView')}</div>}>
              <FamilyWallView
                embedded
                members={members}
                externalSearchQuery={externalSearchQuery}
                topBanner={suggestedEditsBanner}
                requestedWallAction={requestedWallAction}
                onConsumeWallAction={onConsumeWallAction}
                onReturnHome={onReturnHome}
              />
            </Suspense>
          ) : subView === 'traits' ? (
            loading ? (
              <div className="bg-gs-surface rounded-2xl border border-gs-border p-12 text-center space-y-2.5">
                <div className="w-7 h-7 rounded-full border-2 border-gs-green border-t-transparent animate-spin mx-auto" />
                <p className="text-xs font-medium text-gs-muted">{t('family.loading')}</p>
              </div>
            ) : treeData ? (
              <CommonTraitsView
                tree={treeData}
                onSelectNode={(node) => setSelectedNode(node)}
                onAddMyTraits={onOpenMyTraitsInProfile}
              />
            ) : null
          ) : subView === 'tree' ? (
            <div className="space-y-3">
              {/* Top-left tree grouping & branch filter + Top-right 3-way Chart / Lineage / List toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="Filter family tree"
                  value={effectiveTreeFilterKey}
                  onChange={(e) => setSelectedBranchKey(e.target.value)}
                  className="min-h-11 min-w-0 flex-1 sm:flex-initial max-w-full rounded-full border border-gs-border bg-gs-surface px-3.5 py-2 text-[13px] font-semibold text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  <option value="own">
                    All family · {ownBranchLabel}
                    {totalTreePeopleCount > 0 ? ` (${totalTreePeopleCount})` : ''}
                  </option>
                  {(connectedTreeBundle?.addedSharedCount || 0) > 0 && (
                    <option value="own_only">
                      Only my own records ({ownOnlyPeopleCount})
                    </option>
                  )}
                  {lineageTreeFilterOptions.length > 0 && (
                    <optgroup label="Family groupings">
                      {lineageTreeFilterOptions.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label} ({opt.count})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {statusTreeFilterOptions.length > 0 && (
                    <optgroup label="By status">
                      {statusTreeFilterOptions.map((opt) => (
                        <option key={opt.key} value={opt.key}>
                          {opt.label} ({opt.count})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {sharedBranches.length > 0 && (
                    <optgroup label="Shared with you">
                      {sharedBranches.map((b) => (
                        <option key={b.branchKey} value={b.branchKey}>
                          {b.branchLabel}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                <div
                  role="group"
                  aria-label="Tree layout view"
                  className="inline-flex min-h-11 items-center gap-0.5 rounded-[22px] border border-gs-border bg-gs-field p-0.5 shrink-0"
                >
                  {(
                    [
                      { id: 'canvas', label: 'Chart view', icon: <GitFork className="w-4 h-4" aria-hidden="true" /> },
                      { id: 'hierarchy', label: 'Lineage view', icon: <GitCommitVertical className="w-4 h-4" aria-hidden="true" /> },
                      { id: 'list', label: 'List view', icon: <List className="w-4 h-4" aria-hidden="true" /> },
                    ] as const
                  ).map((mode) => {
                    const active = treeViewMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        aria-label={mode.label}
                        aria-pressed={active}
                        onClick={() => setTreeViewMode(mode.id)}
                        className={`inline-flex h-10 w-11 items-center justify-center rounded-[19px] transition focus-visible:outline-2 focus-visible:outline-gs-green ${
                          active
                            ? 'bg-gs-surface text-gs-green border border-gs-border'
                            : 'text-gs-muted hover:text-gs-text'
                        }`}
                      >
                        {mode.icon}
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredTreeResult?.isFiltered && filteredTreeResult.activeOption && !activeSharedBranch && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-gs-border bg-gs-surface px-3.5 py-2 text-[12px]">
                  <span className="min-w-0 truncate text-gs-muted">
                    Showing{' '}
                    <strong className="font-semibold text-gs-text">
                      {filteredTreeResult.tree.nodes.length}
                    </strong>{' '}
                    of {totalTreePeopleCount} · {filteredTreeResult.activeOption.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedBranchKey('own')}
                    className="min-h-9 shrink-0 rounded-full px-2.5 text-[12px] font-semibold text-gs-green hover:bg-gs-green-tint transition focus-visible:outline-2 focus-visible:outline-gs-green"
                  >
                    Show all
                  </button>
                </div>
              )}

              {activeSharedBranch && activeSharedBranchPerspective && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gs-border bg-gs-surface px-4 py-3">
                  <div className="min-w-0">
                    <h2 className="text-[14px] font-bold text-gs-text truncate">
                      {activeSharedBranch.branchLabel}
                    </h2>
                    <p className="text-[12px] text-gs-muted">
                      Shared by {activeSharedBranch.ownerName}
                      {activeSharedBranchPerspective.perspectiveMode === 'viewer'
                        ? ' · Shown from your place in the family'
                        : ` · Shown relative to ${activeSharedBranch.ownerName}`}
                    </p>
                  </div>
                  {(activeSharedBranch.myPermission === 'add' || activeSharedBranch.myPermission === 'edit') && (
                    <button
                      type="button"
                      onClick={() => openSharedBranchModal('add', activeSharedBranch)}
                      className="min-h-11 rounded-[22px] bg-gs-green px-4 text-xs font-bold text-white hover:opacity-95 transition shrink-0"
                    >
                      + Add relative
                    </button>
                  )}
                </div>
              )}

              {loading ? (
                <div className="bg-gs-surface rounded-2xl border border-gs-border p-12 text-center space-y-2.5">
                  <div className="w-7 h-7 rounded-full border-2 border-gs-green border-t-transparent animate-spin mx-auto" />
                  <p className="text-xs font-medium text-gs-muted">Loading your family tree...</p>
                </div>
              ) : activeSharedBranch && activeSharedBranchPerspective ? (
                <Suspense
                  fallback={
                    <div className="bg-gs-surface rounded-2xl border border-gs-border p-12 text-center space-y-2">
                      <div className="w-7 h-7 rounded-full border-2 border-gs-green border-t-transparent animate-spin mx-auto" />
                      <p className="text-xs font-medium text-gs-muted">{t('app.loadingView')}</p>
                    </div>
                  }
                >
                  <FamilyTreeCanvas
                    tree={activeSharedBranchPerspective.tree}
                    sourceTree={activeSharedBranchPerspective.tree}
                    activeFilterKey={activeSharedBranch.branchKey}
                    activeFilterLabel={activeSharedBranch.branchLabel}
                    layoutStyle={treeViewMode}
                    isFullScreen={isChartFullScreen}
                    onFullScreenChange={setIsChartFullScreen}
                    savedViewportRef={chartViewportRef}
                    fullScreenHeaderControl={
                      <select
                        aria-label="Filter family tree in full screen"
                        value={effectiveTreeFilterKey}
                        onChange={(e) => setSelectedBranchKey(e.target.value)}
                        className="min-h-11 w-full max-w-xs rounded-full border border-gs-border bg-gs-surface px-3.5 py-2 text-[13px] font-semibold text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      >
                        <option value="own">
                          All family · {ownBranchLabel}
                          {totalTreePeopleCount > 0 ? ` (${totalTreePeopleCount})` : ''}
                        </option>
                        {(connectedTreeBundle?.addedSharedCount || 0) > 0 && (
                          <option value="own_only">
                            Only my own records ({ownOnlyPeopleCount})
                          </option>
                        )}
                        {sharedBranches.length > 0 && (
                          <optgroup label="Shared with you">
                            {sharedBranches.map((b) => (
                              <option key={b.branchKey} value={b.branchKey}>
                                {b.branchLabel}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    }
                    externalSearchQuery={externalSearchQuery}
                    onSelectNode={(node) => setSelectedNode(node)}
                  />
                </Suspense>
              ) : baseFamilyTree ? (
                <Suspense
                  fallback={
                    <div className="bg-gs-surface rounded-2xl border border-gs-border p-12 text-center space-y-2">
                      <div className="w-7 h-7 rounded-full border-2 border-gs-green border-t-transparent animate-spin mx-auto" />
                      <p className="text-xs font-medium text-gs-muted">{t('app.loadingView')}</p>
                    </div>
                  }
                >
                  <FamilyTreeCanvas
                    tree={filteredTreeResult ? filteredTreeResult.tree : baseFamilyTree}
                    sourceTree={baseFamilyTree}
                    activeFilterKey={effectiveTreeFilterKey}
                    activeFilterLabel={filteredTreeResult?.activeOption?.label || null}
                    layoutStyle={treeViewMode}
                    isFullScreen={isChartFullScreen}
                    onFullScreenChange={setIsChartFullScreen}
                    savedViewportRef={chartViewportRef}
                    fullScreenHeaderControl={
                      <select
                        aria-label="Filter family tree in full screen"
                        value={effectiveTreeFilterKey}
                        onChange={(e) => setSelectedBranchKey(e.target.value)}
                        className="min-h-11 w-full max-w-xs rounded-full border border-gs-border bg-gs-surface px-3.5 py-2 text-[13px] font-semibold text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      >
                        <option value="own">
                          All family · {ownBranchLabel}
                          {totalTreePeopleCount > 0 ? ` (${totalTreePeopleCount})` : ''}
                        </option>
                        {(connectedTreeBundle?.addedSharedCount || 0) > 0 && (
                          <option value="own_only">
                            Only my own records ({ownOnlyPeopleCount})
                          </option>
                        )}
                        {lineageTreeFilterOptions.length > 0 && (
                          <optgroup label="Family groupings">
                            {lineageTreeFilterOptions.map((opt) => (
                              <option key={opt.key} value={opt.key}>
                                {opt.label} ({opt.count})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {statusTreeFilterOptions.length > 0 && (
                          <optgroup label="By status">
                            {statusTreeFilterOptions.map((opt) => (
                              <option key={opt.key} value={opt.key}>
                                {opt.label} ({opt.count})
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {sharedBranches.length > 0 && (
                          <optgroup label="Shared with you">
                            {sharedBranches.map((b) => (
                              <option key={b.branchKey} value={b.branchKey}>
                                {b.branchLabel}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    }
                    externalSearchQuery={externalSearchQuery}
                    onSelectNode={(node) => setSelectedNode(node)}
                  />
                </Suspense>
              ) : null}
            </div>
          ) : (
            /* Members View (default) */
            <div className="space-y-3">
              <KinshipDiscoveryBanner
                idToken={idToken}
                onClaimed={async (feedbackMessage) => {
                  if (feedbackMessage) {
                    setSuccessMsg(feedbackMessage);
                    setTimeout(() => setSuccessMsg(null), 6000);
                  }
                  await loadFamilyData();
                  await refreshOverview();
                  await refreshInvitationNotifications();
                }}
              />

              {suggestedEditsBanner}

              {claimedChildren
                .filter((c) => !c.reviewCompletedAt)
                .map((child) => (
                  <div
                    key={child.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-gs-green/20 bg-gs-success-bg p-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar
                        firstName={child.firstName}
                        lastName={child.lastName}
                        avatarStyle={child.avatarStyle}
                        size="md"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-gs-text">
                          Your childhood record ({child.firstName} {child.lastName}) was handed over to you
                        </p>
                        <p className="text-xs text-gs-success-fg">
                          Review every detail, update who can view it, or delete it permanently.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReviewingChild(child)}
                      className="min-h-11 shrink-0 rounded-[22px] bg-gs-green px-4 py-2 text-xs font-bold text-white hover:opacity-95"
                    >
                      Review record
                    </button>
                  </div>
                ))}

              {trimmedExternalQuery && (
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-gs-border bg-gs-surface px-4 py-2.5">
                  <p className="text-[13px] font-semibold text-gs-muted truncate">
                    Showing {totalFilteredPeopleCount}{' '}
                    {totalFilteredPeopleCount === 1 ? 'result' : 'results'} for &ldquo;{externalSearchQuery?.trim()}&rdquo;
                  </p>
                  <div className="flex items-center gap-3 shrink-0">
                    {onSearchEverywhere && externalSearchQuery && totalFilteredPeopleCount === 0 && (
                      <button
                        type="button"
                        onClick={() => onSearchEverywhere(externalSearchQuery.trim())}
                        className="inline-flex items-center gap-1 text-[13px] font-bold text-gs-green hover:underline"
                      >
                        <Search className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Search everywhere</span>
                      </button>
                    )}
                    {onClearExternalSearch && (
                      <button
                        type="button"
                        onClick={onClearExternalSearch}
                        className="text-[13px] font-bold text-gs-green hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}

              {loading ? (
                <div className="bg-gs-surface border border-gs-border rounded-2xl p-12 text-center space-y-2.5">
                  <div className="w-7 h-7 rounded-full border-2 border-gs-green border-t-transparent animate-spin mx-auto" />
                  <p className="text-xs font-medium text-gs-muted">{t('family.loading')}</p>
                </div>
              ) : members.length === 0 && sharedBranches.length === 0 && ownedBranchContributions.length === 0 ? (
                <div className="bg-gs-surface border border-gs-border rounded-2xl p-8 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                    <Users className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <p className="text-[15px] font-semibold text-gs-text">
                    Start your family tree. Add yourself, then a parent or a child.
                  </p>
                  <button
                    type="button"
                    onClick={() => openAddModalFor(0, 'parent')}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-[22px] bg-gs-green px-5 py-2 text-[14px] font-bold text-white hover:opacity-95 transition"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>Add family member</span>
                  </button>
                </div>
              ) : trimmedExternalQuery && totalFilteredPeopleCount === 0 ? (
                <div className="bg-gs-surface border border-gs-border rounded-2xl p-6 text-center space-y-2">
                  <p className="text-[14px] font-semibold text-gs-text">No matching relatives found</p>
                  {onSearchEverywhere && externalSearchQuery && (
                    <button
                      type="button"
                      onClick={() => onSearchEverywhere(externalSearchQuery.trim())}
                      className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-bold text-gs-green hover:underline"
                    >
                      <Search className="w-4 h-4" aria-hidden="true" />
                      <span>Search everywhere</span>
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {filteredMembers.length > 0 && (
                    <div className="bg-gs-surface border border-gs-border rounded-2xl px-3.5 divide-y divide-gs-border">
                      {filteredMembers.map((m) => {
                        const firstNameVal = m.firstName || (m as any).relative?.firstName || 'Family';
                        const lastNameVal = m.lastName || (m as any).relative?.lastName || 'Member';
                        const fullNameVal = `${firstNameVal} ${lastNameVal}`.trim();
                        const relLabel = getDisplayRelationshipLabel(m);
                        const subLabel = [
                          relLabel,
                          m.relationshipConfidence === 'unconfirmed' ? 'Unconfirmed' : null,
                          !m.isLiving ? 'In Memory' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        const originLabel = m.placeOfOrigin?.name?.trim() || m.placeOfOrigin?.country?.trim() || '';

                        return (
                          <div key={m.relationshipId} className="flex min-h-[60px] items-center gap-3 py-2">
                            <button
                              type="button"
                              onClick={() => openMemberDetail(m.personId)}
                              className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-gs-green"
                            >
                              <UserAvatar
                                firstName={firstNameVal}
                                lastName={lastNameVal}
                                avatarUrl={m.avatarUrl}
                                avatarStyle={m.avatarStyle}
                                size="md"
                                fallbackClassName="bg-gs-green-tint text-gs-green font-bold"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[16px] font-semibold text-gs-text leading-snug">
                                  {fullNameVal}
                                </span>
                                <span className="block truncate text-[13px] text-gs-muted">
                                  {subLabel}
                                </span>
                              </span>
                            </button>

                            {originLabel && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (onOpenPlace) {
                                    onOpenPlace({
                                      name: m.placeOfOrigin?.name || originLabel,
                                      country: m.placeOfOrigin?.country || undefined,
                                    });
                                  } else {
                                    onNavigateToPlaces?.();
                                  }
                                }}
                                className="shrink-0 max-w-[140px] truncate rounded-2xl bg-gs-green-tint px-3 py-1.5 text-[13px] font-semibold text-gs-green hover:opacity-90 transition"
                                title={
                                  [m.placeOfOrigin?.name, m.placeOfOrigin?.country].filter(Boolean).join(', ')
                                }
                              >
                                {originLabel}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Relatives added by family contributors to the owner's shared branches */}
                  {filteredOwnedContributions.length > 0 && (
                    <section aria-label="Added by family members" className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2 px-1">
                        <div className="min-w-0">
                          <h2 className="text-[14px] font-bold text-gs-text truncate">
                            Added by family members
                          </h2>
                          <p className="text-[12px] text-gs-muted truncate">
                            Relatives added to your shared branch · visible on your tree
                          </p>
                        </div>
                      </div>
                      <div className="bg-gs-surface border border-gs-border rounded-2xl px-3.5 divide-y divide-gs-border">
                        {filteredOwnedContributions.map((contrib) => {
                          const m = contrib.member;
                          const key = `${contrib.branchKey}::${m.id}`;
                          const contribNode =
                            connectedTreeBundle?.contributionNodeByKey.get(key) || null;
                          const fullNameVal = `${m.firstName} ${m.lastName}`.trim();
                          const relLabel =
                            contribNode?.displayRelationshipLabel ||
                            getDisplayRelationshipLabel({
                              relationshipType: m.anchorRelationshipType || m.relationshipType,
                              gender: m.gender,
                            });
                          const subLabel = [
                            relLabel,
                            `Added by ${m.createdByName || 'Relative'}`,
                            !m.isLiving ? 'In Memory' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ');
                          const isBusy = busyContributionKey === key;

                          return (
                            <div
                              key={key}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-2.5"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  if (contribNode) {
                                    setSelectedNodeEditMode(false);
                                    setSelectedNode(contribNode);
                                  }
                                }}
                                className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-gs-green"
                              >
                                <UserAvatar
                                  firstName={m.firstName}
                                  lastName={m.lastName}
                                  size="md"
                                  fallbackClassName="bg-gs-green-tint text-gs-green font-bold"
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[16px] font-semibold text-gs-text leading-snug">
                                    {fullNameVal}
                                  </span>
                                  <span className="block truncate text-[13px] text-gs-muted">
                                    {subLabel}
                                  </span>
                                </span>
                              </button>

                              <div className="flex items-center gap-2 shrink-0 pl-12 sm:pl-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleAdoptOwnedContribution(contrib)}
                                  className="min-h-10 rounded-full bg-gs-green px-3.5 text-xs font-semibold text-white hover:opacity-95 transition disabled:opacity-50"
                                >
                                  {isBusy ? 'Saving…' : 'Save to my tree'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDismissOwnedContribution(contrib)}
                                  className="min-h-10 rounded-full border border-gs-border bg-gs-surface px-3 text-xs font-semibold text-gs-muted hover:text-gs-error-fg hover:border-gs-error-fg/30 transition disabled:opacity-50"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* Shared family branches rendered as clean people cards */}
                  {filteredSharedBranches.map(({ branch, perspective, members: visibleBranchMembers, ownerNode }) => {
                    if (visibleBranchMembers.length === 0 && !ownerNode) return null;
                    return (
                      <section
                        key={branch.branchKey}
                        aria-label={branch.branchLabel}
                        className="space-y-2 pt-1"
                      >
                        <div className="flex items-center justify-between gap-2 px-1">
                          <div className="min-w-0">
                            <h2 className="text-[14px] font-bold text-gs-text truncate">
                              {branch.branchLabel}
                            </h2>
                            <p className="text-[12px] text-gs-muted truncate">
                              Shared by {branch.ownerName}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {(branch.myPermission === 'add' || branch.myPermission === 'edit') && (
                              <button
                                type="button"
                                onClick={() => openSharedBranchModal('add', branch)}
                                className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-gs-green-tint px-3 text-[13px] font-semibold text-gs-green hover:opacity-90 transition focus-visible:outline-2 focus-visible:outline-gs-green"
                              >
                                <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>Add relative</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBranchKey(branch.branchKey);
                                setSubView('tree');
                              }}
                              className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-gs-green hover:bg-gs-green-tint transition focus-visible:outline-2 focus-visible:outline-gs-green"
                            >
                              <span>View tree</span>
                              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="bg-gs-surface border border-gs-border rounded-2xl px-3.5 divide-y divide-gs-border">
                          {ownerNode && (
                            <div className="flex min-h-[60px] items-center gap-3 py-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedNodeEditMode(false);
                                  setSelectedNode(ownerNode);
                                }}
                                className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-gs-green"
                              >
                                <UserAvatar
                                  firstName={ownerNode.firstName}
                                  lastName={ownerNode.lastName}
                                  avatarUrl={ownerNode.avatarUrl}
                                  size="md"
                                  fallbackClassName="bg-gs-green-tint text-gs-green font-bold"
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-[16px] font-semibold text-gs-text leading-snug">
                                    {`${ownerNode.firstName} ${ownerNode.lastName}`.trim()}
                                  </span>
                                  <span className="block truncate text-[13px] text-gs-muted">
                                    {ownerNode.displayRelationshipLabel || 'Family'}
                                  </span>
                                </span>
                              </button>
                            </div>
                          )}

                          {visibleBranchMembers.map((bm) => {
                            const info = perspective?.memberInfoById.get(bm.id);
                            const targetNode = perspective?.nodeByMemberId.get(bm.id) || null;
                            const primaryLabel =
                              info?.displayLabel ||
                              `${getDisplayRelationshipLabel({
                                relationshipType: bm.relationshipType,
                                gender: bm.gender,
                              })} of ${branch.ownerName.split(/\s+/)[0] || branch.ownerName}`;
                            const subLabel = [
                              primaryLabel,
                              bm.relationshipConfidence === 'unconfirmed' ? 'Unconfirmed' : null,
                              !bm.isLiving ? 'In Memory' : null,
                            ]
                              .filter(Boolean)
                              .join(' · ');
                            const originLabel =
                              bm.originPlaceName?.trim() || bm.originPlaceCountry?.trim() || '';

                            return (
                              <div key={bm.id} className="flex min-h-[60px] items-center gap-3 py-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (targetNode) {
                                      setSelectedNodeEditMode(false);
                                      setSelectedNode(targetNode);
                                    }
                                  }}
                                  className="flex flex-1 min-w-0 items-center gap-3 text-left rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-gs-green"
                                >
                                  <UserAvatar
                                    firstName={bm.firstName}
                                    lastName={bm.lastName}
                                    avatarUrl={targetNode?.avatarUrl}
                                    size="md"
                                    fallbackClassName="bg-gs-green-tint text-gs-green font-bold"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[16px] font-semibold text-gs-text leading-snug">
                                      {`${bm.firstName} ${bm.lastName}`.trim()}
                                    </span>
                                    <span className="block truncate text-[13px] text-gs-muted">
                                      {subLabel}
                                    </span>
                                  </span>
                                </button>

                                {originLabel && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (onOpenPlace) {
                                        onOpenPlace({
                                          name: bm.originPlaceName || originLabel,
                                          country: bm.originPlaceCountry || undefined,
                                        });
                                      } else {
                                        onNavigateToPlaces?.();
                                      }
                                    }}
                                    className="shrink-0 max-w-[140px] truncate rounded-2xl bg-gs-green-tint px-3 py-1.5 text-[13px] font-semibold text-gs-green hover:opacity-90 transition"
                                    title={[bm.originPlaceName, bm.originPlaceCountry].filter(Boolean).join(', ')}
                                  >
                                    {originLabel}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </>
              )}

              {/* Child Profiles Under 18 (only when records exist) */}
              {(guardianChildren.length > 0 || closeFamilyChildren.length > 0) && (
                <section aria-label="Protected child profiles" className="bg-gs-surface rounded-2xl border border-gs-border p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-[15px] font-bold text-gs-text flex items-center gap-2">
                      <Lock className="w-4 h-4 text-gs-green shrink-0" />
                      <span>Protected child profiles</span>
                    </h2>
                  </div>

                  {guardianChildren.length > 0 && (
                    <div className="space-y-2">
                      {guardianChildren.map((child) => {
                        const canHandover = isAtLeast18Ymd(child.birthDate);
                        return (
                          <div
                            key={child.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gs-border bg-gs-bg p-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <UserAvatar
                                firstName={child.firstName}
                                lastName={child.lastName}
                                avatarStyle={child.avatarStyle}
                                size="md"
                                fallbackClassName="bg-gs-green-tint text-gs-green font-bold"
                              />
                              <div className="min-w-0">
                                <p className="text-[14px] font-semibold text-gs-text truncate">
                                  {child.firstName} {child.lastName}
                                </p>
                                <p className="text-[12px] text-gs-muted capitalize truncate">
                                  {child.relationshipToGuardian} ·{' '}
                                  {canHandover
                                    ? '18+ handover ready'
                                    : `Handover ${formatEighteenthBirthdayFriendly(child.birthDate)}`}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingChild(child);
                                setShowChildModal(true);
                              }}
                              className="min-h-10 rounded-[20px] border border-gs-border bg-gs-surface px-3.5 text-xs font-semibold text-gs-text hover:bg-gs-field"
                            >
                              {canHandover ? 'Handover' : 'Manage'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {closeFamilyChildren.length > 0 && (
                    <div className="space-y-2">
                      {closeFamilyChildren.map((child) => (
                        <div
                          key={child.id}
                          className="flex items-center gap-3 rounded-xl border border-gs-border bg-gs-bg p-3"
                        >
                          <UserAvatar
                            firstName={child.firstName}
                            lastName={child.lastName}
                            avatarStyle={child.avatarStyle}
                            size="md"
                            fallbackClassName="bg-gs-green-tint text-gs-green font-bold"
                          />
                          <div className="min-w-0">
                            <p className="text-[14px] font-semibold text-gs-text truncate">
                              {child.firstName} {child.lastName}
                            </p>
                            <p className="text-[12px] text-gs-muted truncate">
                              Managed by {child.guardianName} ({child.guardianRole})
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

            </div>
          )}
        </div>
      )}

      {/* Floating CTA ONLY on Members and Tree — compact rounded square on mobile, labeled pill on desktop */}
      {!selectedNode && !isChartFullScreen && (subView === 'overview' || subView === 'tree') && (
        <button
          type="button"
          aria-label="Add family member"
          title="Add family member"
          onClick={() => {
            if (
              subView === 'tree' &&
              activeSharedBranch &&
              (activeSharedBranch.myPermission === 'add' || activeSharedBranch.myPermission === 'edit')
            ) {
              openSharedBranchModal('add', activeSharedBranch);
            } else {
              openAddModalFor(0, 'parent');
            }
          }}
          className="fixed right-4 bottom-20 md:bottom-6 z-30 inline-flex h-12 w-12 md:h-[52px] md:w-auto items-center justify-center md:gap-2 rounded-2xl md:rounded-[26px] bg-gs-green md:px-5 text-[15px] font-bold text-white shadow-lg hover:opacity-95 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <Plus className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">Add family member</span>
        </button>
      )}

      {/* Suggested Edits Inbox Modal */}
      {showSuggestionsModal && currentUser?.uid && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowSuggestionsModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="kin-suggestions-modal-title"
            className="w-full max-w-lg max-h-[88dvh] bg-gs-surface border border-gs-border rounded-2xl shadow-xl overflow-hidden flex flex-col"
          >
            <div className="border-b border-gs-border px-5 py-4 flex items-center justify-between gap-3">
              <h2 id="kin-suggestions-modal-title" className="text-base font-bold text-gs-text">
                Suggested edits to review
              </h2>
              <button
                type="button"
                onClick={() => setShowSuggestionsModal(false)}
                aria-label="Close suggested edits"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto flex-1">
              <Suspense fallback={<div className="py-8 text-center text-xs text-gs-muted">Loading...</div>}>
                <KinSuggestionsInbox
                  uid={currentUser.uid}
                  onAccepted={async () => {
                    await loadFamilyData();
                    await refreshOverview();
                  }}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {/* Invitations Hub Modal */}
      {(showInvitationsModal || subView === 'invitations') && (
        <Suspense fallback={null}>
          <FamilyInvitationsModal
            isOpen={showInvitationsModal || subView === 'invitations'}
            embedded={subView === 'invitations'}
            existingMembers={members}
            onOpened={markInvitationActivityRead}
            onHandoverClaimed={(claimed) => {
              setShowInvitationsModal(false);
              if (subView === 'invitations') setSubView('overview');
              setReviewingChild(claimed);
            }}
            onClose={() => {
              setShowInvitationsModal(false);
              if (subView === 'invitations') setSubView('overview');
            }}
            idToken={idToken}
            onSuccess={async (feedbackMessage) => {
              if (feedbackMessage) {
                setSuccessMsg(feedbackMessage);
                setTimeout(() => setSuccessMsg(null), 6000);
              }
              await loadFamilyData();
              await refreshOverview();
              await refreshInvitationNotifications();
            }}
          />
        </Suspense>
      )}

      {/* Guardian Child Profile Modal (Under 18) */}
      {showChildModal && currentUser?.uid && (
        <Suspense fallback={null}>
          <ChildProfileModal
            isOpen={showChildModal}
            onClose={() => {
              setShowChildModal(false);
              setEditingChild(null);
            }}
            guardianUid={currentUser.uid}
            editingChild={editingChild}
            connectedMembers={members}
            onSaved={async () => {
              await loadFamilyData();
              await refreshOverview();
            }}
          />
        </Suspense>
      )}

      {/* Young Adult 18+ Review Modal */}
      {reviewingChild && currentUser?.uid && (
        <Suspense fallback={null}>
          <ChildHandoverReviewModal
            isOpen={Boolean(reviewingChild)}
            profile={reviewingChild}
            uid={currentUser.uid}
            viewerNameLookup={Object.fromEntries(
              members
                .filter((m) => Boolean(m.linkedUid))
                .map((m) => [m.linkedUid!, `${m.firstName} ${m.lastName}`.trim()]),
            )}
            onClose={() => setReviewingChild(null)}
            onCompleted={async () => {
              setReviewingChild(null);
              await loadFamilyData();
              await refreshOverview();
            }}
          />
        </Suspense>
      )}

      {/* Shared Branch Member Add / Edit Modal */}
      {sharedBranchModal && (() => {
        const modalPerspective = perspectiveSharedBranchMap.get(sharedBranchModal.branch.branchKey);
        const anchorCandidates = sharedBranchModal.branch.members.filter(
          (bm) => bm.id !== sharedBranchModal.member?.id,
        );
        const selectedAnchorMember =
          sbAnchorId > 0
            ? anchorCandidates.find((bm) => resolveSharedMemberGraphId(bm) === sbAnchorId) || null
            : null;
        const selectedAnchorDisplayName = selectedAnchorMember
          ? selectedAnchorMember.linkedUid === currentUser?.uid
            ? 'You'
            : `${selectedAnchorMember.firstName} ${selectedAnchorMember.lastName}`.trim()
          : sharedBranchModal.branch.ownerName;

        return (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-gs-surface rounded-2xl shadow-xl border border-gs-border overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="border-b border-gs-border bg-gs-surface px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base text-gs-text">
                  {sharedBranchModal.mode === 'add' ? 'Add relative to family branch' : 'Edit relative details'}
                </h3>
                <p className="text-xs text-gs-muted">
                  {sharedBranchModal.branch.branchLabel} · Shared by {sharedBranchModal.branch.ownerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSharedBranchModal(null)}
                aria-label="Close shared branch form"
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full text-gs-muted hover:text-gs-text hover:bg-gs-field"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSharedBranchMember} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {sharedBranchModal.mode === 'add' && (() => {
                const copyCandidates = members.filter((m) => {
                  if (m.isMinorChild || m.childProfileId || isUnder18Ymd(m.birthDate)) return false;
                  if (m.linkedUid && m.linkedUid === sharedBranchModal.branch.ownerUid) return false;
                  const fn = (m.firstName || '').trim().toLowerCase();
                  const ln = (m.lastName || '').trim().toLowerCase();
                  const alreadyThere = sharedBranchModal.branch.members.some((bm) => {
                    if (m.linkedUid && bm.linkedUid && bm.linkedUid === m.linkedUid) return true;
                    const bmFn = (bm.firstName || '').trim().toLowerCase();
                    const bmLn = (bm.lastName || '').trim().toLowerCase();
                    return (
                      Boolean(fn) &&
                      bmFn === fn &&
                      (bmLn === ln || (ln.length > 0 && bmLn === `${ln.charAt(0)}.`))
                    );
                  });
                  return !alreadyThere;
                });
                if (copyCandidates.length === 0) return null;
                return (
                  <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-1.5">
                    <label className="block text-xs font-semibold text-gs-text">
                      Copy a relative already in your tree (optional)
                    </label>
                    <select
                      value=""
                      onChange={(e) => {
                        const chosenId = Number(e.target.value);
                        const chosen = copyCandidates.find((m) => m.personId === chosenId);
                        if (!chosen) return;
                        setSbFirstName(chosen.firstName || '');
                        setSbLastName(chosen.lastName || '');
                        setSbGender(chosen.gender || 'unspecified');
                        setSbIsLiving(chosen.isLiving !== false);
                        setSbConfidence(chosen.relationshipConfidence || 'confirmed');
                        setSbAnchorId(
                          resolveAnchorIdInSharedBranch(
                            sharedBranchModal.branch,
                            chosen.anchorPersonNumericId || 0,
                          ),
                        );
                        setSbRelType(
                          (chosen.anchorPersonNumericId
                            ? chosen.anchorRelationshipType || chosen.relationshipType
                            : chosen.relationshipType) || 'relative',
                        );
                        setSbOriginName(!chosen.isLiving ? chosen.placeOfOrigin?.name || '' : '');
                        setSbOriginCountry(
                          !chosen.isLiving ? chosen.placeOfOrigin?.country || '' : '',
                        );
                        setSbNotes(!chosen.isLiving ? chosen.notes || '' : '');
                      }}
                      className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text"
                    >
                      <option value="">Choose from my personal tree…</option>
                      {copyCandidates.map((m) => (
                        <option key={m.personId} value={m.personId}>
                          {`${m.firstName} ${m.lastName}`.trim()} ({getDisplayRelationshipLabel(m)})
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-gs-muted">
                      Pre-fills this form so you can share an existing relative with {sharedBranchModal.branch.ownerName} without re-typing.
                    </p>
                  </div>
                );
              })()}
              {sharedBranchModal.mode === 'add' && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-gs-muted">Relative Status</span>
                  <div className="grid grid-cols-2 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                    <button
                      type="button"
                      onClick={() => setSbIsLiving(true)}
                      className={`min-h-11 rounded-[18px] px-2.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                        sbIsLiving ? 'border border-gs-border bg-gs-surface text-gs-text font-bold' : 'text-gs-muted'
                      }`}
                    >
                      Living
                    </button>
                    <button
                      type="button"
                      onClick={() => setSbIsLiving(false)}
                      className={`min-h-11 rounded-[18px] px-2.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                        !sbIsLiving ? 'border border-gs-border bg-gs-surface text-gs-text font-bold' : 'text-gs-muted'
                      }`}
                    >
                      Deceased (In Memory)
                    </button>
                  </div>
                </div>
              )}

              {!(sharedBranchModal.mode === 'edit' && sharedBranchModal.member?.linkedUid) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">First Name *</label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={sbFirstName}
                      onChange={(e) => setSbFirstName(e.target.value)}
                      className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">Last Name</label>
                    <input
                      type="text"
                      maxLength={80}
                      value={sbLastName}
                      onChange={(e) => setSbLastName(e.target.value)}
                      placeholder={sbIsLiving ? 'Stored as initial' : 'Last name'}
                      className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1">Connected to</label>
                <select
                  value={sbAnchorId}
                  onChange={(e) => setSbAnchorId(Number(e.target.value) || 0)}
                  className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text"
                >
                  <option value={0}>{sharedBranchModal.branch.ownerName} (Branch owner)</option>
                  {anchorCandidates.map((bm) => {
                    const graphId = resolveSharedMemberGraphId(bm);
                    const info = modalPerspective?.memberInfoById.get(bm.id);
                    const isViewer = Boolean(bm.linkedUid && bm.linkedUid === currentUser?.uid);
                    const label = isViewer
                      ? `You (${bm.firstName})`
                      : `${bm.firstName} ${bm.lastName}`.trim() +
                        (info?.displayLabel ? ` (${info.displayLabel})` : '');
                    return (
                      <option key={bm.id} value={graphId}>
                        {label}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!(sharedBranchModal.mode === 'edit' && sharedBranchModal.member?.linkedUid) && (
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">Gender</label>
                    <select
                      value={sbGender}
                      onChange={(e) => setSbGender(e.target.value)}
                      className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text"
                    >
                      {familyGenderOptions.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">
                    Relationship to {selectedAnchorDisplayName}
                  </label>
                  <select
                    value={sbRelType}
                    onChange={(e) => setSbRelType(e.target.value as RelationshipType)}
                    className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text"
                  >
                    {getRelationshipOptions(sbGender).map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-gs-muted">Relationship Status</span>
                <div className="grid grid-cols-2 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                  <button
                    type="button"
                    onClick={() => setSbConfidence('confirmed')}
                    className={`min-h-11 rounded-[18px] px-2.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                      sbConfidence === 'confirmed' ? 'bg-gs-green text-white font-bold' : 'text-gs-muted'
                    }`}
                  >
                    Confirmed
                  </button>
                  <button
                    type="button"
                    onClick={() => setSbConfidence('unconfirmed')}
                    className={`min-h-11 rounded-[18px] px-2.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                      sbConfidence === 'unconfirmed' ? 'bg-gs-warning-bg text-gs-warning-fg font-bold' : 'text-gs-muted'
                    }`}
                  >
                    Unconfirmed
                  </button>
                </div>
              </div>

              {!sbIsLiving && (
                <div className="space-y-3 rounded-xl border border-gs-border bg-gs-bg p-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">Origin Village / Town</label>
                      <input
                        type="text"
                        maxLength={120}
                        value={sbOriginName}
                        onChange={(e) => setSbOriginName(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">Origin Country</label>
                      <input
                        type="text"
                        maxLength={100}
                        value={sbOriginCountry}
                        onChange={(e) => setSbOriginCountry(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">Notes</label>
                    <textarea
                      rows={2}
                      maxLength={600}
                      value={sbNotes}
                      onChange={(e) => setSbNotes(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text resize-none"
                    />
                  </div>
                </div>
              )}

              {sbError && <p className="text-xs text-gs-error-fg">{sbError}</p>}

              {sharedBranchModal.mode === 'add' && (
                <p className="text-[11px] text-gs-muted leading-relaxed">
                  {sharedBranchModal.branch.ownerName} will see this relative on their Family Tree and under &ldquo;Added by family members&rdquo;.
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSharedBranchModal(null)}
                  className="min-h-11 px-4 py-2 rounded-[22px] border border-gs-border bg-gs-surface text-sm font-medium text-gs-text hover:bg-gs-field"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sbSaving}
                  className="min-h-11 px-5 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-sm font-bold disabled:opacity-50"
                >
                  {sbSaving ? 'Saving...' : 'Save to branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* Add Family Member Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-gs-surface rounded-2xl shadow-xl border border-gs-border overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="border-b border-gs-border bg-gs-surface px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base text-gs-text">{t('family.addModalTitle')}</h3>
                <p className="text-xs text-gs-muted">{t('family.addModalSubtitle')}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddModal(false);
                  resetAddForm();
                }}
                aria-label={t('common.close')}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddMember} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {draftRestored && (
                <div role="status" className="flex items-center justify-between gap-2 rounded-xl border border-gs-border bg-gs-green-tint p-3 text-xs text-gs-green">
                  <span>{t('connectivity.draftRestored')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentUser?.uid) clearFormDraft(currentUser.uid, FAMILY_DRAFT_KEY);
                      resetAddForm();
                    }}
                    className="shrink-0 font-bold underline"
                  >
                    Clear
                  </button>
                </div>
              )}

              {activePromptHint && (
                <div className="rounded-xl border border-gs-border bg-gs-bg p-3 text-xs text-gs-text">
                  <p className="leading-relaxed font-medium">{activePromptHint}</p>
                </div>
              )}

              {contributableSharedBranches.length > 0 && (
                <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2">
                  <span className="block text-xs font-bold text-gs-text">
                    Where should this relative be saved?
                  </span>
                  <div className="space-y-1.5">
                    <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-gs-green bg-gs-green-tint px-3 py-2 text-left">
                      <span className="min-w-0">
                        <span className="block text-[13px] font-bold text-gs-text leading-snug truncate">
                          My personal tree (Private)
                        </span>
                        <span className="block text-[11px] text-gs-muted leading-snug truncate">
                          Only visible to you unless you share your own branch
                        </span>
                      </span>
                      <CheckCircle2 className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                    </div>
                    {contributableSharedBranches.map((branch) => (
                      <button
                        key={branch.branchKey}
                        type="button"
                        onClick={() => {
                          const mappedAnchor = resolveAnchorIdInSharedBranch(
                            branch,
                            anchorPersonNumericId,
                          );
                          const preservedPrefill = {
                            firstName: firstName.trim(),
                            lastName: lastName.trim(),
                            gender,
                            isLiving,
                            confidence: relationshipConfidence,
                            originPlaceName: !isLiving ? originPlaceName.trim() : '',
                            originPlaceCountry: !isLiving ? originPlaceCountry.trim() : '',
                            notes: !isLiving ? notes.trim() : '',
                          };
                          const preservedRel = relationshipType;
                          setShowAddModal(false);
                          resetAddForm();
                          openSharedBranchModal(
                            'add',
                            branch,
                            undefined,
                            mappedAnchor,
                            preservedRel,
                            preservedPrefill,
                          );
                        }}
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-left hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <GitBranchPlus className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                          <span className="min-w-0">
                            <span className="block text-[13px] font-bold text-gs-text leading-snug truncate">
                              {branch.branchLabel} (shared with {branch.ownerName})
                            </span>
                            <span className="block text-[11px] text-gs-muted leading-snug truncate">
                              Tap to add directly so {branch.ownerName} sees them on their tree
                            </span>
                          </span>
                        </span>
                        <ChevronRight className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!isCurrentUserMinor && (
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    resetAddForm();
                    setEditingChild(null);
                    setShowChildModal(true);
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-gs-green/25 bg-gs-green-tint/50 px-3.5 py-2.5 text-left hover:bg-gs-green-tint transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Shield className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-bold text-gs-text leading-snug">
                        Adding a child under 18?
                      </span>
                      <span className="block text-[11px] text-gs-muted leading-snug">
                        Create a protected child profile with guardian controls
                      </span>
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                </button>
              )}

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-gs-muted">
                  {t('family.statusLabel')} *
                </span>
                <div className="grid grid-cols-2 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                  <button
                    type="button"
                    aria-pressed={isLiving}
                    onClick={() => setIsLiving(true)}
                    className={`min-h-11 rounded-[18px] px-2.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                      isLiving
                        ? 'border border-gs-border bg-gs-surface text-gs-text font-bold'
                        : 'text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    {t('family.statusLiving')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!isLiving}
                    onClick={() => setIsLiving(false)}
                    className={`min-h-11 rounded-[18px] px-2.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                      !isLiving
                        ? 'border border-gs-border bg-gs-surface text-gs-text font-bold'
                        : 'text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    {t('family.statusDeceased')}
                  </button>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-gs-muted">
                  {t('family.confidenceLabel')}
                </span>
                <div className="grid grid-cols-2 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                  <button
                    type="button"
                    aria-pressed={relationshipConfidence === 'confirmed'}
                    onClick={() => setRelationshipConfidence('confirmed')}
                    className={`min-h-11 rounded-[18px] px-2.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                      relationshipConfidence === 'confirmed'
                        ? 'bg-gs-green text-white font-bold'
                        : 'text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    {t('family.confirmed')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={relationshipConfidence === 'unconfirmed'}
                    onClick={() => setRelationshipConfidence('unconfirmed')}
                    className={`min-h-11 rounded-[18px] px-2.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                      relationshipConfidence === 'unconfirmed'
                        ? 'bg-gs-warning-bg text-gs-warning-fg font-bold'
                        : 'text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    {t('family.unconfirmed')}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-gs-muted">
                  {t('family.confidenceHint')}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">
                    {t('family.firstName')} *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">
                    {t('family.lastName')} *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                  />
                </div>
              </div>

              {/* Connected Anchor Person selector */}
              {members.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">
                    Connected To
                  </label>
                  <select
                    value={anchorPersonNumericId}
                    onChange={(e) => {
                      const nextAnchorId = Number(e.target.value);
                      setAnchorPersonNumericId(nextAnchorId);
                      setCoAnchorPersonNumericId(
                        relationshipType === 'child' ? getDefaultCoParentForChild(nextAnchorId) : 0,
                      );
                    }}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none bg-gs-surface text-gs-text"
                  >
                    <option value={0}>
                      You ({treeData ? `${treeData.self.firstName} ${treeData.self.lastName}`.trim() : 'Your Profile'})
                    </option>
                    {[...members]
                      .sort((a, b) => getMemberGen(b) - getMemberGen(a))
                      .map((m) => (
                        <option key={m.personId} value={m.personId}>
                          {m.firstName} {m.lastName} ({getDisplayRelationshipLabel(m)})
                        </option>
                      ))}
                  </select>
                  {(() => {
                    if (!anchorPersonNumericId || contributableSharedBranches.length === 0) return null;
                    const anchorMember = members.find((m) => m.personId === anchorPersonNumericId);
                    const matchedBranch = anchorMember?.linkedUid
                      ? contributableSharedBranches.find((b) => b.ownerUid === anchorMember.linkedUid)
                      : null;
                    if (!matchedBranch) return null;
                    return (
                      <p className="mt-1.5 text-[11px] text-gs-muted leading-snug">
                        This saves only to your private tree. To let{' '}
                        <strong className="text-gs-text">{matchedBranch.ownerName}</strong> see this relative, tap{' '}
                        <button
                          type="button"
                          onClick={() => {
                            const preservedPrefill = {
                              firstName: firstName.trim(),
                              lastName: lastName.trim(),
                              gender,
                              isLiving,
                              confidence: relationshipConfidence,
                              originPlaceName: !isLiving ? originPlaceName.trim() : '',
                              originPlaceCountry: !isLiving ? originPlaceCountry.trim() : '',
                              notes: !isLiving ? notes.trim() : '',
                            };
                            const preservedRel = relationshipType;
                            setShowAddModal(false);
                            resetAddForm();
                            openSharedBranchModal(
                              'add',
                              matchedBranch,
                              undefined,
                              0,
                              preservedRel,
                              preservedPrefill,
                            );
                          }}
                          className="font-bold text-gs-green underline hover:opacity-80"
                        >
                          {matchedBranch.branchLabel}
                        </button>{' '}
                        instead.
                      </p>
                    );
                  })()}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gs-text">
                    Gender (Optional)
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                  >
                    {familyGenderOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gs-text mb-1">
                    Relationship to{' '}
                    {anchorPersonNumericId
                      ? members.find((m) => m.personId === anchorPersonNumericId)?.firstName || 'Relative'
                      : 'You'}{' '}
                    *
                  </label>
                  <select
                    value={relationshipType}
                    onChange={(e) => {
                      const nextRel = e.target.value as RelationshipType;
                      setRelationshipType(nextRel);
                      setCoAnchorPersonNumericId(
                        nextRel === 'child' ? getDefaultCoParentForChild(anchorPersonNumericId) : 0,
                      );
                    }}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none bg-gs-surface text-gs-text"
                  >
                    {getRelationshipOptions(gender).map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {relationshipType === 'child' && (() => {
                const selfName = treeData ? `${treeData.self.firstName} ${treeData.self.lastName}`.trim() : undefined;
                const partnerCandidates = getPartnerCandidatesForAnchor(anchorPersonNumericId, members, selfName);
                if (partnerCandidates.length === 0) return null;
                return (
                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      Second Parent (Optional)
                    </label>
                    <select
                      value={coAnchorPersonNumericId}
                      onChange={(e) => setCoAnchorPersonNumericId(Number(e.target.value))}
                      className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none bg-gs-surface text-gs-text"
                    >
                      <option value={0}>None (single / other parent)</option>
                      {partnerCandidates.map((candidate) => (
                        <option key={candidate.personId} value={candidate.personId}>
                          {candidate.label}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-[11px] text-gs-muted">
                      Choose &quot;None&quot; if this child is from another relationship.
                    </p>
                  </div>
                );
              })()}

              {(() => {
                const effectiveAnchorId =
                  relationshipType === 'child' && coAnchorPersonNumericId === -1 && anchorPersonNumericId > 0
                    ? 0
                    : anchorPersonNumericId;
                const reverseSteps: RelationshipType[] = [relationshipType];
                let cursorId = effectiveAnchorId;
                const seen = new Set<number>();
                while (cursorId > 0) {
                  if (seen.has(cursorId)) break;
                  seen.add(cursorId);
                  const anchorMember = members.find((m) => m.personId === cursorId);
                  if (!anchorMember) break;
                  const nextAnchorId = anchorMember.anchorPersonNumericId || 0;
                  reverseSteps.push(
                    nextAnchorId > 0
                      ? anchorMember.anchorRelationshipType || anchorMember.relationshipType
                      : anchorMember.relationshipType,
                  );
                  cursorId = nextAnchorId;
                }
                const preview = resolveKinshipForChain(reverseSteps.reverse(), gender);
                const previewText = preview.isExtended
                  ? 'Places this person in Extended Family'
                  : preview.generation === 0
                  ? `Adds as ${preview.displayLabel} in Generation 0 · Your Generation`
                  : `Adds as ${preview.displayLabel} in Generation ${
                      preview.generation > 0 ? `+${preview.generation}` : preview.generation
                    } · ${getGenerationTitle(preview.generation)}`;
                return (
                  <div className="-mt-2 space-y-0.5">
                    <p className="text-[11px] font-semibold text-gs-green">{previewText}</p>
                    <p className="text-[11px] text-gs-muted">
                      Gender only changes relationship wording; it is never inferred from a name.
                    </p>
                  </div>
                );
              })()}

              {!isLiving ? (
                <div className="space-y-3 rounded-xl border border-gs-border bg-gs-bg p-4">
                  <div>
                    <p className="text-xs font-bold text-gs-text">
                      Remembered relative details
                    </p>
                    <p className="mt-0.5 text-[11px] text-gs-muted">
                      Record life dates, family names, geographic roots, and memories for this relative.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      Middle / Maiden / Other Names
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={otherNames}
                      onChange={(e) => setOtherNames(e.target.value)}
                      placeholder="Optional middle, maiden, or traditional names"
                      className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">
                        Birth Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={birthDate}
                        onChange={(e) => setBirthDate(e.target.value)}
                        placeholder="e.g. 1942 or 1942-05-14"
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">
                        Passing Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={deathDate}
                        onChange={(e) => setDeathDate(e.target.value)}
                        placeholder="e.g. 2018 or 2018-11-03"
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">
                        {relationshipType === 'grandparent'
                          ? 'Home Village / Town / City'
                          : 'Origin Town / Village / City'}
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={originPlaceName}
                        onChange={(e) => setOriginPlaceName(e.target.value)}
                        placeholder={
                          relationshipType === 'grandparent'
                            ? 'Which village or town were they from?'
                            : 'e.g. Enugu or Bristol'
                        }
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">
                        Origin Country
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={originPlaceCountry}
                        onChange={(e) => setOriginPlaceCountry(e.target.value)}
                        placeholder="e.g. Nigeria or United Kingdom"
                        className="w-full min-h-11 px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      Life Details & Remembrance Notes
                    </label>
                    <textarea
                      rows={3}
                      maxLength={600}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Life story, family role, resting place, or cherished memories..."
                      className="w-full px-3 py-2 text-sm border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:ring-2 focus:ring-gs-green focus:outline-none resize-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-gs-border bg-gs-bg px-3 py-2.5">
                  <p className="text-xs font-semibold text-gs-text">Living relative privacy</p>
                  <p className="mt-1 text-xs text-gs-muted">
                    This creates a basic family placeholder. Invite your relative to claim it; they can add personal details and roots themselves after joining.
                  </p>
                </div>
              )}

              {addValidation.errors.length > 0 && (
                <div className="rounded-xl border border-gs-error-fg/20 bg-gs-error-bg p-3 text-xs text-gs-error-fg space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>Impossible family record detected</span>
                  </div>
                  {addValidation.errors.map((err, idx) => (
                    <p key={idx}>{err}</p>
                  ))}
                </div>
              )}

              {addValidation.errors.length === 0 && addValidation.warnings.length > 0 && (
                <div className="rounded-xl border border-gs-warning-fg/20 bg-gs-warning-bg p-3 text-xs text-gs-warning-fg space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Please check these details</span>
                  </div>
                  {addValidation.warnings.map((warn, idx) => (
                    <p key={idx}>{warn}</p>
                  ))}
                </div>
              )}

              {modalError && addValidation.errors.length === 0 && (
                <div className="rounded-xl border border-gs-error-fg/20 bg-gs-error-bg p-3 text-xs text-gs-error-fg flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    resetAddForm();
                  }}
                  className="min-h-11 px-4 py-2 rounded-[22px] border border-gs-border bg-gs-surface text-sm text-gs-text hover:bg-gs-field font-medium"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting || addValidation.errors.length > 0}
                  className="min-h-11 px-5 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-sm font-bold transition disabled:opacity-50"
                >
                  {submitting ? t('common.saving') : t('family.addConnectionBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Confirmation Modal for Disconnecting */}
      {disconnectTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-gs-surface rounded-2xl p-6 shadow-xl border border-gs-border space-y-4">
            <div className="w-12 h-12 rounded-full bg-gs-error-bg text-gs-error-fg flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="font-bold text-gs-text text-base">{t('family.disconnectTitle')}</h3>
              <p className="text-xs text-gs-muted leading-relaxed">
                {t('family.disconnectBody', { name: disconnectTarget.name })}
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => setDisconnectTarget(null)}
                className="flex-1 min-h-11 px-4 py-2 text-xs font-medium text-gs-text border border-gs-border bg-gs-field hover:opacity-90 rounded-[22px] transition"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={async () => {
                  setDisconnecting(true);
                  try {
                    await executeRemove(disconnectTarget.id, disconnectTarget.name);
                    setDisconnectTarget(null);
                  } catch {
                    // Handled in executeRemove
                  } finally {
                    setDisconnecting(false);
                  }
                }}
                className="flex-1 min-h-11 px-4 py-2 text-xs font-bold text-white bg-gs-error-fg hover:opacity-90 rounded-[22px] transition disabled:opacity-50"
              >
                {disconnecting ? t('common.disconnecting') : t('common.disconnect')}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
