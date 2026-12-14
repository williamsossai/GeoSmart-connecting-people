import React, { Suspense, lazy, useState, useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  Users,
  Plus,
  Trash2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  GitFork,
  GitBranch,
  Mail,
  Search,
  SlidersHorizontal,
  Maximize2,
  Eye,
  Compass,
  Shuffle,
  X,
  Pencil,
  Shield,
  Lock,
  Palette,
  Sparkles,
} from 'lucide-react';
import type {
  ChildProfileRecord,
  FamilyMemberWithPerson,
  FamilyStorySummary,
  FamilyTreeGraph,
  FamilyTreeNode,
  PlaceWithConnection,
  RelationshipConfidence,
  RelationshipType,
  SharedBranchMemberRecord,
  SharedBranchSummary,
  TraitCategory,
} from '../types.ts';
import { KinshipDiscoveryBanner } from './KinshipDiscoveryBanner.tsx';
import { OverflowMenu } from './OverflowMenu.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import {
  CommonTraitsView,
  TraitCategoryIcon,
  TreeTraitLegend,
} from './FamilyTreeTraitsPanel.tsx';
import {
  TRAIT_CATEGORY_PALETTE,
  getDominantTraitCategory,
  getNodeTraitHighlightState,
  type CommonTreeTraitGroup,
} from '../lib/family-tree-traits.ts';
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

const FamilyTreeCanvas = lazy(() =>
  import('./FamilyTreeCanvas.tsx').then((m) => ({ default: m.FamilyTreeCanvas })),
);
const FamilyMemberDetailModal = lazy(() =>
  import('./FamilyMemberDetailModal.tsx').then((m) => ({ default: m.FamilyMemberDetailModal })),
);
const FamilyInvitationsModal = lazy(() =>
  import('./FamilyInvitationsModal.tsx').then((m) => ({ default: m.FamilyInvitationsModal })),
);
const FamilyStoriesView = lazy(() =>
  import('./FamilyStoriesView.tsx').then((m) => ({ default: m.FamilyStoriesView })),
);
const FamilyGatherView = lazy(() =>
  import('./FamilyGatherView.tsx').then((m) => ({ default: m.FamilyGatherView })),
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
import {
  familyGenderOptions,
  formatParentPairLabel,
  getDisplayRelationshipLabel,
  getGenerationTitle,
  getPartnerCandidatesForAnchor,
  getRelationshipGenerationDelta,
  getRelationshipOptions,
  parseRecordDate,
  resolveKinshipForChain,
  validateFamilyRecordConstraints,
} from '../lib/family-relationships.ts';
import {
  addFamilyMemberFs,
  addMemberToSharedBranchFs,
  getBranchesSharedWithMeFs,
  getFamilyStoriesFs,
  getUserFamilyFs,
  getUserFamilyTreeFs,
  getUserPlacesFs,
  listCloseFamilyChildProfilesFs,
  listGuardianChildProfilesFs,
  listMyClaimedChildProfilesFs,
  removeRelationshipFs,
  updateMemberInSharedBranchFs,
} from '../lib/firestore-repo.ts';
import {
  formatEighteenthBirthdayFriendly,
  isAtLeast18Ymd,
  isUnder18Ymd,
} from '../lib/age-utils.ts';
import { describePermissionLevel, formatPermissionLabel } from '../lib/branch-sharing.ts';

interface FamilyViewProps {
  activeSubView?: FamilySubView;
  onSubViewChange?: (view: FamilySubView) => void;
  onNavigateToPlaces?: () => void;
}

type FamilyOverviewView =
  | 'all'
  | 'spouse'
  | 'spouse_children'
  | 'children'
  | 'parents_siblings'
  | 'siblings'
  | 'ancestors'
  | 'descendants'
  | 'extended';

interface FamilyOverviewHierarchyTier {
  label: string;
  members: FamilyMemberWithPerson[];
  includeSelf?: boolean;
  connectsToPrevious?: boolean;
  note?: string;
}

const familyOverviewViews: Array<{ id: FamilyOverviewView; label: string }> = [
  { id: 'all', label: 'All connections' },
  { id: 'spouse', label: 'Spouse / partner' },
  { id: 'spouse_children', label: 'Spouse / partner and children' },
  { id: 'children', label: 'Children' },
  { id: 'parents_siblings', label: 'Parents and siblings' },
  { id: 'siblings', label: 'Siblings' },
  { id: 'ancestors', label: 'Ancestors' },
  { id: 'descendants', label: 'Descendants' },
  { id: 'extended', label: 'Extended family' },
];

interface OrganicFamilyPrompt {
  id: string;
  kicker: string;
  question: string;
  helper: string;
  ctaLabel: string;
  onTrigger: () => void;
}

export const FamilyView: React.FC<FamilyViewProps> = ({
  activeSubView,
  onSubViewChange,
  onNavigateToPlaces,
}) => {
  const { currentUser, idToken, refreshOverview, userOverview } = useAuth();
  const { t } = useTranslation();
  const { pendingCount, hasUnreadActivity, alertsEnabled, markInvitationActivityRead, refreshInvitationNotifications } = useInvitationNotifications();

  // Sub-view: unified People & Tree ('overview' | 'tree' | 'invitations') vs 'wall' / 'stories' / 'groups' / 'events'
  const [internalSubView, setInternalSubView] = useState<FamilySubView>('overview');
  const subView = activeSubView ?? internalSubView;
  const setSubView = (view: FamilySubView) => {
    if (activeSubView === undefined) setInternalSubView(view);
    onSubViewChange?.(view);
  };

  // Keep the tree presentations together in one mode selector inside People & Tree.
  const [familyDisplayMode, setFamilyDisplayMode] = useState<'tree' | 'lineage' | 'common_traits'>('tree');
  const [cardDensity, setCardDensity] = useState<'compact' | 'comfortable'>('compact');
  const [colorByTrait, setColorByTrait] = useState(false);
  const [activeTraitCategory, setActiveTraitCategory] = useState<TraitCategory | 'none' | null>(null);
  const [spotlightTrait, setSpotlightTrait] = useState<{ label: string; personIds: Set<number> } | null>(null);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [fitTrigger, setFitTrigger] = useState(0);
  const [familyOverviewView, setFamilyOverviewView] = useState<FamilyOverviewView>('all');

  const handleToggleColorByTrait = (enabled: boolean) => {
    setColorByTrait(enabled);
    if (!enabled) {
      setActiveTraitCategory(null);
      setSpotlightTrait(null);
    }
  };

  const handleSelectLegendCategory = (cat: TraitCategory | 'none' | null) => {
    setSpotlightTrait(null);
    setActiveTraitCategory(cat);
  };

  const handleHighlightCommonTraitOnTree = (group: CommonTreeTraitGroup) => {
    setColorByTrait(true);
    setActiveTraitCategory(null);
    setSpotlightTrait({
      label: group.trait.name,
      personIds: new Set(group.people.map((p) => p.personId)),
    });
    setFamilyDisplayMode('tree');
  };

  // Data states
  const [treeData, setTreeData] = useState<FamilyTreeGraph | null>(null);
  const [members, setMembers] = useState<FamilyMemberWithPerson[]>([]);
  const [sharedBranches, setSharedBranches] = useState<SharedBranchSummary[]>([]);
  const [stories, setStories] = useState<FamilyStorySummary[]>([]);
  const [places, setPlaces] = useState<PlaceWithConnection[]>([]);
  const [guardianChildren, setGuardianChildren] = useState<ChildProfileRecord[]>([]);
  const [closeFamilyChildren, setCloseFamilyChildren] = useState<ChildProfileRecord[]>([]);
  const [claimedChildren, setClaimedChildren] = useState<ChildProfileRecord[]>([]);
  const [showChildModal, setShowChildModal] = useState(false);
  const [editingChild, setEditingChild] = useState<ChildProfileRecord | null>(null);
  const [reviewingChild, setReviewingChild] = useState<ChildProfileRecord | null>(null);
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
  const [sbRelType, setSbRelType] = useState<RelationshipType>('relative');
  const [sbConfidence, setSbConfidence] = useState<RelationshipConfidence>('confirmed');
  const [sbOriginName, setSbOriginName] = useState('');
  const [sbOriginCountry, setSbOriginCountry] = useState('');
  const [sbNotes, setSbNotes] = useState('');
  const [sbSaving, setSbSaving] = useState(false);
  const [sbError, setSbError] = useState<string | null>(null);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [showInvitationsModal, setShowInvitationsModal] = useState(false);
  const [selectedNode, setSelectedNode] = useState<FamilyTreeNode | null>(null);
  const [selectedNodeEditMode, setSelectedNodeEditMode] = useState(false);

  // Organic discovery prompt state (one random context-aware prompt at a time)
  const [activePromptId, setActivePromptId] = useState<string | null>(null);
  const [dismissedPromptIds, setDismissedPromptIds] = useState<string[]>([]);
  const [promptSeed, setPromptSeed] = useState<number>(() => Math.floor(Math.random() * 1000));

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

  const openSharedBranchModal = (
    mode: 'add' | 'edit',
    branch: SharedBranchSummary,
    member?: SharedBranchMemberRecord,
  ) => {
    setSbError(null);
    if (mode === 'edit' && member) {
      setSbFirstName(member.firstName || '');
      setSbLastName(member.lastName || '');
      setSbGender(member.gender || 'unspecified');
      setSbIsLiving(member.isLiving !== false);
      setSbRelType(member.relationshipType || 'relative');
      setSbConfidence(member.relationshipConfidence || 'confirmed');
      setSbOriginName(member.originPlaceName || '');
      setSbOriginCountry(member.originPlaceCountry || '');
      setSbNotes(member.notes || '');
    } else {
      setSbFirstName('');
      setSbLastName('');
      setSbGender('unspecified');
      setSbIsLiving(true);
      setSbRelType('relative');
      setSbConfidence('confirmed');
      setSbOriginName('');
      setSbOriginCountry('');
      setSbNotes('');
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
          relationshipType: sbRelType,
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
          relationshipType: sbRelType,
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

  // Load Tree, Members, Places, Stories & Shared Branches
  const loadFamilyData = async (): Promise<FamilyTreeGraph | null> => {
    if (!currentUser?.uid) return null;
    setLoading(true);
    try {
      const [tData, lData, sData, pData, sbData, gChildren, cfChildren, clChildren] = await Promise.all([
        getUserFamilyTreeFs(currentUser.uid),
        getUserFamilyFs(currentUser.uid),
        getFamilyStoriesFs(currentUser.uid).catch(() => [] as FamilyStorySummary[]),
        getUserPlacesFs(currentUser.uid).catch(() => [] as PlaceWithConnection[]),
        getBranchesSharedWithMeFs(currentUser.uid).catch(() => [] as SharedBranchSummary[]),
        listGuardianChildProfilesFs(currentUser.uid).catch(() => [] as ChildProfileRecord[]),
        listCloseFamilyChildProfilesFs(currentUser.uid).catch(() => [] as ChildProfileRecord[]),
        listMyClaimedChildProfilesFs(currentUser.uid).catch(() => [] as ChildProfileRecord[]),
      ]);
      setTreeData(tData);
      setMembers(lData);
      setStories(sData);
      setPlaces(pData);
      setSharedBranches(sbData);
      setGuardianChildren(gChildren);
      setCloseFamilyChildren(cfChildren);
      setClaimedChildren(clChildren);
      return tData;
    } catch (err) {
      console.error('Failed to load family data:', err);
      setErrorMsg('Failed to load family connections.');
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFamilyData();
  }, [currentUser?.uid]);

  useEffect(() => {
    const onSynced = () => {
      void loadFamilyData();
      void refreshOverview();
    };
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSynced);
    return () => window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSynced);
  }, [currentUser?.uid]);

  // Keep places & stories context fresh when returning to overview or adding places elsewhere
  useEffect(() => {
    if (!currentUser?.uid || subView !== 'overview') return;
    let cancelled = false;
    Promise.all([
      getFamilyStoriesFs(currentUser.uid).catch(() => null),
      getUserPlacesFs(currentUser.uid).catch(() => null),
    ]).then(([sData, pData]) => {
      if (cancelled) return;
      if (sData) setStories(sData);
      if (pData) setPlaces(pData);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, subView, userOverview?.stats.placesCount]);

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

  const isMemberExtended = (m: FamilyMemberWithPerson): boolean =>
    Boolean(m.isExtended || getRelationshipGenerationDelta(m.relationshipType) === null);

  const spouses = members.filter(
    (m) =>
      !isMemberExtended(m) &&
      getMemberGen(m) === 0 &&
      (m.anchorRelationshipType || m.relationshipType) === 'spouse' &&
      (!m.anchorPersonNumericId || m.anchorPersonNumericId === 0),
  );
  const spouseIds = new Set(spouses.map((m) => m.personId));

  // Own parents, siblings, and children (strictly anchored to You / spouse / parents, never nieces/nephews/aunts/cousins)
  const ownParents = members.filter(
    (m) => !isMemberExtended(m) && (!m.anchorPersonNumericId || m.anchorPersonNumericId === 0) && m.relationshipType === 'parent',
  );
  const ownParentIds = new Set(ownParents.map((m) => m.personId));
  const ownSiblings = members.filter((m) => {
    if (isMemberExtended(m) || getMemberGen(m) !== 0) return false;
    const anchorId = m.anchorPersonNumericId || 0;
    const coAnchorId = m.coAnchorPersonNumericId || 0;
    const anchorRel = m.anchorRelationshipType || m.relationshipType;
    if (anchorId === 0) return anchorRel === 'sibling';
    return anchorRel === 'child' && (ownParentIds.has(anchorId) || (coAnchorId > 0 && ownParentIds.has(coAnchorId)));
  });
  const ownChildren = members.filter(
    (m) =>
      !isMemberExtended(m) &&
      (!m.anchorPersonNumericId || m.anchorPersonNumericId === 0) &&
      (m.anchorRelationshipType || m.relationshipType) === 'child',
  );
  const spouseAndOwnChildren = members.filter((m) => {
    if (isMemberExtended(m)) return false;
    const anchorId = m.anchorPersonNumericId || 0;
    const coAnchorId = m.coAnchorPersonNumericId || 0;
    const anchorRel = m.anchorRelationshipType || m.relationshipType;
    return (
      anchorRel === 'child' &&
      (anchorId === 0 || spouseIds.has(anchorId) || (coAnchorId > 0 && spouseIds.has(coAnchorId)))
    );
  });

  // Generation 0 peers for All Connections & List View (includes siblings + cousins/in-laws at gen 0)
  const siblings = members.filter(
    (m) => !isMemberExtended(m) && getMemberGen(m) === 0 && !spouseIds.has(m.personId),
  );
  const others = members.filter((m) => isMemberExtended(m));

  // Intelligent, zero-noise organic prompts: only build questions for actual missing branches, memories, or stories
  const availablePrompts = useMemo<OrganicFamilyPrompt[]>(() => {
    if (loading) return [];
    const dismissed = new Set(dismissedPromptIds);
    const candidates: OrganicFamilyPrompt[] = [];

    const pickVariant = <T,>(variants: T[], offset: number): T =>
      variants[(promptSeed + offset) % variants.length];

    const currentYear = new Date().getFullYear();

    const hasSpouseConnected = (personId: number) =>
      members.some(
        (m) =>
          m.anchorPersonNumericId === personId &&
          (m.anchorRelationshipType || m.relationshipType) === 'spouse',
      );

    const getKnownAge = (m: FamilyMemberWithPerson): number | null => {
      const parsedBirth = parseRecordDate(m.birthDate);
      if (!parsedBirth) return null;
      const endYear = parseRecordDate(m.deathDate)?.year ?? currentYear;
      return endYear - parsedBirth.year;
    };

    // Never assume an unmarried descendant/sibling without an adult birthdate is old enough for children
    const isAdultByTreeOrDates = (m: FamilyMemberWithPerson, minAge = 20): boolean => {
      const age = getKnownAge(m);
      if (age !== null) return age >= minAge;
      return hasSpouseConnected(m.personId);
    };

    const grandparents = members.filter(
      (m) => !isMemberExtended(m) && getMemberGen(m) === 2,
    );
    const grandparentsCount = grandparents.length;
    const greatGrandparentsCount = members.filter(
      (m) => !isMemberExtended(m) && getMemberGen(m) === 3,
    ).length;
    const grandchildrenCount = members.filter(
      (m) => !isMemberExtended(m) && getMemberGen(m) === -2,
    ).length;

    // 1. Parents (only if fewer than 2 parents are connected)
    if (ownParents.length === 0) {
      const variant = pickVariant(
        [
          {
            question: 'Who are the people who raised you?',
            helper: 'Start upward by adding your mother or father to anchor your roots.',
          },
          {
            question: 'Every family map starts at home. Who is your mother or father?',
            helper: 'Add one parent now — you can branch grandparents and siblings off them later.',
          },
        ],
        1,
      );
      candidates.push({
        id: 'missing-parents',
        kicker: 'Roots Clue · Parents',
        question: variant.question,
        helper: variant.helper,
        ctaLabel: 'Add Parent',
        onTrigger: () =>
          openAddModalFor(0, 'parent', {
            promptHint: 'Add your mother or father so your family tree can grow upward.',
          }),
      });
    } else if (ownParents.length === 1) {
      const existingParent = ownParents[0];
      const missingParentWord =
        existingParent.gender === 'female'
          ? 'father'
          : existingParent.gender === 'male'
          ? 'mother'
          : 'second parent';
      const defaultGender =
        existingParent.gender === 'female'
          ? 'male'
          : existingParent.gender === 'male'
          ? 'female'
          : undefined;
      candidates.push({
        id: 'missing-second-parent',
        kicker: 'Branch Check · Parents',
        question: `You’ve connected ${existingParent.firstName} — want to add your ${missingParentWord}?`,
        helper: 'Connecting both parents lets siblings and grandparents align cleanly.',
        ctaLabel: `Add ${missingParentWord.charAt(0).toUpperCase() + missingParentWord.slice(1)}`,
        onTrigger: () =>
          openAddModalFor(0, 'parent', {
            defaultGender,
            promptHint: `Add your ${missingParentWord} to complete your parents’ branch alongside ${existingParent.firstName}.`,
          }),
      });
    }

    // 2. Grandparents (only if no grandparents exist yet)
    if (grandparentsCount === 0) {
      if (ownParents.length > 0) {
        const anchorParent = ownParents[promptSeed % ownParents.length];
        const variant = pickVariant(
          [
            {
              question: `Which village was ${anchorParent.firstName}’s mother from?`,
              helper: `Connect ${anchorParent.firstName}’s mother to trace your family story one generation further back.`,
            },
            {
              question: `Who were ${anchorParent.firstName}’s parents?`,
              helper: 'Add a grandmother or grandfather along with their home village.',
            },
          ],
          2,
        );
        candidates.push({
          id: 'missing-grandparents',
          kicker: 'Generation +2 · Heritage Question',
          question: variant.question,
          helper: variant.helper,
          ctaLabel: 'Add Grandparent',
          onTrigger: () =>
            openAddModalFor(anchorParent.personId, 'parent', {
              defaultLiving: false,
              defaultGender: 'female',
              promptHint: `Which village or town was ${anchorParent.firstName}’s mother from? Record her home village below if she has passed, or switch to Living Relative above.`,
            }),
        });
      } else {
        const variant = pickVariant(
          [
            {
              question: 'Which village was your grandmother from?',
              helper: 'Capture your grandmother’s or grandfather’s home town before stories fade.',
            },
            {
              question: 'Time-travel one generation back: who were your grandparents?',
              helper: 'Remembering a grandmother or grandfather keeps your geographic roots alive.',
            },
          ],
          2,
        );
        candidates.push({
          id: 'missing-grandparents',
          kicker: 'Heritage Question · Grandparents',
          question: variant.question,
          helper: variant.helper,
          ctaLabel: 'Add Grandparent',
          onTrigger: () =>
            openAddModalFor(0, 'grandparent', {
              defaultLiving: false,
              defaultGender: 'female',
              promptHint:
                'Which village or town was your grandmother from? Record her home village and life dates below if she has passed, or switch to Living Relative above if she is living.',
            }),
        });
      }
    }

    // 3. Other side of the family (if 2+ parents exist and one parent has grandparents while the other doesn't)
    if (ownParents.length >= 2 && grandparentsCount > 0) {
      const parentHasOwnParents = (parentId: number) =>
        members.some(
          (m) =>
            m.anchorPersonNumericId === parentId &&
            (m.anchorRelationshipType || m.relationshipType) === 'parent',
        );
      const startedParent = ownParents.find((p) => parentHasOwnParents(p.personId));
      const missingSideParent = ownParents.find((p) => !parentHasOwnParents(p.personId));
      if (startedParent && missingSideParent) {
        candidates.push({
          id: `missing-parent-side-${missingSideParent.personId}`,
          kicker: 'Family Balance · Other Side',
          question: `You’ve started ${startedParent.firstName}’s side — want to add ${missingSideParent.firstName}’s parents next?`,
          helper: `Growing ${missingSideParent.firstName}’s branch brings both sides of your family story together.`,
          ctaLabel: `Add ${missingSideParent.firstName}’s Parent`,
          onTrigger: () =>
            openAddModalFor(missingSideParent.personId, 'parent', {
              defaultLiving: false,
              promptHint: `Add ${missingSideParent.firstName}’s mother or father to connect the other side of your grandparents.`,
            }),
        });
      }
    }

    // 4. Aunts & Uncles (only if parents exist and no aunts/uncles or parent siblings exist yet)
    if (ownParents.length > 0) {
      const hasAuntOrUncle = members.some((m) => {
        if (isMemberExtended(m)) return false;
        if (getMemberGen(m) === 1 && m.relationshipType !== 'parent') return true;
        return Boolean(
          m.anchorPersonNumericId &&
            ownParentIds.has(m.anchorPersonNumericId) &&
            (m.anchorRelationshipType || m.relationshipType) === 'sibling',
        );
      });
      if (!hasAuntOrUncle) {
        const targetParent = ownParents[promptSeed % ownParents.length];
        candidates.push({
          id: 'missing-aunts-uncles',
          kicker: 'Sideways Roots · Aunts & Uncles',
          question: `Did ${targetParent.firstName} have brothers or sisters?`,
          helper: 'Adding your parent’s siblings opens up aunts, uncles, and cousins on your tree.',
          ctaLabel: 'Add Aunt / Uncle',
          onTrigger: () =>
            openAddModalFor(targetParent.personId, 'sibling', {
              promptHint: `Add ${targetParent.firstName}’s brother or sister — GeoSmart will show them as your aunt or uncle.`,
            }),
        });
      }
    }

    // 5. Spouse / Partner (only if none connected yet)
    if (spouses.length === 0) {
      const variant = pickVariant(
        [
          {
            question: 'Who shares this chapter of life with you?',
            helper: 'Add your spouse or partner so shared children connect to both parents.',
          },
          {
            question: 'Got a partner in marriage or family life?',
            helper: 'Connect your wife, husband, or partner to your generation.',
          },
        ],
        3,
      );
      candidates.push({
        id: 'missing-spouse',
        kicker: 'Your Generation · Partner',
        question: variant.question,
        helper: variant.helper,
        ctaLabel: 'Add Spouse / Partner',
        onTrigger: () =>
          openAddModalFor(0, 'spouse', {
            promptHint: 'Add your spouse or partner so shared children link to both of you.',
          }),
      });
    }

    // 6. Children (only if user has no recorded children yet)
    if (spouseAndOwnChildren.length === 0) {
      const variant = pickVariant(
        [
          {
            question: 'Who carries your family story forward?',
            helper: 'Add a son or daughter to grow the next generation on your tree.',
          },
          {
            question: 'Have children in the family?',
            helper: 'Connect your children directly to you or alongside your spouse.',
          },
        ],
        4,
      );
      candidates.push({
        id: 'missing-children',
        kicker: 'Next Generation · Children',
        question: variant.question,
        helper: variant.helper,
        ctaLabel: 'Add Child',
        onTrigger: () =>
          openAddModalFor(0, 'child', {
            promptHint: 'Connect each child to you and, if applicable, your spouse or partner.',
          }),
      });
    }

    // 7. Siblings (only if user has no siblings connected yet)
    if (ownSiblings.length === 0) {
      const variant = pickVariant(
        [
          {
            question: 'Who did you share childhood stories with?',
            helper: 'Add a brother or sister so cousins, nieces, and nephews have a branch to grow from.',
          },
          {
            question: 'Do you have brothers or sisters?',
            helper: 'Adding a sibling opens up your own generation on the tree.',
          },
        ],
        5,
      );
      candidates.push({
        id: 'missing-siblings',
        kicker: 'Your Generation · Siblings',
        question: variant.question,
        helper: variant.helper,
        ctaLabel: 'Add Sibling',
        onTrigger: () =>
          openAddModalFor(0, 'sibling', {
            promptHint: 'Add your brother or sister at your generation level.',
          }),
      });
    }

    // 8. Second Parent Link (if user has 1 spouse and a child anchored only to one parent)
    if (spouses.length === 1 && spouseAndOwnChildren.length > 0) {
      const singleLinkedChild = spouseAndOwnChildren.find(
        (c) => !c.coAnchorPersonNumericId || c.coAnchorPersonNumericId === 0,
      );
      if (singleLinkedChild) {
        const partner = spouses[0];
        candidates.push({
          id: `link-second-parent-${singleLinkedChild.personId}`,
          kicker: 'Tree Connection · Co-Parenting',
          question: `Should ${singleLinkedChild.firstName} also be linked to ${partner.firstName}?`,
          helper: 'Connecting both parents places the child cleanly under your couple branch.',
          ctaLabel: 'Link Second Parent',
          onTrigger: () => openMemberDetail(singleLinkedChild.personId, true),
        });
      }
    }

    // 9. Nieces & Nephews (only for married or confirmed-adult siblings, if no nieces/nephews recorded yet)
    const adultSiblings = ownSiblings.filter((s) => isAdultByTreeOrDates(s, 20));
    if (adultSiblings.length > 0) {
      const hasNieceOrNephew = members.some(
        (m) => !isMemberExtended(m) && getMemberGen(m) === -1 && m.relationshipType !== 'child',
      );
      if (!hasNieceOrNephew) {
        const sibling = adultSiblings[promptSeed % adultSiblings.length];
        candidates.push({
          id: 'missing-nieces-nephews',
          kicker: 'Next Generation · Nieces & Nephews',
          question: `Does ${sibling.firstName} have any children?`,
          helper: `Connect ${sibling.firstName}’s son or daughter to grow your nieces and nephews branch.`,
          ctaLabel: `Add ${sibling.firstName}’s Child`,
          onTrigger: () =>
            openAddModalFor(sibling.personId, 'child', {
              promptHint: `Add ${sibling.firstName}’s child — GeoSmart will show them as your niece or nephew.`,
            }),
        });
      }
    }

    // 10. Grandchildren (only for married or confirmed-adult children, never minors or unmarried unknown-age children)
    const adultChildren = spouseAndOwnChildren.filter((c) => isAdultByTreeOrDates(c, 20));
    if (adultChildren.length > 0 && grandchildrenCount === 0) {
      const child = adultChildren[promptSeed % adultChildren.length];
      candidates.push({
        id: 'missing-grandchildren',
        kicker: 'Generation -2 · Grandchildren',
        question: `Does ${child.firstName} have children of their own?`,
        helper: 'Add a grandchild to extend your family tree two generations forward.',
        ctaLabel: 'Add Grandchild',
        onTrigger: () =>
          openAddModalFor(child.personId, 'child', {
            promptHint: `Add ${child.firstName}’s child to record your grandchild.`,
          }),
      });
    }

    // 11. Great-Grandparents (if grandparents exist and no great-grandparents exist yet)
    if (grandparentsCount > 0 && greatGrandparentsCount === 0) {
      const gp = grandparents[promptSeed % grandparents.length];
      candidates.push({
        id: 'missing-great-grandparents',
        kicker: 'Generation +3 · Deep Ancestors',
        question: `Do you know the name of ${gp.firstName}’s mother or father?`,
        helper: 'Go one step further back in history to preserve your great-grandparents.',
        ctaLabel: 'Add Great-Grandparent',
        onTrigger: () =>
          openAddModalFor(gp.personId, 'parent', {
            defaultLiving: false,
            promptHint: `Add ${gp.firstName}’s parent along with their home town or village.`,
          }),
      });
    }

    // 12. Heritage & Memory Prompts for Deceased Relatives (respecting Privacy Rules #2 & #3)
    const deceasedWithoutOrigin = members.find(
      (m) => !m.isLiving && !m.hasAccount && (!m.placeOfOrigin || !m.placeOfOrigin.name?.trim()),
    );
    if (deceasedWithoutOrigin) {
      candidates.push({
        id: `enrich-origin-${deceasedWithoutOrigin.personId}`,
        kicker: 'Roots Clue · Home Village',
        question: `What did the family call ${deceasedWithoutOrigin.firstName}’s home village or town?`,
        helper: `You remembered ${deceasedWithoutOrigin.firstName} in your tree — adding their origin place anchors their roots on the map.`,
        ctaLabel: `Add ${deceasedWithoutOrigin.firstName}’s Village`,
        onTrigger: () => openMemberDetail(deceasedWithoutOrigin.personId, true),
      });
    }

    const deceasedWithoutOtherNames = members.find(
      (m) => !m.isLiving && !m.hasAccount && !m.otherNames?.trim(),
    );
    if (deceasedWithoutOtherNames) {
      candidates.push({
        id: `enrich-names-${deceasedWithoutOtherNames.personId}`,
        kicker: 'Heritage Detail · Family Names',
        question: `Did ${deceasedWithoutOtherNames.firstName} have a maiden, praise, or hometown name?`,
        helper: 'Middle, maiden, and traditional names help future generations recognize branches.',
        ctaLabel: 'Add Other Names',
        onTrigger: () => openMemberDetail(deceasedWithoutOtherNames.personId, true),
      });
    }

    const deceasedWithoutDates = members.find(
      (m) => !m.isLiving && !m.hasAccount && !m.birthDate?.trim() && !m.deathDate?.trim(),
    );
    if (deceasedWithoutDates) {
      candidates.push({
        id: `enrich-dates-${deceasedWithoutDates.personId}`,
        kicker: 'Timeline Clue · Life Dates',
        question: `Do you remember roughly what year ${deceasedWithoutDates.firstName} was born or passed?`,
        helper: 'Even an approximate year helps keep family generations in order.',
        ctaLabel: 'Add Life Dates',
        onTrigger: () => openMemberDetail(deceasedWithoutDates.personId, true),
      });
    }

    const userOriginPlace = places.find(
      (p) => p.connectionType === 'origin' || p.connectionType === 'birthplace',
    );
    const migrationAncestor = userOriginPlace
      ? members.find(
          (m) =>
            !m.isLiving &&
            !m.hasAccount &&
            !m.notes?.trim() &&
            m.placeOfOrigin?.name?.trim() &&
            m.placeOfOrigin.name.trim().toLowerCase() !== userOriginPlace.name.trim().toLowerCase(),
        )
      : undefined;
    if (migrationAncestor && userOriginPlace) {
      candidates.push({
        id: `migration-story-${migrationAncestor.personId}`,
        kicker: 'Migration Story · Roots Journey',
        question: `How did your family journey from ${migrationAncestor.placeOfOrigin!.name} to ${userOriginPlace.name}?`,
        helper: `Save a short remembrance note on ${migrationAncestor.firstName}’s record about how the family moved.`,
        ctaLabel: 'Write Family Note',
        onTrigger: () => openMemberDetail(migrationAncestor.personId, true),
      });
    }

    // 13. Stories, Photos & Voice Notes (when no family stories are saved yet)
    if (stories.length === 0 && members.length > 0) {
      const storySubject =
        members.find((m) => !m.isLiving && getMemberGen(m) >= 1) ||
        members.find((m) => !m.isLiving) ||
        members[0];
      const variant = pickVariant(
        [
          {
            question: `What is one favorite memory, proverb, or tradition from ${storySubject.firstName}?`,
            helper: 'Save a voice memory or short video clip so future generations can hear it.',
          },
          {
            question: `Have a 30-second voice note or keepsake story about ${storySubject.firstName}’s hometown?`,
            helper: 'Family Stories keeps personal audio and video memories private to you until you share them.',
          },
        ],
        6,
      );
      candidates.push({
        id: 'add-first-story',
        kicker: 'Rich Memories · Family Stories',
        question: variant.question,
        helper: variant.helper,
        ctaLabel: 'Record Family Story',
        onTrigger: () => setSubView('stories'),
      });
    }

    // 14. Invite Living Placeholders (prioritize adults/elders/peers; never invite under-18 child profiles or young/unmarried children)
    const livingPlaceholder =
      members.find(
        (m) =>
          m.isLiving &&
          !m.hasAccount &&
          !m.isMinorChild &&
          !m.childProfileId &&
          !isUnder18Ymd(m.birthDate) &&
          (getMemberGen(m) >= 0 || isAdultByTreeOrDates(m, 18)) &&
          (getKnownAge(m) === null || getKnownAge(m)! >= 18),
      );
    if (livingPlaceholder) {
      candidates.push({
        id: `invite-living-${livingPlaceholder.personId}`,
        kicker: 'Private Collaboration · Invite',
        question: `${livingPlaceholder.firstName} is a placeholder right now — want to invite them?`,
        helper: 'Living relatives keep control of their own profile and can add their own roots and stories once they join.',
        ctaLabel: `Invite ${livingPlaceholder.firstName}`,
        onTrigger: () => openMemberDetail(livingPlaceholder.personId, false),
      });
    }

    // 15. Your Own Home Place (when user hasn't set an origin/birthplace in My Place)
    if (!userOriginPlace && onNavigateToPlaces) {
      candidates.push({
        id: 'missing-self-home-place',
        kicker: 'Your Roots · Home Place',
        question: 'Where is your family’s original home place?',
        helper: 'Add your primary origin village, town, or city in My Place to anchor your own profile.',
        ctaLabel: 'Add Home Place',
        onTrigger: () => onNavigateToPlaces(),
      });
    }

    // 16. Smart review: unconfirmed relationship waiting for verification
    const unconfirmedMember = members.find((m) => m.relationshipConfidence === 'unconfirmed');
    if (unconfirmedMember) {
      candidates.push({
        id: `verify-link-${unconfirmedMember.personId}`,
        kicker: 'Quick Check · Unconfirmed Link',
        question: `Ready to confirm ${unconfirmedMember.firstName}’s place in your tree?`,
        helper: `${unconfirmedMember.firstName} is currently marked Unconfirmed. Review or confirm when you’re sure.`,
        ctaLabel: 'Review Link',
        onTrigger: () => openMemberDetail(unconfirmedMember.personId, false),
      });
    }

    return candidates.filter((item) => !dismissed.has(item.id));
  }, [
    loading,
    dismissedPromptIds,
    promptSeed,
    members,
    stories,
    places,
    ownParents,
    ownParentIds,
    spouses,
    spouseAndOwnChildren,
    ownSiblings,
    treeData,
    onNavigateToPlaces,
  ]);

  useEffect(() => {
    if (loading || availablePrompts.length === 0) {
      if (activePromptId !== null) setActivePromptId(null);
      return;
    }
    if (!activePromptId || !availablePrompts.some((p) => p.id === activePromptId)) {
      const randomIdx = Math.floor(Math.random() * availablePrompts.length);
      setActivePromptId(availablePrompts[randomIdx].id);
    }
  }, [loading, availablePrompts, activePromptId]);

  const activePrompt = availablePrompts.find((p) => p.id === activePromptId) || null;

  const handleShufflePrompt = () => {
    if (availablePrompts.length <= 1) return;
    const pool = availablePrompts.filter((p) => p.id !== activePromptId);
    const next = pool[Math.floor(Math.random() * pool.length)];
    setPromptSeed((s) => s + 1);
    setActivePromptId(next.id);
  };

  const handleSkipPrompt = () => {
    if (!activePrompt) return;
    setDismissedPromptIds((prev) => [...prev, activePrompt.id]);
    setPromptSeed((s) => s + 1);
  };

  const ancestorGenerations = Array.from(
    new Set<number>(members.filter((m) => !isMemberExtended(m) && getMemberGen(m) > 0).map(getMemberGen)),
  ).sort((a, b) => b - a);
  const descendantGenerations = Array.from(
    new Set<number>(members.filter((m) => !isMemberExtended(m) && getMemberGen(m) < 0).map(getMemberGen)),
  ).sort((a, b) => b - a);

  const visibleOverviewMembers = (() => {
    switch (familyOverviewView) {
      case 'spouse':
        return spouses;
      case 'spouse_children':
        return [...spouses, ...spouseAndOwnChildren];
      case 'children':
        return ownChildren;
      case 'parents_siblings':
        return [...ownParents, ...ownSiblings];
      case 'siblings':
        return ownSiblings;
      case 'ancestors':
        return members.filter((m) => !isMemberExtended(m) && getMemberGen(m) > 0);
      case 'descendants':
        return members.filter((m) => !isMemberExtended(m) && getMemberGen(m) < 0);
      case 'extended':
        return others;
      case 'all':
      default:
        return members;
    }
  })();

  const getDynamicTierHeading = (gen: number, tierMembers: FamilyMemberWithPerson[]): string => {
    if (gen === 1 && tierMembers.some((m) => m.relationshipType !== 'parent')) {
      return 'Generation +1 · Parents, Aunts & Uncles';
    }
    if (gen === -1 && tierMembers.some((m) => m.relationshipType !== 'child')) {
      return 'Generation -1 · Children, Nieces & Nephews';
    }
    return `Generation ${gen > 0 ? `+${gen}` : gen} · ${getGenerationTitle(gen)}`;
  };

  const familyOverviewHierarchy: FamilyOverviewHierarchyTier[] = (() => {
    const selfTier = (label: string, tierMembers: FamilyMemberWithPerson[] = []): FamilyOverviewHierarchyTier => ({
      label,
      members: tierMembers,
      includeSelf: true,
    });
    const tier = (label: string, tierMembers: FamilyMemberWithPerson[]): FamilyOverviewHierarchyTier => ({
      label,
      members: tierMembers,
    });

    switch (familyOverviewView) {
      case 'spouse':
        return [selfTier('You and your spouse / partner', spouses)];
      case 'spouse_children':
        return [
          selfTier('You and your spouse / partner', spouses),
          {
            ...tier('Children connected to you or your partner', spouseAndOwnChildren),
            note: 'Includes children connected directly to you or your spouse / partner.',
          },
        ];
      case 'children':
        return [selfTier('You', []), tier('Your children', ownChildren)];
      case 'parents_siblings':
        return [
          tier('Generation +1 · Parents', ownParents),
          selfTier('Your generation · You and siblings', ownSiblings),
        ];
      case 'siblings':
        return [selfTier('You and your siblings', ownSiblings)];
      case 'ancestors': {
        const tiersToRender =
          ancestorGenerations.length > 0
            ? ancestorGenerations.map((gen) => {
                const tierMembers = members.filter((m) => !isMemberExtended(m) && getMemberGen(m) === gen);
                return tier(getDynamicTierHeading(gen, tierMembers), tierMembers);
              })
            : [
                tier('Generation +2 · Grandparents', []),
                tier('Generation +1 · Parents', []),
              ];
        return [...tiersToRender, selfTier('You', [])];
      }
      case 'descendants': {
        const tiersToRender =
          descendantGenerations.length > 0
            ? descendantGenerations.map((gen) => {
                const tierMembers = members.filter((m) => !isMemberExtended(m) && getMemberGen(m) === gen);
                return tier(getDynamicTierHeading(gen, tierMembers), tierMembers);
              })
            : [
                tier('Generation -1 · Children', []),
                tier('Generation -2 · Grandchildren', []),
              ];
        return [selfTier('You', []), ...tiersToRender];
      }
      case 'extended':
        return [
          selfTier('You', []),
          {
            ...tier('Extended family · generation unspecified', others),
            connectsToPrevious: false,
            note: 'These connections are recorded relative to you, but their exact generation is not specified.',
          },
        ];
      case 'all':
        return [];
    }
  })();

  const connectionsCount = members.length;
  const generationsCount =
    treeData?.summary?.generationsCount ||
    (members.length === 0
      ? 1
      : members.some((m) => m.relationshipType === 'grandparent') &&
        members.some((m) => m.relationshipType === 'child')
      ? 3
      : members.some(
          (m) =>
            m.relationshipType === 'grandparent' ||
            m.relationshipType === 'child' ||
            m.relationshipType === 'parent'
        )
      ? 2
      : 1);

  const renderOverviewMember = (member: FamilyMemberWithPerson) => (
    <div key={member.relationshipId} className="w-full">
      <MemberCard
        member={member}
        onSelect={() => {
          const matched = treeData?.nodes.find((node) => node.personId === member.personId);
          if (matched) setSelectedNode(matched);
        }}
        onRemove={(id, name) => setDisconnectTarget({ id, name })}
      />
    </div>
  );

  const renderSelfAnchor = () => (
    <button
      type="button"
      disabled={!treeData}
      onClick={() => treeData && setSelectedNode(treeData.self)}
      className="flex min-h-[5.5rem] w-full items-center gap-3 rounded-xl border border-sky-300 bg-gradient-to-r from-[#05224C] to-[#083068] p-4 text-left text-white shadow-xs transition hover:brightness-110 disabled:cursor-default"
    >
      <UserAvatar
        firstName={treeData?.self.firstName}
        lastName={treeData?.self.lastName}
        avatarUrl={treeData?.self.avatarUrl}
        avatarStyle={treeData?.self.avatarStyle}
        size="md"
        fallbackClassName="bg-white text-[#05224C]"
      />
      <span className="min-w-0">
        <span className="block text-sm font-bold">{treeData ? `${treeData.self.firstName} ${treeData.self.lastName}` : 'You'}</span>
        <span className="mt-0.5 block text-xs text-sky-200">Family anchor</span>
      </span>
    </button>
  );

  const renderHierarchyTier = (tier: FamilyOverviewHierarchyTier, index: number) => {
    const itemCount = tier.members.length + (tier.includeSelf ? 1 : 0);
    const cardsLayout = itemCount === 1
      ? 'mx-auto grid w-full max-w-sm grid-cols-1 gap-3'
      : itemCount === 2
        ? 'mx-auto grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2'
        : 'grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3';

    return (
      <React.Fragment key={`${tier.label}-${index}`}>
        {index > 0 && tier.connectsToPrevious !== false && (
          <div aria-hidden="true" className="mx-auto h-7 w-px bg-slate-300" />
        )}
        <section aria-label={tier.label} className="space-y-2">
          <h3 className="text-center text-[11px] font-bold uppercase tracking-wider text-slate-600">{tier.label}</h3>
          {tier.note && <p className="mx-auto max-w-2xl text-center text-xs leading-relaxed text-slate-500">{tier.note}</p>}
          {itemCount > 0 ? (
            <div className={cardsLayout}>
              {tier.includeSelf && <div className="w-full">{renderSelfAnchor()}</div>}
              {tier.members.map(renderOverviewMember)}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-center text-xs text-slate-500">
              No connections are recorded at this generation.
            </p>
          )}
        </section>
      </React.Fragment>
    );
  };

  const invitesHeaderButton = (
    <button
      type="button"
      onClick={openInvitations}
      aria-label={
        pendingCount > 0
          ? `${t('family.invitations')} (${pendingCount} pending)`
          : t('family.invitations')
      }
      className="relative inline-flex min-h-11 min-w-11 sm:min-h-10 sm:min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-2.5 sm:px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
    >
      <Mail className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0 text-sky-600" aria-hidden="true" />
      <span className="hidden sm:inline">{t('subnav.invitationsShort')}</span>
      {pendingCount > 0 ? (
        <span className="sm:hidden absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#05224C] px-1 text-[10px] font-bold leading-none text-white tabular-nums">
          {pendingCount > 9 ? '9+' : pendingCount}
        </span>
      ) : alertsEnabled && hasUnreadActivity ? (
        <span
          aria-hidden="true"
          className="sm:hidden absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white"
        />
      ) : null}
      <span className="hidden sm:inline-flex">
        <InvitationBadge pendingCount={pendingCount} showActivity={alertsEnabled && hasUnreadActivity} />
      </span>
    </button>
  );

  const activePeopleMode: 'overview' | 'tree' | 'lineage' | 'common_traits' =
    subView === 'tree' ? familyDisplayMode : 'overview';

  const selectPeopleMode = (mode: 'overview' | 'tree' | 'lineage' | 'common_traits') => {
    if (mode === 'overview') {
      setSubView('overview');
      return;
    }
    setFamilyDisplayMode(mode);
    setSubView('tree');
  };

  return (
    <>
      {subView === 'groups' || subView === 'events' ? (
        <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">{t('app.loadingView')}</div>}>
          <FamilyGatherView
            mode={subView === 'events' ? 'events' : 'groups'}
            onModeChange={(nextMode) => setSubView(nextMode)}
            headerAction={invitesHeaderButton}
          />
        </Suspense>
      ) : subView === 'stories' ? (
        <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">{t('app.loadingView')}</div>}>
          <FamilyStoriesView members={members} headerAction={invitesHeaderButton} />
        </Suspense>
      ) : subView === 'wall' ? (
        <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">{t('app.loadingView')}</div>}>
          <FamilyWallView headerAction={invitesHeaderButton} />
        </Suspense>
      ) : (
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 sm:py-8 space-y-3 sm:space-y-6">
          {/* Notifications */}
          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {subView === 'invitations' ? null : (
            <>
              {/* Unified Family Tree Header */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex items-center justify-between gap-2 sm:block">
                  <div className="space-y-0.5 sm:space-y-1 min-w-0">
                    <h1 className="text-xl sm:text-3xl font-bold text-[#05224C] tracking-tight">
                      {t('family.title')}
                    </h1>
                    <p className="hidden sm:block text-sm text-slate-500">
                      {t('family.subtitle')}
                    </p>
                    <p className="text-xs font-medium text-slate-500 tabular-nums">
                      {connectionsCount} {connectionsCount === 1 ? 'connection' : 'connections'} · {generationsCount} {generationsCount === 1 ? 'generation' : 'generations'}
                    </p>
                  </div>

                  {/* Mobile header actions: compact Invites icon + Add + tree options menu when viewing Tree or Lineage */}
                  <div className="flex sm:hidden items-center gap-1.5 shrink-0">
                    {invitesHeaderButton}
                    <button
                      type="button"
                      onClick={() => openAddModalFor(0, 'parent')}
                      className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap px-3 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold transition shadow-xs"
                    >
                      <Plus className="w-4 h-4" />
                      <span>{t('family.addShort')}</span>
                    </button>
                    {(activePeopleMode === 'tree' || activePeopleMode === 'lineage') && (
                      <OverflowMenu
                        label="Family tree options"
                        items={[
                          {
                            id: 'toggle-color-by-trait',
                            label: colorByTrait ? 'Turn off colour by trait' : 'Colour by trait',
                            icon: <Palette className="w-4 h-4" />,
                            active: colorByTrait,
                            onClick: () => handleToggleColorByTrait(!colorByTrait),
                          },
                          ...(activePeopleMode === 'tree'
                            ? [
                                {
                                  id: 'search-tree',
                                  label: mobileSearchOpen ? 'Hide search' : 'Search relatives',
                                  icon: <Search className="w-4 h-4" />,
                                  dividerBefore: true,
                                  onClick: () => setMobileSearchOpen((open) => !open),
                                },
                                {
                                  id: 'toggle-density',
                                  label: cardDensity === 'compact' ? 'Use comfortable cards' : 'Use compact cards',
                                  icon: <SlidersHorizontal className="w-4 h-4" />,
                                  onClick: () =>
                                    setCardDensity((current) => (current === 'compact' ? 'comfortable' : 'compact')),
                                },
                                {
                                  id: 'fit-tree',
                                  label: 'Fit tree to screen',
                                  icon: <Maximize2 className="w-4 h-4" />,
                                  onClick: () => setFitTrigger((n) => n + 1),
                                },
                              ]
                            : []),
                        ]}
                      />
                    )}
                  </div>
                </div>

                {/* Desktop header actions */}
                <div className="hidden sm:flex flex-wrap items-center gap-2.5 shrink-0">
                  {invitesHeaderButton}
                  {!isCurrentUserMinor && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChild(null);
                        setShowChildModal(true);
                      }}
                      className="inline-flex min-h-10 items-center space-x-1.5 whitespace-nowrap px-3 py-2 rounded-xl bg-white border border-sky-300 hover:bg-sky-50 text-[#05224C] text-xs font-semibold transition shadow-xs"
                    >
                      <Shield className="w-3.5 h-3.5 text-sky-700" />
                      <span>Child Profile (&lt;18)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openAddModalFor(0, 'parent')}
                    className="inline-flex min-h-10 items-center space-x-1.5 whitespace-nowrap px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold transition shadow-xs"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{t('family.addRelative')}</span>
                  </button>
                </div>
              </div>

              {/* Mobile: calm 1-row underline mode tabs */}
              <div
                role="tablist"
                aria-label="Family tree views"
                className="flex items-stretch justify-between border-b border-slate-200 sm:hidden"
              >
                {(
                  [
                    { id: 'overview', label: 'Overview' },
                    { id: 'tree', label: 'Tree' },
                    { id: 'lineage', label: 'Lineage' },
                    { id: 'common_traits', label: 'Traits' },
                  ] as const
                ).map((modeTab) => {
                  const selected = activePeopleMode === modeTab.id;
                  return (
                    <button
                      key={modeTab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => selectPeopleMode(modeTab.id)}
                      className={`inline-flex min-h-11 flex-1 items-center justify-center whitespace-nowrap border-b-2 px-1 text-xs transition ${
                        selected
                          ? 'border-[#05224C] font-semibold text-[#05224C]'
                          : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {modeTab.label}
                    </button>
                  );
                })}
              </div>

              {/* Desktop: segmented mode switcher */}
              <div className="hidden sm:flex sm:items-center sm:justify-between sm:gap-2">
                <div
                  role="tablist"
                  aria-label="Family tree views"
                  className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-100 p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePeopleMode === 'overview'}
                    onClick={() => selectPeopleMode('overview')}
                    className={`flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ${
                      activePeopleMode === 'overview'
                        ? 'bg-white text-[#05224C] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>Overview</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePeopleMode === 'tree'}
                    onClick={() => selectPeopleMode('tree')}
                    className={`flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ${
                      activePeopleMode === 'tree'
                        ? 'bg-white text-[#05224C] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <GitFork className="w-3.5 h-3.5 shrink-0" />
                    <span>Tree</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePeopleMode === 'lineage'}
                    onClick={() => selectPeopleMode('lineage')}
                    className={`flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ${
                      activePeopleMode === 'lineage'
                        ? 'bg-white text-[#05224C] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <GitBranch className="w-3.5 h-3.5 shrink-0" />
                    <span>Lineage</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activePeopleMode === 'common_traits'}
                    onClick={() => selectPeopleMode('common_traits')}
                    className={`flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition ${
                      activePeopleMode === 'common_traits'
                        ? 'bg-white text-[#05224C] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Common traits</span>
                  </button>
                </div>

                {activePeopleMode === 'lineage' && (
                  <button
                    type="button"
                    aria-pressed={colorByTrait}
                    onClick={() => handleToggleColorByTrait(!colorByTrait)}
                    className={`inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition ${
                      colorByTrait
                        ? 'border-[#05224C] bg-[#05224C] text-white shadow-xs'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Palette className="w-3.5 h-3.5" />
                    <span>{colorByTrait ? 'Colour by trait: On' : 'Colour by trait'}</span>
                  </button>
                )}
              </div>

              {subView === 'tree' ? (
                <div className="space-y-3 sm:space-y-5">
                  {treeData && colorByTrait && familyDisplayMode !== 'common_traits' && (
                    <TreeTraitLegend
                      tree={treeData}
                      activeCategory={activeTraitCategory}
                      onSelectCategory={handleSelectLegendCategory}
                      spotlightLabel={spotlightTrait?.label || null}
                      onClearSpotlight={() => setSpotlightTrait(null)}
                    />
                  )}

                  {loading ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-16 text-center space-y-3 shadow-xs">
                      <div className="w-8 h-8 rounded-full border-2 border-[#05224C] border-t-transparent animate-spin mx-auto"></div>
                      <p className="text-xs font-medium text-slate-500">Generating multi-generational family tree...</p>
                    </div>
                  ) : treeData && familyDisplayMode === 'common_traits' ? (
                    <CommonTraitsView
                      tree={treeData}
                      onSelectNode={(node) => setSelectedNode(node)}
                      onHighlightTraitOnTree={handleHighlightCommonTraitOnTree}
                      onReturnToTree={() => {
                        setColorByTrait(true);
                        setFamilyDisplayMode('tree');
                      }}
                    />
                  ) : treeData ? (
                    <Suspense
                      fallback={
                        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-2 shadow-xs">
                          <div className="w-7 h-7 rounded-full border-2 border-[#05224C] border-t-transparent animate-spin mx-auto"></div>
                          <p className="text-xs font-medium text-slate-500">{t('app.loadingView')}</p>
                        </div>
                      }
                    >
                      <FamilyTreeCanvas
                        tree={treeData}
                        layoutStyle={familyDisplayMode === 'lineage' ? 'hierarchy' : 'canvas'}
                        density={cardDensity}
                        onDensityChange={setCardDensity}
                        colorByTrait={colorByTrait}
                        onColorByTraitChange={handleToggleColorByTrait}
                        activeTraitCategory={activeTraitCategory}
                        spotlightPersonIds={spotlightTrait?.personIds || null}
                        mobileSearchOpen={mobileSearchOpen}
                        onMobileSearchOpenChange={setMobileSearchOpen}
                        fitTrigger={fitTrigger}
                        onSelectNode={(node) => setSelectedNode(node)}
                      />
                    </Suspense>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-4 sm:space-y-6">

          {/* Kinship Discovery Banner */}
          <KinshipDiscoveryBanner idToken={idToken} onClaimed={async () => {
            await loadFamilyData();
            await refreshInvitationNotifications();
          }} />

          {/* Intelligent Single-Card Organic Discovery Prompt */}
          {!loading && activePrompt && (
            <section
              aria-label="Family discovery prompt"
              className="rounded-2xl border border-sky-200/90 bg-gradient-to-br from-sky-50/80 via-white to-amber-50/40 p-4 sm:p-5 shadow-xs transition-opacity duration-200"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-[#05224C] text-white shadow-xs">
                    <Compass className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-sky-800">
                      <span>{activePrompt.kicker}</span>
                      <button
                        type="button"
                        onClick={handleSkipPrompt}
                        aria-label="Skip this prompt"
                        title="Skip for now"
                        className="sm:hidden inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <h2 className="text-sm sm:text-base font-bold text-[#05224C] leading-snug">
                      {activePrompt.question}
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {activePrompt.helper}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 sm:shrink-0 sm:pl-4">
                  <button
                    type="button"
                    onClick={activePrompt.onTrigger}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#05224C] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#07306b] whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span>{activePrompt.ctaLabel}</span>
                  </button>

                  {availablePrompts.length > 1 && (
                    <button
                      type="button"
                      onClick={handleShufflePrompt}
                      className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-[#05224C] hover:underline whitespace-nowrap px-1"
                      title="Show a different question"
                    >
                      <Shuffle className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                      <span>Another</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleSkipPrompt}
                    aria-label="Skip this prompt"
                    title="Skip for now"
                    className="hidden sm:inline-flex min-h-10 min-w-10 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </section>
          )}

          {/* Family Connections / Relatives by Generation */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-8 space-y-5 sm:space-y-6">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">{t('family.connectionsHeading')}</h2>
                <p className="hidden sm:block text-xs text-slate-500">
                  {t('family.connectionsSubheading')}
                </p>
              </div>
              <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
                <label className="flex-1 sm:flex-initial sm:min-w-64">
                  <span className="sr-only sm:not-sr-only sm:mb-1 sm:block sm:text-xs sm:font-semibold sm:text-slate-600">{t('family.viewSelectLabel')}</span>
                  <select
                    aria-label={t('family.viewSelectLabel')}
                    value={familyOverviewView}
                    onChange={(event) => setFamilyOverviewView(event.target.value as FamilyOverviewView)}
                    className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 shadow-xs focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                  >
                    {familyOverviewViews.map((view) => (
                      <option key={view.id} value={view.id}>{view.label}</option>
                    ))}
                  </select>
                </label>
                <span aria-live="polite" className="shrink-0 text-xs font-medium text-slate-500 sm:self-end sm:pb-2.5 tabular-nums">
                  {familyOverviewView === 'all'
                    ? `${connectionsCount} ${connectionsCount === 1 ? 'connection' : 'connections'}`
                    : `${visibleOverviewMembers.length} of ${connectionsCount}`}
                </span>
              </div>
            </div>

            {loading ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-8 h-8 rounded-full border-2 border-[#05224C] border-t-transparent animate-spin mx-auto"></div>
                <p className="text-xs font-medium text-slate-500">{t('family.loading')}</p>
              </div>
            ) : members.length === 0 ? (
              <div className="py-12 text-center space-y-3">
                <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <Users className="w-6 h-6" />
                </div>
                <p className="text-sm font-medium text-slate-700">{t('family.emptyTitle')}</p>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  {t('family.emptyBody')}
                </p>
                <button
                  onClick={() => openAddModalFor(0, 'parent')}
                  className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-[#05224C] text-white text-xs font-semibold transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('family.emptyCta')}</span>
                </button>
              </div>
            ) : visibleOverviewMembers.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
                <p className="text-sm font-medium text-slate-700">No connections in this view yet</p>
                <p className="mt-1 text-xs text-slate-500">Choose another family view to see your other recorded connections.</p>
              </div>
            ) : familyOverviewView !== 'all' ? (
              <div className="mx-auto w-full max-w-5xl space-y-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-5">
                {familyOverviewHierarchy.map(renderHierarchyTier)}
              </div>
            ) : (
              <div className="space-y-6">
                {/* Dynamic Ancestor Tiers (+N ... +1) */}
                {ancestorGenerations.map((gen) => {
                  const tierMembers = members.filter((m) => !isMemberExtended(m) && getMemberGen(m) === gen);
                  return (
                    <div key={`overview-anc-${gen}`} className="space-y-2">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                        {getDynamicTierHeading(gen, tierMembers)}
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {tierMembers.map((m) => (
                          <MemberCard
                            key={m.relationshipId}
                            member={m}
                            onSelect={() => {
                              const matched = treeData?.nodes.find((n) => n.personId === m.personId);
                              if (matched) setSelectedNode(matched);
                            }}
                            onRemove={(id, name) => setDisconnectTarget({ id, name })}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}

                {/* You & Spouses & Siblings */}
                <div className="space-y-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                    You, Partner &amp; Peers
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {/* You Card */}
                    {treeData && (
                      <div
                        onClick={() => setSelectedNode(treeData.self)}
                        className="p-4 rounded-xl bg-gradient-to-r from-[#05224C] to-[#083068] text-white flex items-center justify-between cursor-pointer shadow-xs border border-sky-400/40"
                      >
                        <div className="flex items-center space-x-3">
                          <UserAvatar
                            firstName={treeData.self.firstName}
                            lastName={treeData.self.lastName}
                            avatarUrl={treeData.self.avatarUrl}
                            avatarStyle={treeData.self.avatarStyle}
                            size="md"
                            fallbackClassName="bg-white text-[#05224C]"
                          />
                          <div>
                            <h4 className="text-sm font-bold text-white">
                              {treeData.self.firstName} {treeData.self.lastName}
                            </h4>
                            <p className="text-xs text-sky-200">Self (Center Root)</p>
                          </div>
                        </div>
                      </div>
                    )}

                    {spouses.map((m) => (
                      <MemberCard
                        key={m.relationshipId}
                        member={m}
                        onSelect={() => {
                          const matched = treeData?.nodes.find((n) => n.personId === m.personId);
                          if (matched) setSelectedNode(matched);
                        }}
                        onRemove={(id, name) => setDisconnectTarget({ id, name })}
                      />
                    ))}

                    {siblings.map((m) => (
                      <MemberCard
                        key={m.relationshipId}
                        member={m}
                        onSelect={() => {
                          const matched = treeData?.nodes.find((n) => n.personId === m.personId);
                          if (matched) setSelectedNode(matched);
                        }}
                        onRemove={(id, name) => setDisconnectTarget({ id, name })}
                      />
                    ))}
                  </div>
                </div>

                {/* Dynamic Descendant Tiers (-1 ... -N) */}
                {descendantGenerations.map((gen) => {
                  const tierMembers = members.filter((m) => !isMemberExtended(m) && getMemberGen(m) === gen);
                  return (
                    <div key={`overview-desc-${gen}`} className="space-y-2">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                        {getDynamicTierHeading(gen, tierMembers)}
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {tierMembers.map((m) => (
                          <MemberCard
                            key={m.relationshipId}
                            member={m}
                            onSelect={() => {
                              const matched = treeData?.nodes.find((n) => n.personId === m.personId);
                              if (matched) setSelectedNode(matched);
                            }}
                            onRemove={(id, name) => setDisconnectTarget({ id, name })}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}

                {/* Extended Relatives */}
                {others.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                      Extended Relatives
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {others.map((m) => (
                        <MemberCard
                          key={m.relationshipId}
                          member={m}
                          onSelect={() => {
                            const matched = treeData?.nodes.find((n) => n.personId === m.personId);
                            if (matched) setSelectedNode(matched);
                          }}
                          onRemove={(id, name) => setDisconnectTarget({ id, name })}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Branches Shared With Me */}
          {sharedBranches.length > 0 && (
            <section aria-label="Branches shared with me" className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-8 space-y-5">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#05224C] flex items-center gap-2">
                    <Shield className="w-4 h-4 text-sky-700" />
                    <span>Branches Shared With Me ({sharedBranches.length})</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Each shared branch stays owned by one family member, who controls your View, Add, or Edit access.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {sharedBranches.map((branch) => {
                  const canAdd = branch.myPermission === 'add' || branch.myPermission === 'edit';
                  const canEdit = branch.myPermission === 'edit';
                  return (
                    <div key={branch.branchKey} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          <h3 className="text-sm font-bold text-[#05224C]">{branch.branchLabel}</h3>
                          <p className="text-xs text-slate-600">
                            Branch Owner: <span className="font-semibold text-slate-900">{branch.ownerName}</span> ·{' '}
                            Your Permission:{' '}
                            <span className="font-semibold text-[#05224C]">{formatPermissionLabel(branch.myPermission)}</span>
                          </p>
                          <p className="text-[11px] text-slate-500">{describePermissionLevel(branch.myPermission)}</p>
                        </div>
                        {canAdd && (
                          <button
                            type="button"
                            onClick={() => openSharedBranchModal('add', branch)}
                            className="min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition shadow-xs shrink-0"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Add Relative to Branch</span>
                          </button>
                        )}
                      </div>

                      {branch.members.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-slate-200 bg-white p-4 text-xs text-slate-500">
                          No relatives are recorded in this shared branch yet.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {branch.members.map((bm) => (
                            <div
                              key={bm.id}
                              className="rounded-xl border border-slate-200 bg-white p-3.5 flex items-start justify-between gap-2.5"
                            >
                              <div className="min-w-0 space-y-1">
                                <p className="text-sm font-bold text-slate-900 truncate">
                                  {bm.firstName} {bm.lastName}
                                </p>
                                <p className="text-xs text-slate-600 capitalize">
                                  {getDisplayRelationshipLabel({
                                    relationshipType: bm.relationshipType,
                                    gender: bm.gender,
                                  })}
                                  {' · '}
                                  {bm.isLiving ? 'Living' : 'In Memory'}
                                  {bm.relationshipConfidence === 'unconfirmed' ? ' · Unconfirmed' : ''}
                                </p>
                                {!bm.isLiving && (bm.originPlaceName || bm.originPlaceCountry) && (
                                  <p className="text-[11px] text-slate-500 truncate">
                                    {[bm.originPlaceName, bm.originPlaceCountry].filter(Boolean).join(', ')}
                                  </p>
                                )}
                                {!bm.isLiving && bm.notes && (
                                  <p className="text-[11px] text-slate-500 line-clamp-2">{bm.notes}</p>
                                )}
                              </div>
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={() => openSharedBranchModal('edit', branch, bm)}
                                  aria-label={`Edit ${bm.firstName}`}
                                  className="min-h-10 min-w-10 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1 shrink-0"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Edit</span>
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Under-18 Child Profiles & 18+ Handover Section */}
          {(!isCurrentUserMinor || guardianChildren.length > 0 || closeFamilyChildren.length > 0 || claimedChildren.length > 0) && (
            <section aria-label="Protected child profiles" className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-8 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-base font-bold text-[#05224C] flex items-center gap-2">
                    <Shield className="w-4 h-4 text-sky-700" />
                    <span>Protected Child Profiles (Under 18)</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Managed by a parent or guardian with limited fields, no messaging, no kin suggestions, and visible only to chosen close family until age 18 handover.
                  </p>
                </div>
                {!isCurrentUserMinor && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingChild(null);
                      setShowChildModal(true);
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#05224C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#07306b] shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Child Profile</span>
                  </button>
                )}
              </div>

              {claimedChildren.some((c) => !c.reviewCompletedAt) && (
                <div className="space-y-2.5">
                  {claimedChildren
                    .filter((c) => !c.reviewCompletedAt)
                    .map((child) => (
                      <div
                        key={child.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            firstName={child.firstName}
                            lastName={child.lastName}
                            avatarStyle={child.avatarStyle}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#05224C]">
                              Your childhood record ({child.firstName} {child.lastName}) was handed over to you
                            </p>
                            <p className="text-xs text-emerald-900">
                              Review every detail, update who can view it, or delete it permanently.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReviewingChild(child)}
                          className="min-h-11 shrink-0 rounded-xl bg-[#05224C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#07306b]"
                        >
                          Review Everything
                        </button>
                      </div>
                    ))}
                </div>
              )}

              {guardianChildren.length === 0 && closeFamilyChildren.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-600">
                  No protected child profiles yet. Guardians can create an under-18 profile with limited fields and pick which close family members may view it.
                </div>
              ) : (
                <div className="space-y-4">
                  {guardianChildren.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Managed by You ({guardianChildren.length})
                      </h3>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {guardianChildren.map((child) => {
                          const canHandover = isAtLeast18Ymd(child.birthDate);
                          return (
                            <div
                              key={child.id}
                              className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                            >
                              <div className="flex items-start gap-3">
                                <UserAvatar
                                  firstName={child.firstName}
                                  lastName={child.lastName}
                                  avatarStyle={child.avatarStyle}
                                  size="md"
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="text-sm font-bold text-slate-900 truncate">
                                      {child.firstName} {child.lastName}
                                    </p>
                                    <span className="rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900">
                                      Under-18 Record
                                    </span>
                                  </div>
                                  <p className="text-xs text-slate-600 capitalize">
                                    {child.relationshipToGuardian} · Born {child.birthDate}
                                  </p>
                                  {(child.originPlaceName || child.originPlaceCountry) && (
                                    <p className="text-[11px] text-slate-500 truncate">
                                      Roots: {[child.originPlaceName, child.originPlaceCountry].filter(Boolean).join(', ')}
                                    </p>
                                  )}
                                  <p className="text-[11px] text-slate-600">
                                    Close family viewers: <span className="font-semibold">{child.approvedCloseFamilyUids.length}</span>
                                  </p>
                                  <p className="text-[11px] text-slate-500 flex items-center gap-1">
                                    <Lock className="h-3 w-3 shrink-0" />
                                    <span>
                                      {canHandover
                                        ? 'Age 18 reached · Handover unlocked'
                                        : `18+ handover on ${formatEighteenthBirthdayFriendly(child.birthDate)}`}
                                    </span>
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingChild(child);
                                  setShowChildModal(true);
                                }}
                                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#05224C] hover:bg-slate-50"
                              >
                                {canHandover ? 'Manage / Prepare 18+ Handover' : 'Edit & Choose Viewers'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {closeFamilyChildren.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                        Shared With You as Close Family ({closeFamilyChildren.length})
                      </h3>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {closeFamilyChildren.map((child) => (
                          <div
                            key={child.id}
                            className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
                          >
                            <div className="flex items-start gap-3">
                              <UserAvatar
                                firstName={child.firstName}
                                lastName={child.lastName}
                                avatarStyle={child.avatarStyle}
                                size="md"
                              />
                              <div className="min-w-0 space-y-1">
                                <p className="text-sm font-bold text-slate-900 truncate">
                                  {child.firstName} {child.lastName}
                                </p>
                                <p className="text-xs text-slate-600">
                                  Managed by {child.guardianName} ({child.guardianRole})
                                </p>
                                {(child.originPlaceName || child.originPlaceCountry) && (
                                  <p className="text-[11px] text-slate-500 truncate">
                                    Roots: {[child.originPlaceName, child.originPlaceCountry].filter(Boolean).join(', ')}
                                  </p>
                                )}
                                <p className="text-[11px] text-sky-800 font-medium">
                                  Close-family read-only · No messaging or kin suggestions
                                </p>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Family Member Detail Drawer / Modal */}
      {selectedNode && (
        <Suspense fallback={null}>
          <FamilyMemberDetailModal
            key={selectedNode.personId}
            node={selectedNode}
            initialEditOpen={selectedNodeEditMode}
            onClose={() => {
              setSelectedNode(null);
              setSelectedNodeEditMode(false);
            }}
            idToken={idToken}
            existingMembers={members}
            onAddRelativeFor={(anchorId, relType) => openAddModalFor(anchorId, relType || 'parent')}
            onSelectPerson={(personId) => openMemberDetail(personId)}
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
            onSuccess={async () => {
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
      {sharedBranchModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="bg-[#05224C] px-6 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">
                  {sharedBranchModal.mode === 'add' ? 'Add Relative to Shared Branch' : 'Edit Shared Branch Relative'}
                </h3>
                <p className="text-xs text-sky-200">
                  {sharedBranchModal.branch.branchLabel} · Owner: {sharedBranchModal.branch.ownerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSharedBranchModal(null)}
                aria-label="Close shared branch form"
                className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSharedBranchMember} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {sharedBranchModal.mode === 'add' && (
                <div>
                  <span className="mb-1.5 block text-xs font-semibold uppercase text-slate-700">Relative Status</span>
                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setSbIsLiving(true)}
                      className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                        sbIsLiving ? 'bg-white text-[#05224C] shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Living Relative
                    </button>
                    <button
                      type="button"
                      onClick={() => setSbIsLiving(false)}
                      className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                        !sbIsLiving ? 'bg-white text-[#05224C] shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      Deceased (In Memory)
                    </button>
                  </div>
                </div>
              )}

              {!(sharedBranchModal.mode === 'edit' && sharedBranchModal.member?.linkedUid) && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">First Name *</label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={sbFirstName}
                      onChange={(e) => setSbFirstName(e.target.value)}
                      className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Last Name</label>
                    <input
                      type="text"
                      maxLength={80}
                      value={sbLastName}
                      onChange={(e) => setSbLastName(e.target.value)}
                      placeholder={sbIsLiving ? 'Stored as initial' : 'Last name'}
                      className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!(sharedBranchModal.mode === 'edit' && sharedBranchModal.member?.linkedUid) && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Gender</label>
                    <select
                      value={sbGender}
                      onChange={(e) => setSbGender(e.target.value)}
                      className="w-full min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {familyGenderOptions.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Relationship to Branch Owner</label>
                  <select
                    value={sbRelType}
                    onChange={(e) => setSbRelType(e.target.value as RelationshipType)}
                    className="w-full min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    {getRelationshipOptions(sbGender).map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold uppercase text-slate-700">Relationship Status</span>
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setSbConfidence('confirmed')}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      sbConfidence === 'confirmed' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                    }`}
                  >
                    Confirmed
                  </button>
                  <button
                    type="button"
                    onClick={() => setSbConfidence('unconfirmed')}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      sbConfidence === 'unconfirmed' ? 'bg-amber-600 text-white' : 'text-slate-600'
                    }`}
                  >
                    Unconfirmed
                  </button>
                </div>
              </div>

              {!sbIsLiving && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Origin Village / Town</label>
                      <input
                        type="text"
                        maxLength={120}
                        value={sbOriginName}
                        onChange={(e) => setSbOriginName(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Origin Country</label>
                      <input
                        type="text"
                        maxLength={100}
                        value={sbOriginCountry}
                        onChange={(e) => setSbOriginCountry(e.target.value)}
                        className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Notes</label>
                    <textarea
                      rows={2}
                      maxLength={600}
                      value={sbNotes}
                      onChange={(e) => setSbNotes(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white resize-none"
                    />
                  </div>
                </div>
              )}

              {sbError && <p className="text-xs text-red-600">{sbError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSharedBranchModal(null)}
                  className="min-h-11 px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sbSaving}
                  className="min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {sbSaving ? 'Saving...' : 'Save to Branch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Family Member Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="bg-[#05224C] px-6 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">{t('family.addModalTitle')}</h3>
                <p className="text-xs text-sky-200">{t('family.addModalSubtitle')}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowAddModal(false);
                  resetAddForm();
                }}
                aria-label={t('common.close')}
                className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 text-lg font-bold transition"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddMember} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
              {draftRestored && (
                <div role="status" className="flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900">
                  <span>{t('connectivity.draftRestored')}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (currentUser?.uid) clearFormDraft(currentUser.uid, FAMILY_DRAFT_KEY);
                      resetAddForm();
                    }}
                    className="shrink-0 font-semibold text-[#05224C] underline"
                  >
                    Clear
                  </button>
                </div>
              )}

              {activePromptHint && (
                <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-3 flex items-start gap-2.5 text-xs text-[#05224C]">
                  <Compass className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                  <p className="leading-relaxed font-medium">{activePromptHint}</p>
                </div>
              )}

              <div>
                <span className="mb-1.5 block text-xs font-semibold uppercase text-slate-700">
                  {t('family.statusLabel')} *
                </span>
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
                  <button
                    type="button"
                    aria-pressed={isLiving}
                    onClick={() => setIsLiving(true)}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      isLiving
                        ? 'bg-white text-[#05224C] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('family.statusLiving')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={!isLiving}
                    onClick={() => setIsLiving(false)}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      !isLiving
                        ? 'bg-white text-[#05224C] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('family.statusDeceased')}
                  </button>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold uppercase text-slate-700">
                  {t('family.confidenceLabel')}
                </span>
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
                  <button
                    type="button"
                    aria-pressed={relationshipConfidence === 'confirmed'}
                    onClick={() => setRelationshipConfidence('confirmed')}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      relationshipConfidence === 'confirmed'
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('family.confirmed')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={relationshipConfidence === 'unconfirmed'}
                    onClick={() => setRelationshipConfidence('unconfirmed')}
                    className={`min-h-11 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      relationshipConfidence === 'unconfirmed'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t('family.unconfirmed')}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {t('family.confidenceHint')}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    {t('family.firstName')} *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="First name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    {t('family.lastName')} *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                  />
                </div>
              </div>

              {/* Connected Anchor Person selector for organic unlimited generations */}
              {members.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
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
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none bg-white"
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
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase text-slate-700">
                    Gender (Optional)
                  </label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                  >
                    {familyGenderOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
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
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none bg-white"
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
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Second Parent (Optional)
                    </label>
                    <select
                      value={coAnchorPersonNumericId}
                      onChange={(e) => setCoAnchorPersonNumericId(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] focus:outline-none bg-white"
                    >
                      <option value={0}>None (single / other parent)</option>
                      {partnerCandidates.map((candidate) => (
                        <option key={candidate.personId} value={candidate.personId}>
                          {candidate.label}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500">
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
                    <p className="text-[11px] font-medium text-sky-700">{previewText}</p>
                    <p className="text-[11px] text-slate-500">
                      Gender only changes relationship wording; it is never inferred from a name.
                    </p>
                  </div>
                );
              })()}

              {!isLiving ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#05224C]">
                      Remembered Relative Details
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Record life dates, family names, geographic roots, and memories for this relative.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Middle / Maiden / Other Names
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={otherNames}
                      onChange={(e) => setOtherNames(e.target.value)}
                      placeholder="Optional middle, maiden, or traditional names"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                        Birth Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={birthDate}
                        onChange={(e) => setBirthDate(e.target.value)}
                        placeholder="e.g. 1942 or 1942-05-14"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                        Passing Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={deathDate}
                        onChange={(e) => setDeathDate(e.target.value)}
                        placeholder="e.g. 2018 or 2018-11-03"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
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
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                        Origin Country
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={originPlaceCountry}
                        onChange={(e) => setOriginPlaceCountry(e.target.value)}
                        placeholder="e.g. Nigeria or United Kingdom"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                      Life Details & Remembrance Notes
                    </label>
                    <textarea
                      rows={3}
                      maxLength={600}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Life story, family role, resting place, or cherished memories..."
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none resize-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2.5">
                  <p className="text-xs font-semibold text-slate-800">Living relative privacy</p>
                  <p className="mt-1 text-xs text-slate-600">This creates a basic family placeholder. Invite your relative to claim it; they can add personal details and roots themselves after joining.</p>
                </div>
              )}

              {addValidation.errors.length > 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-red-900">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                    <span>Impossible family record detected</span>
                  </div>
                  {addValidation.errors.map((err, idx) => (
                    <p key={idx}>{err}</p>
                  ))}
                </div>
              )}

              {addValidation.errors.length === 0 && addValidation.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Please check these details</span>
                  </div>
                  {addValidation.warnings.map((warn, idx) => (
                    <p key={idx}>{warn}</p>
                  ))}
                </div>
              )}

              {modalError && addValidation.errors.length === 0 && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end space-x-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    resetAddForm();
                  }}
                  className="min-h-11 px-4 py-2 text-sm text-slate-600 hover:text-slate-900 font-medium"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting || addValidation.errors.length > 0}
                  className="min-h-11 px-5 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold transition disabled:opacity-50"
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white rounded-2xl p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <Trash2 className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1.5">
              <h3 className="font-bold text-slate-900 text-base">{t('family.disconnectTitle')}</h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t('family.disconnectBody', { name: disconnectTarget.name })}
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => setDisconnectTarget(null)}
                className="flex-1 min-h-11 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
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
                className="flex-1 min-h-11 px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition disabled:opacity-50"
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

const InvitationBadge: React.FC<{ pendingCount: number; showActivity: boolean }> = ({ pendingCount, showActivity }) => (
  <span className="inline-flex items-center gap-1.5">
    {showActivity && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-500" />}
    {pendingCount > 0 && (
      <span aria-label={`${pendingCount} pending invitations`} className="min-w-5 rounded-full bg-sky-100 px-1.5 py-0.5 text-center text-[10px] font-bold leading-4 text-sky-900">
        {pendingCount > 99 ? '99+' : pendingCount}
      </span>
    )}
    {(showActivity || pendingCount > 0) && (
      <span className="sr-only">
        {showActivity ? 'New invitation activity. ' : ''}
        {pendingCount > 0 ? `${pendingCount} pending invitations.` : ''}
      </span>
    )}
  </span>
);

const MemberCard: React.FC<{
  member: FamilyMemberWithPerson;
  node?: FamilyTreeNode;
  colorByTrait?: boolean;
  activeTraitCategory?: TraitCategory | 'none' | null;
  spotlightPersonIds?: Set<number> | null;
  onSelect: () => void;
  onRemove: (id: number, name: string) => void;
}> = ({
  member,
  node,
  colorByTrait = false,
  activeTraitCategory = null,
  spotlightPersonIds = null,
  onSelect,
  onRemove,
}) => {
  const firstName = member.firstName || (member as any).relative?.firstName || 'Family';
  const lastName = member.lastName || (member as any).relative?.lastName || 'Member';
  const fullName = `${firstName} ${lastName}`.trim();

  const effectiveNode: FamilyTreeNode | null =
    colorByTrait
      ? node || {
          personId: member.personId,
          relationshipId: member.relationshipId,
          firstName,
          lastName,
          otherNames: member.otherNames,
          gender: member.gender,
          relationshipType: member.relationshipType,
          generation: member.generation || 0,
          generationLabel: '',
          isExtended: member.isExtended,
          isSelf: false,
          isLiving: member.isLiving,
          birthDate: member.birthDate,
          hasAccount: Boolean(member.hasAccount),
          traits: member.traits,
          fieldVisibility: member.fieldVisibility,
          isMinorChild: member.isMinorChild,
          isBlockedByViewer: member.isBlockedByViewer,
          visibility: member.visibility,
        }
      : null;

  const dominantTrait = effectiveNode ? getDominantTraitCategory(effectiveNode) : null;
  const traitPalette = dominantTrait?.category
    ? TRAIT_CATEGORY_PALETTE[dominantTrait.category]
    : null;
  const hl = effectiveNode
    ? getNodeTraitHighlightState(effectiveNode, {
        activeCategory: activeTraitCategory,
        spotlightPersonIds,
      })
    : { highlighted: false, dimmed: false };

  return (
    <div
      onClick={onSelect}
      className={`p-4 rounded-xl border shadow-2xs flex items-center justify-between cursor-pointer transition group ${
        colorByTrait
          ? traitPalette
            ? `${traitPalette.cardBgClass} ${traitPalette.cardBorderClass} ${traitPalette.cardHoverBorderClass} ${
                hl.highlighted ? `ring-2 ring-offset-1 ${traitPalette.ringClass}` : ''
              }`
            : `bg-slate-50/90 border-slate-200 hover:border-slate-300 ${
                hl.highlighted ? 'ring-2 ring-offset-1 ring-slate-400' : ''
              }`
          : 'bg-white border-slate-200/90 hover:border-slate-300'
      } ${hl.dimmed ? 'opacity-45' : ''}`}
    >
      <div className="flex items-center space-x-3 min-w-0">
        <UserAvatar
          firstName={firstName}
          lastName={lastName}
          avatarUrl={member.avatarUrl}
          avatarStyle={member.avatarStyle}
          size="md"
          fallbackClassName="bg-slate-100 text-[#05224C]"
        />
        <div className="min-w-0">
          <h4 className="text-sm font-bold text-slate-900 truncate group-hover:text-[#05224C]">
            {fullName}
          </h4>
          <div className="flex items-center space-x-2 text-xs text-slate-500 capitalize truncate">
            <span className="font-semibold text-slate-700">{getDisplayRelationshipLabel(member)}</span>
            {(() => {
              const parentLabel = formatParentPairLabel(
                member.anchorName,
                member.coAnchorName,
                member.anchorPersonNumericId,
              );
              if (!parentLabel) return null;
              return (
                <>
                  <span>·</span>
                  <span className="text-sky-700 font-medium normal-case truncate">via {parentLabel}</span>
                </>
              );
            })()}
            <span>·</span>
            {member.hasAccount ? (
              <span className="text-emerald-700 font-medium">Member</span>
            ) : !member.isLiving ? (
              <span className="text-slate-600 font-medium">
                {member.birthDate || member.deathDate
                  ? `In Memory (${[member.birthDate, member.deathDate].filter(Boolean).join(' – ')})`
                  : 'In Memory'}
              </span>
            ) : (
              <span className="text-amber-700">Unlinked</span>
            )}
            {member.relationshipConfidence === 'unconfirmed' && (
              <>
                <span>·</span>
                <span className="inline-flex items-center gap-1 text-amber-700 font-medium normal-case">
                  <HelpCircle className="w-3 h-3 shrink-0" />
                  <span>Unconfirmed</span>
                </span>
              </>
            )}
            {member.placeOfOrigin && (member.placeOfOrigin.name || member.placeOfOrigin.country) && (
              <>
                <span>·</span>
                <span className="truncate">
                  {[member.placeOfOrigin.name, member.placeOfOrigin.country].filter(Boolean).join(', ')}
                </span>
              </>
            )}
          </div>
          {colorByTrait && (
            <div className="mt-1 flex items-center gap-1.5 text-[11px]">
              {traitPalette && dominantTrait?.category ? (
                <span className={`inline-flex items-center gap-1 font-semibold ${traitPalette.textClass}`}>
                  <TraitCategoryIcon category={dominantTrait.category} className="w-3 h-3 shrink-0" />
                  <span>{traitPalette.label}</span>
                  <span className={`tabular-nums font-medium ${traitPalette.mutedTextClass}`}>
                    · {dominantTrait.totalTraits} {dominantTrait.totalTraits === 1 ? 'trait' : 'traits'}
                  </span>
                </span>
              ) : (
                <span className="text-slate-500">No shared traits</span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center pl-1 shrink-0">
        <OverflowMenu
          label={`Actions for ${fullName}`}
          buttonClassName="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C]"
          items={[
            {
              id: 'view-details',
              label: 'View & edit details',
              icon: <Eye className="w-4 h-4" />,
              onClick: onSelect,
            },
            {
              id: 'disconnect',
              label: 'Disconnect',
              icon: <Trash2 className="w-4 h-4" />,
              destructive: true,
              dividerBefore: true,
              onClick: () => onRemove(member.relationshipId, fullName),
            },
          ]}
        />
      </div>
    </div>
  );
};
