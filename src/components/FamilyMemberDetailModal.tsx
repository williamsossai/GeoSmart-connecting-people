import React, { useMemo, useRef, useState } from 'react';
import {
  MapPin,
  Copy,
  Check,
  Trash2,
  Share2,
  Pencil,
  GitBranchPlus,
  HelpCircle,
  AlertTriangle,
  AlertCircle,
  Link2,
  MessageSquare,
  FileText,
  Briefcase,
  Languages,
  Sparkles,
  UserCheck,
  EyeOff,
  ShieldCheck,
  ChevronRight,
  ChevronDown,
  LogOut,
  X,
} from 'lucide-react';
import { isUnder18Ymd } from '../lib/age-utils.ts';
import { normalizeTraitTerm } from '../lib/trait-catalog.ts';
import { getVisibleAcceptedTraitsForNode } from '../lib/family-tree-traits.ts';
import type {
  BranchPermissionLevel,
  FamilyMemberWithPerson,
  FamilyTreeNode,
  InvitationShareMode,
  PlaceTarget,
  RelationshipConfidence,
  RelationshipType,
  SharedBranchSummary,
} from '../types.ts';
import {
  familyGenderOptions,
  formatParentPairLabel,
  getAnchorContextPhrase,
  getDisplayRelationshipLabel,
  getPartnerCandidatesForAnchor,
  getRelationshipOptions,
  resolveFamilyCircle,
  validateFamilyRecordConstraints,
  type FamilyCircleEntry,
} from '../lib/family-relationships.ts';
import { useAuth } from './AuthContext.tsx';
import { OverflowMenu, type OverflowMenuItem } from './OverflowMenu.tsx';
import { PersonMemoriesPanel } from './PersonMemoriesPanel.tsx';
import { SuggestProfileFactModal } from './SuggestProfileFactModal.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import {
  blockRelativeFs,
  createMultipleBranchInvitationsFs,
  listBlockedRelativesFs,
  parsePlaceTargetFromLabel,
  proposeSharedBranchRelationshipCorrectionFs,
  recordBranchShareChannelFs,
  unblockRelativeFs,
  updateFamilyRelationshipFs,
  type CreatedFamilyInvitationResult,
} from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  buildBranchOptions,
  buildInvitationShareText,
  buildSmsShareHref,
  buildWhatsAppShareHref,
  describePermissionLevel,
  formatPermissionLabel,
} from '../lib/branch-sharing.ts';

interface FamilyMemberDetailModalProps {
  node: FamilyTreeNode | null;
  selfNode?: FamilyTreeNode | null;
  onClose: () => void;
  idToken: string | null;
  onUpdated: () => void;
  onRemove: (relationshipId: number, name: string) => void;
  existingMembers?: FamilyMemberWithPerson[];
  onAddRelativeFor?: (anchorPersonId: number, defaultRelType?: RelationshipType) => void;
  onSelectPerson?: (personId: number) => void;
  onMessage?: (node: FamilyTreeNode) => void;
  onNavigateToPlaces?: () => void;
  onOpenPlace?: (target: PlaceTarget) => void;
  initialEditOpen?: boolean;
  onEditSharedBranchMember?: (branchKey: string, memberId: string) => void;
  onAddRelativeInSharedBranch?: (
    branchKey: string,
    anchorMemberId: string | null,
    defaultRelType?: RelationshipType,
  ) => void;
  onRemoveSharedBranchMember?: (
    branchKey: string,
    permissionId: string,
    memberId: string,
    name: string,
  ) => Promise<void>;
  onLeaveSharedBranch?: (
    branchKey: string,
    permissionId: string,
    branchLabel: string,
    ownerName: string,
  ) => Promise<void>;
  onAdoptOwnedContribution?: (branchKey: string, memberId: string) => Promise<void>;
  onDismissOwnedContribution?: (branchKey: string, memberId: string) => Promise<void>;
  contributableBranches?: SharedBranchSummary[];
  onShareExistingMemberToBranch?: (branchKey: string, memberNode: FamilyTreeNode) => void;
}

export const FamilyMemberDetailModal: React.FC<FamilyMemberDetailModalProps> = ({
  node,
  selfNode = null,
  onClose,
  onUpdated,
  onRemove,
  existingMembers = [],
  onAddRelativeFor,
  onSelectPerson,
  onMessage,
  onNavigateToPlaces,
  onOpenPlace,
  initialEditOpen = false,
  onEditSharedBranchMember,
  onAddRelativeInSharedBranch,
  onRemoveSharedBranchMember,
  onLeaveSharedBranch,
  onAdoptOwnedContribution,
  onDismissOwnedContribution,
  contributableBranches = [],
  onShareExistingMemberToBranch,
}) => {
  const { currentUser } = useAuth();
  if (!node) return null;

  const isSelf = Boolean(node.isSelf);
  const sharedMeta = node.sharedBranchMeta || null;
  const isOwnedContribution = Boolean(sharedMeta?.isOwnedContribution);
  const isSharedBranchNode = Boolean(sharedMeta && !isSelf);
  const canAddToSharedBranch = Boolean(
    sharedMeta &&
      !isOwnedContribution &&
      (sharedMeta.myPermission === 'add' || sharedMeta.myPermission === 'edit') &&
      onAddRelativeInSharedBranch,
  );
  const canRemoveOwnSharedBranchMember = Boolean(
    isSharedBranchNode &&
      sharedMeta &&
      sharedMeta.myPermission === 'edit' &&
      sharedMeta.memberId &&
      sharedMeta.createdByUid &&
      sharedMeta.createdByUid === currentUser?.uid &&
      !sharedMeta.sourceMemberId &&
      !node.linkedUid &&
      onRemoveSharedBranchMember,
  );
  const canLeaveSharedBranch = Boolean(
    sharedMeta &&
      sharedMeta.ownerUid !== currentUser?.uid &&
      sharedMeta.permissionId &&
      onLeaveSharedBranch,
  );
  const fullName = `${node.firstName} ${node.lastName}`.trim();

  // Invite states
  const branchOptions = useMemo(
    () =>
      buildBranchOptions(existingMembers, {
        personId: node.personId,
        firstName: node.firstName,
        lastName: node.lastName,
      }),
    [existingMembers, node.personId, node.firstName, node.lastName],
  );
  const isSignedUserNode = Boolean(node.linkedUid);
  const [shareMode, setShareMode] = useState<InvitationShareMode>(() =>
    isSignedUserNode ? 'account' : 'link',
  );
  const [selectedBranchIds, setSelectedBranchIds] = useState<string[]>(() => [
    branchOptions[0]?.branchId || `person_${node.personId}`,
  ]);
  const [permissionLevel, setPermissionLevel] = useState<BranchPermissionLevel>('view');
  const [inviteeEmail, setInviteeEmail] = useState('');
  const [inviteResults, setInviteResults] = useState<CreatedFamilyInvitationResult[]>([]);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Focused action popups opened from the 3-dot menu
  const [extendPopupOpen, setExtendPopupOpen] = useState(false);
  const [invitePopupOpen, setInvitePopupOpen] = useState(false);

  // Edit relationship & relative details popup states
  type EditPopupMode = 'note' | 'roots_dates' | 'full' | null;
  const [editPopupMode, setEditPopupMode] = useState<EditPopupMode>(
    initialEditOpen && !isSelf ? 'full' : null,
  );
  const [editFirstName, setEditFirstName] = useState(node.firstName || '');
  const [editLastName, setEditLastName] = useState(node.lastName || '');
  const [editOtherNames, setEditOtherNames] = useState(node.otherNames || '');
  const [editIsLiving, setEditIsLiving] = useState(node.isLiving !== false);
  const [editBirthDate, setEditBirthDate] = useState(node.birthDate || '');
  const [editDeathDate, setEditDeathDate] = useState(node.deathDate || '');
  const initialOriginParts = (node.placeOfOrigin || '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const [editOriginName, setEditOriginName] = useState(initialOriginParts[0] || '');
  const [editOriginCountry, setEditOriginCountry] = useState(
    initialOriginParts.length > 1 ? initialOriginParts.slice(1).join(', ') : '',
  );
  const [editAnchorPersonId, setEditAnchorPersonId] = useState<number>(node.anchorPersonNumericId || 0);
  const [editCoAnchorPersonId, setEditCoAnchorPersonId] = useState<number>(node.coAnchorPersonNumericId || 0);
  const [editRelType, setEditRelType] = useState<RelationshipType>(
    ((node.anchorPersonNumericId ? node.anchorRelationshipType : node.relationshipType) as RelationshipType) ||
      (node.relationshipType as RelationshipType) ||
      'relative',
  );
  const canEditUnclaimedProfile = !node.userId;
  const canEditNotes = !editIsLiving || (Boolean(node.userId) && node.visibility !== 'private');
  const [editGender, setEditGender] = useState(node.gender || 'unspecified');
  const [editConfidence, setEditConfidence] = useState<RelationshipConfidence>(
    node.relationshipConfidence || 'confirmed',
  );
  const [editNotes, setEditNotes] = useState(node.notes || '');
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmingStatus, setConfirmingStatus] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Disconnect states
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState<string | null>(null);

  // Suggest trait/fact, relationship correction & relative blocking states
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);
  const [relFixModalOpen, setRelFixModalOpen] = useState(false);
  const [relFixProposed, setRelFixProposed] = useState('');
  const [relFixNote, setRelFixNote] = useState('');
  const [relFixSubmitting, setRelFixSubmitting] = useState(false);
  const [relFixError, setRelFixError] = useState<string | null>(null);
  const [relFixSentMsg, setRelFixSentMsg] = useState<string | null>(null);
  const [isBlockedRelative, setIsBlockedRelative] = useState(false);
  const [blockedRecordId, setBlockedRecordId] = useState<string | null>(null);
  const [confirmBlockRelative, setConfirmBlockRelative] = useState(false);
  const [blockingRelative, setBlockingRelative] = useState(false);
  const [blockRelativeError, setBlockRelativeError] = useState<string | null>(null);
  const [confirmRemoveSharedMember, setConfirmRemoveSharedMember] = useState(false);
  const [removingSharedMember, setRemovingSharedMember] = useState(false);
  const [removeSharedMemberError, setRemoveSharedMemberError] = useState<string | null>(null);
  const [confirmLeaveSharedBranch, setConfirmLeaveSharedBranch] = useState(false);
  const [leavingSharedBranch, setLeavingSharedBranch] = useState(false);
  const [leaveSharedBranchError, setLeaveSharedBranchError] = useState<string | null>(null);
  const [handlingContribution, setHandlingContribution] = useState(false);
  const ownerMatchedBranches = useMemo(
    () =>
      !isSharedBranchNode && node.linkedUid
        ? contributableBranches.filter((b) => b.ownerUid === node.linkedUid)
        : [],
    [isSharedBranchNode, node.linkedUid, contributableBranches],
  );
  const defaultGrowTargetKey =
    !isSharedBranchNode && ownerMatchedBranches.length > 0
      ? ownerMatchedBranches[0].branchKey
      : 'own';
  const [growTargetKey, setGrowTargetKey] = useState<string>(defaultGrowTargetKey);

  const notesTextareaRef = useRef<HTMLTextAreaElement>(null);
  const firstDateInputRef = useRef<HTMLInputElement>(null);

  const matchedMember = useMemo(
    () =>
      existingMembers.find(
        (m) =>
          m.personId === node.personId ||
          (node.memberDocId && m.memberDocId === node.memberDocId),
      ),
    [existingMembers, node.personId, node.memberDocId],
  );
  const targetMemberId = node.memberDocId || matchedMember?.memberDocId || sharedMeta?.memberId || '';
  const isMinorNode = Boolean(
    !isSelf &&
      (node.isMinorChild ||
        node.childProfileId ||
        matchedMember?.isMinorChild ||
        matchedMember?.childProfileId ||
        isUnder18Ymd(node.birthDate || matchedMember?.birthDate)),
  );
  const canSilentBlock = Boolean(!isSelf && (node.linkedUid || targetMemberId));

  React.useEffect(() => {
    if (!currentUser?.uid || isSelf || (!node.linkedUid && !targetMemberId)) {
      setIsBlockedRelative(false);
      setBlockedRecordId(null);
      return;
    }
    let cancelled = false;
    void listBlockedRelativesFs(currentUser.uid)
      .then((list) => {
        if (!cancelled) {
          const hit = list.find(
            (b) =>
              (node.linkedUid && b.blockedUid === node.linkedUid) ||
              (targetMemberId && b.blockedMemberId === targetMemberId),
          );
          setIsBlockedRelative(Boolean(hit));
          setBlockedRecordId(hit ? hit.id : null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsBlockedRelative(false);
          setBlockedRecordId(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, isSelf, node.linkedUid, targetMemberId]);

  const normalizedEditAnchorId =
    editRelType === 'child' && editCoAnchorPersonId === -1 && editAnchorPersonId > 0
      ? 0
      : editAnchorPersonId;
  const normalizedEditCoAnchorId =
    editRelType === 'child'
      ? editCoAnchorPersonId === -1 && editAnchorPersonId > 0
        ? editAnchorPersonId
        : editCoAnchorPersonId > 0 && editCoAnchorPersonId !== normalizedEditAnchorId
        ? editCoAnchorPersonId
        : 0
      : 0;

  const editValidation = useMemo(
    () =>
      validateFamilyRecordConstraints(
        {
          editingPersonId: node.personId,
          firstName: canEditUnclaimedProfile ? editFirstName : node.firstName,
          lastName: canEditUnclaimedProfile ? editLastName : node.lastName,
          anchorPersonNumericId: normalizedEditAnchorId,
          coAnchorPersonNumericId: normalizedEditCoAnchorId,
          relationshipType: editRelType,
          isLiving: canEditUnclaimedProfile ? editIsLiving : node.isLiving !== false,
          birthDate: canEditUnclaimedProfile ? editBirthDate : node.birthDate || null,
          deathDate: canEditUnclaimedProfile ? editDeathDate : node.deathDate || null,
        },
        existingMembers,
      ),
    [
      node.personId,
      node.firstName,
      node.lastName,
      node.isLiving,
      node.birthDate,
      node.deathDate,
      canEditUnclaimedProfile,
      editFirstName,
      editLastName,
      normalizedEditAnchorId,
      normalizedEditCoAnchorId,
      editRelType,
      editIsLiving,
      editBirthDate,
      editDeathDate,
      existingMembers,
    ],
  );

  // Derive immediate family circle around this person from existingMembers
  const familyCircle = useMemo(
    () => resolveFamilyCircle(isSelf ? 0 : node.personId, existingMembers),
    [existingMembers, isSelf, node.personId],
  );

  const branchContextPhrase =
    !isSelf && formatParentPairLabel(node.anchorName, node.coAnchorName, node.anchorPersonNumericId)
      ? getAnchorContextPhrase(
          node.anchorRelationshipType,
          node.anchorName,
          node.gender,
          node.coAnchorName,
          node.anchorPersonNumericId,
        ) ||
        `Connected via ${formatParentPairLabel(
          node.anchorName,
          node.coAnchorName,
          node.anchorPersonNumericId,
        )}`
      : null;

  const primarySubtitle = isSelf
    ? 'Your family profile'
    : `${getDisplayRelationshipLabel(node)} · ${node.generationLabel}`;

  const lifeOrAccountSubtitle = !node.isLiving
    ? node.birthDate || node.deathDate
      ? `${node.birthDate || '?'} – ${node.deathDate || '?'} · In loving memory`
      : 'Remembered in family history'
    : node.hasAccount
    ? isSelf
      ? node.userEmail
        ? `Signed in as ${node.userEmail}`
        : 'Active account'
      : node.userEmail
      ? `GeoSmart member · ${node.userEmail}`
      : 'GeoSmart member'
    : 'Living relative';

  const openEditPopup = (mode: 'note' | 'roots_dates' | 'full') => {
    const originParts = (node.placeOfOrigin || '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    setEditFirstName(node.firstName || '');
    setEditLastName(node.lastName || '');
    setEditOtherNames(node.otherNames || '');
    setEditIsLiving(node.isLiving !== false);
    setEditBirthDate(node.birthDate || '');
    setEditDeathDate(node.deathDate || '');
    setEditOriginName(originParts[0] || '');
    setEditOriginCountry(originParts.length > 1 ? originParts.slice(1).join(', ') : '');
    setEditAnchorPersonId(node.anchorPersonNumericId || 0);
    setEditCoAnchorPersonId(node.coAnchorPersonNumericId || 0);
    setEditRelType(
      ((node.anchorPersonNumericId ? node.anchorRelationshipType : node.relationshipType) as RelationshipType) ||
        (node.relationshipType as RelationshipType) ||
        'relative',
    );
    setEditGender(node.gender || 'unspecified');
    setEditConfidence(node.relationshipConfidence || 'confirmed');
    setEditNotes(node.notes || '');
    setEditError(null);
    setConfirmDisconnect(false);
    setEditPopupMode(mode);
    setTimeout(() => {
      if (mode === 'note') {
        notesTextareaRef.current?.focus();
      } else if (mode === 'roots_dates') {
        firstDateInputRef.current?.focus();
      }
    }, 50);
  };

  const handleQuickConfirmStatus = async () => {
    const targetId = node.relationshipId || node.personId;
    if (!currentUser?.uid || !targetId) return;
    setConfirmingStatus(true);
    setEditError(null);
    try {
      await updateFamilyRelationshipFs(currentUser.uid, targetId, {
        relationshipConfidence: 'confirmed',
      });
      setEditConfidence('confirmed');
      onUpdated();
    } catch (err: any) {
      setEditError(
        formatFirestoreUiError(
          err,
          "We couldn't confirm that relationship right now. Check your connection and try again.",
        ),
      );
    } finally {
      setConfirmingStatus(false);
    }
  };

  const toggleNodeBranchSelection = (branchId: string) => {
    setInviteError(null);
    setSelectedBranchIds((prev) => {
      if (branchId === 'all') {
        return prev.includes('all') ? [] : ['all'];
      }
      const withoutAll = prev.filter((id) => id !== 'all');
      if (withoutAll.includes(branchId)) {
        return withoutAll.filter((id) => id !== branchId);
      }
      return [...withoutAll, branchId];
    });
  };

  // Generate invitation(s) for this family member & selected branches
  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    const chosenBranches = branchOptions.filter((option) =>
      selectedBranchIds.includes(option.branchId),
    );
    if (chosenBranches.length === 0) {
      setInviteError('Select at least one branch to share.');
      return;
    }
    setInviting(true);
    setInviteError(null);

    try {
      const effectiveShareMode: InvitationShareMode = isSignedUserNode ? 'account' : shareMode;
      const submittedEmail = effectiveShareMode === 'email' ? inviteeEmail.trim() : '';
      const results = await createMultipleBranchInvitationsFs(currentUser.uid, {
        branches: chosenBranches.map((b) => ({
          branchId: b.branchId,
          branchScope: b.branchScope,
          branchRootPersonId: b.branchRootPersonId,
          branchLabel: b.branchLabel,
        })),
        personId: node.personId,
        memberHasLinkedAccount: isSignedUserNode,
        inviteeUid: node.linkedUid || undefined,
        personNameOverride: `${node.firstName} ${node.lastName}`.trim(),
        inviteeEmail: submittedEmail,
        relationshipType: node.relationshipType,
        shareMode: effectiveShareMode,
        permissionLevel,
      });
      setInviteResults(results);
      setCopiedField(null);
      onUpdated();
    } catch (err: any) {
      setInviteError(
        formatFirestoreUiError(
          err,
          "We couldn't create that invitation right now. Check your connection and try again.",
        ),
      );
    } finally {
      setInviting(false);
    }
  };

  // Save relationship & relative details updates
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = node.relationshipId || node.personId;
    if (!currentUser?.uid || !targetId) return;
    if (editValidation.errors.length > 0) {
      setEditError(editValidation.errors[0]);
      return;
    }
    setSavingEdit(true);
    setEditError(null);

    try {
      await updateFamilyRelationshipFs(currentUser.uid, targetId, {
        relationshipType: editRelType,
        relationshipConfidence: editConfidence,
        anchorPersonNumericId: normalizedEditAnchorId,
        anchorRelationshipType: editRelType,
        coAnchorPersonNumericId: normalizedEditCoAnchorId,
        ...(canEditUnclaimedProfile
          ? {
              firstName: editFirstName.trim(),
              lastName: editLastName.trim(),
              gender: editGender,
              isLiving: editIsLiving,
              ...(!editIsLiving
                ? {
                    otherNames: editOtherNames.trim() || null,
                    birthDate: editBirthDate.trim() || null,
                    deathDate: editDeathDate.trim() || null,
                    originPlace: {
                      name: editOriginName.trim(),
                      country: editOriginCountry.trim(),
                    },
                    notes: editNotes.trim() || null,
                  }
                : { notes: null }),
            }
          : canEditNotes
          ? { notes: editNotes.trim() || null }
          : {}),
      });
      setEditPopupMode(null);
      onUpdated();
    } catch (err: any) {
      setEditError(
        formatFirestoreUiError(
          err,
          "We couldn't save those changes right now. Check your connection and try again.",
        ),
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const copyInviteValue = (
    key: string,
    field: 'link' | 'text' | 'code',
    value: string,
    res: CreatedFamilyInvitationResult,
  ) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedField(key);
    setTimeout(() => setCopiedField(null), 2500);
    if (currentUser?.uid && (field === 'link' || field === 'text')) {
      void recordBranchShareChannelFs(currentUser.uid, {
        channel: field === 'link' ? 'link' : 'sms',
        invitationId: res.inviteId,
        branchId: res.branchId,
        branchLabel: res.branchLabel,
        permissionLevel: res.permissionLevel,
        targetName: res.personName,
      });
    }
  };

  const handleSubmitRelFix = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !sharedMeta) return;
    if (!relFixProposed.trim()) {
      setRelFixError('Describe what the relationship should be.');
      return;
    }
    setRelFixSubmitting(true);
    setRelFixError(null);
    try {
      await proposeSharedBranchRelationshipCorrectionFs(currentUser.uid, {
        ownerUid: sharedMeta.ownerUid,
        ownerName: sharedMeta.ownerName,
        permissionId: sharedMeta.permissionId,
        branchLabel: sharedMeta.branchLabel,
        subjectName: fullName,
        currentRelationship: `${getDisplayRelationshipLabel(node)} (${sharedMeta.structuralContextLabel})`,
        proposedRelationship: relFixProposed.trim(),
        note: relFixNote.trim() || undefined,
      });
      setRelFixModalOpen(false);
      setRelFixProposed('');
      setRelFixNote('');
      setRelFixSentMsg(
        `Correction proposal sent to ${sharedMeta.ownerName}. Nothing was changed without their review.`,
      );
    } catch (err) {
      setRelFixError(
        formatFirestoreUiError(err, 'Could not send your relationship correction proposal right now.'),
      );
    } finally {
      setRelFixSubmitting(false);
    }
  };

  const overflowItems: OverflowMenuItem[] = [];
  if (isSharedBranchNode && sharedMeta) {
    if (
      !isOwnedContribution &&
      sharedMeta.myPermission === 'edit' &&
      sharedMeta.memberId &&
      onEditSharedBranchMember
    ) {
      overflowItems.push({
        id: 'edit-shared-member',
        label: 'Edit details',
        icon: <Pencil className="w-4 h-4" />,
        onClick: () => onEditSharedBranchMember(sharedMeta.branchKey, sharedMeta.memberId!),
      });
    }
    if (canAddToSharedBranch) {
      overflowItems.push({
        id: 'extend-shared-lineage',
        label: 'Grow family branch',
        icon: <GitBranchPlus className="w-4 h-4" />,
        onClick: () => {
          setEditPopupMode(null);
          setConfirmDisconnect(false);
          setInvitePopupOpen(false);
          setExtendPopupOpen(true);
        },
      });
    }
    if (sharedMeta.ownerUid !== currentUser?.uid) {
      overflowItems.push({
        id: 'propose-rel-correction',
        label: 'Propose relationship correction',
        icon: <HelpCircle className="w-4 h-4" />,
        onClick: () => {
          setRelFixError(null);
          setRelFixModalOpen(true);
        },
      });
    }
  }
  if (!isSelf && !isSharedBranchNode && canEditNotes) {
    overflowItems.push({
      id: 'edit-note',
      label: node.notes ? 'Edit note' : 'Add note',
      icon: <FileText className="w-4 h-4" />,
      onClick: () => openEditPopup('note'),
    });
  }
  if (!isSelf && !isSharedBranchNode && canEditUnclaimedProfile && !node.isLiving) {
    overflowItems.push({
      id: 'edit-roots-dates',
      label:
        node.placeOfOrigin || node.birthDate || node.deathDate
          ? 'Edit roots & dates'
          : 'Add roots & dates',
      icon: <MapPin className="w-4 h-4" />,
      onClick: () => openEditPopup('roots_dates'),
    });
  }
  if (!isSelf && !isSharedBranchNode && (node.relationshipId || node.personId)) {
    overflowItems.push({
      id: 'edit-member',
      label: canEditUnclaimedProfile
        ? 'Edit details & status'
        : canEditNotes
        ? 'Edit relationship or notes'
        : 'Edit relationship',
      icon: <Pencil className="w-4 h-4" />,
      onClick: () => openEditPopup('full'),
    });
  }
  if (
    !isSelf &&
    !isSharedBranchNode &&
    node.relationshipConfidence === 'unconfirmed' &&
    (node.relationshipId || node.personId)
  ) {
    overflowItems.push({
      id: 'confirm-relationship',
      label: confirmingStatus ? 'Confirming…' : 'Confirm relationship',
      icon: <Check className="w-4 h-4" />,
      disabled: confirmingStatus,
      onClick: () => void handleQuickConfirmStatus(),
    });
  }
  if (!isSharedBranchNode && (canAddToSharedBranch || onAddRelativeFor)) {
    overflowItems.push({
      id: 'extend-lineage',
      label: 'Grow family branch',
      icon: <GitBranchPlus className="w-4 h-4" />,
      dividerBefore: overflowItems.length > 0,
      onClick: () => {
        setEditPopupMode(null);
        setConfirmDisconnect(false);
        setInvitePopupOpen(false);
        setGrowTargetKey(defaultGrowTargetKey);
        setExtendPopupOpen(true);
      },
    });
  }
  if (
    !isSelf &&
    !isSharedBranchNode &&
    !isMinorNode &&
    !isBlockedRelative &&
    contributableBranches.length > 0 &&
    onShareExistingMemberToBranch
  ) {
    const nodeFirstLower = (node.firstName || '').trim().toLowerCase();
    const nodeLastLower = (node.lastName || '').trim().toLowerCase();
    for (const branch of contributableBranches) {
      if (node.linkedUid && branch.ownerUid === node.linkedUid) continue;
      const alreadyInBranch = branch.members.some((bm) => {
        if (node.linkedUid && bm.linkedUid && bm.linkedUid === node.linkedUid) return true;
        const bmFirst = (bm.firstName || '').trim().toLowerCase();
        const bmLast = (bm.lastName || '').trim().toLowerCase();
        return (
          Boolean(nodeFirstLower) &&
          bmFirst === nodeFirstLower &&
          (bmLast === nodeLastLower ||
            (nodeLastLower.length > 0 && bmLast === `${nodeLastLower.charAt(0)}.`))
        );
      });
      if (alreadyInBranch) continue;
      overflowItems.push({
        id: `share-to-branch-${branch.branchKey}`,
        label: `Add to ${branch.ownerName}'s branch`,
        icon: <GitBranchPlus className="w-4 h-4" />,
        onClick: () => {
          onClose();
          onShareExistingMemberToBranch(branch.branchKey, node);
        },
      });
    }
  }
  if (!isSelf && !isSharedBranchNode && !node.hasAccount && node.isLiving && !isMinorNode && !isBlockedRelative) {
    overflowItems.push({
      id: 'invite-member',
      label: `Invite ${node.firstName} to GeoSmart`,
      icon: <Share2 className="w-4 h-4" />,
      onClick: () => {
        setEditPopupMode(null);
        setConfirmDisconnect(false);
        setExtendPopupOpen(false);
        setInvitePopupOpen(true);
      },
    });
  }
  if (!isSelf && !isSharedBranchNode && node.isLiving && !isMinorNode && node.relationshipConfidence === 'confirmed' && !isBlockedRelative) {
    overflowItems.push({
      id: 'suggest-trait-fact',
      label: `Suggest trait or fact for ${node.firstName}`,
      icon: <Sparkles className="w-4 h-4" />,
      onClick: () => {
        setEditPopupMode(null);
        setExtendPopupOpen(false);
        setInvitePopupOpen(false);
        setConfirmDisconnect(false);
        setSuggestModalOpen(true);
      },
    });
  }
  if (canSilentBlock) {
    overflowItems.push(
      isBlockedRelative
        ? {
            id: 'unblock-relative',
            label: blockingRelative ? 'Removing hide…' : `Remove hide & block for ${node.firstName}`,
            icon: <UserCheck className="w-4 h-4" />,
            dividerBefore: overflowItems.length > 0,
            disabled: blockingRelative,
            onClick: async () => {
              if (!currentUser?.uid) return;
              const targetKey = blockedRecordId || node.linkedUid || targetMemberId;
              if (!targetKey) return;
              setBlockingRelative(true);
              setBlockRelativeError(null);
              try {
                await unblockRelativeFs(currentUser.uid, targetKey);
                setIsBlockedRelative(false);
                setBlockedRecordId(null);
                onUpdated();
              } catch (err) {
                setBlockRelativeError(formatFirestoreUiError(err, 'Could not remove hide & block.'));
              } finally {
                setBlockingRelative(false);
              }
            },
          }
        : {
            id: 'block-relative',
            label: `Hide from & block ${node.firstName} (silent)`,
            icon: <EyeOff className="w-4 h-4" />,
            dividerBefore: overflowItems.length > 0,
            destructive: true,
            onClick: () => {
              setEditPopupMode(null);
              setExtendPopupOpen(false);
              setInvitePopupOpen(false);
              setConfirmDisconnect(false);
              setBlockRelativeError(null);
              setConfirmBlockRelative(true);
            },
          },
    );
  }
  if (canRemoveOwnSharedBranchMember && sharedMeta) {
    overflowItems.push({
      id: 'remove-shared-member',
      label: 'Remove relative',
      icon: <Trash2 className="w-4 h-4" />,
      destructive: true,
      dividerBefore: !canSilentBlock && overflowItems.length > 0,
      onClick: () => {
        setEditPopupMode(null);
        setExtendPopupOpen(false);
        setInvitePopupOpen(false);
        setConfirmDisconnect(false);
        setConfirmBlockRelative(false);
        setConfirmLeaveSharedBranch(false);
        setRemoveSharedMemberError(null);
        setConfirmRemoveSharedMember(true);
      },
    });
  }
  if (canLeaveSharedBranch && sharedMeta) {
    overflowItems.push({
      id: 'leave-shared-branch',
      label: 'Leave shared branch',
      icon: <LogOut className="w-4 h-4" />,
      destructive: true,
      dividerBefore: !canSilentBlock && !canRemoveOwnSharedBranchMember && overflowItems.length > 0,
      onClick: () => {
        setEditPopupMode(null);
        setExtendPopupOpen(false);
        setInvitePopupOpen(false);
        setConfirmDisconnect(false);
        setConfirmBlockRelative(false);
        setConfirmRemoveSharedMember(false);
        setLeaveSharedBranchError(null);
        setConfirmLeaveSharedBranch(true);
      },
    });
  }
  if (!isSelf && !isSharedBranchNode && (node.relationshipId || node.personId)) {
    overflowItems.push({
      id: 'disconnect-member',
      label: 'Disconnect',
      icon: <Trash2 className="w-4 h-4" />,
      destructive: true,
      dividerBefore: true,
      onClick: () => {
        setEditPopupMode(null);
        setExtendPopupOpen(false);
        setInvitePopupOpen(false);
        setDisconnectError(null);
        setConfirmDisconnect(true);
      },
    });
  }

  const visibleTraits = useMemo(
    () => (isBlockedRelative ? [] : getVisibleAcceptedTraitsForNode(node)),
    [isBlockedRelative, node],
  );

  const selfTraits = useMemo(
    () => (selfNode ? getVisibleAcceptedTraitsForNode(selfNode) : []),
    [selfNode],
  );

  const selfTraitKeys = useMemo(
    () => new Set(selfTraits.map((tr) => `${tr.category}::${normalizeTraitTerm(tr.name)}`)),
    [selfTraits],
  );

  const sharedTraits = useMemo(
    () =>
      isSelf || isBlockedRelative || isMinorNode
        ? []
        : visibleTraits.filter((tr) =>
            selfTraitKeys.has(`${tr.category}::${normalizeTraitTerm(tr.name)}`),
          ),
    [isSelf, isBlockedRelative, isMinorNode, visibleTraits, selfTraitKeys],
  );

  const sameFamilyName = useMemo(() => {
    if (isSelf || isBlockedRelative || isMinorNode) return null;
    const myLast = (selfNode?.lastName || '').trim();
    const theirLast = (node.lastName || '').trim();
    if (!myLast || !theirLast) return null;
    if (myLast.toLowerCase() !== theirLast.toLowerCase()) return null;
    return theirLast;
  }, [isSelf, isBlockedRelative, isMinorNode, selfNode?.lastName, node.lastName]);

  const sameOriginPlace = useMemo(() => {
    if (isSelf || isBlockedRelative || isMinorNode) return null;
    const myPlace = (selfNode?.placeOfOrigin || '').trim();
    const theirPlace = (node.placeOfOrigin || '').trim();
    if (!myPlace || !theirPlace) return null;
    if (myPlace.toLowerCase() !== theirPlace.toLowerCase()) return null;
    return theirPlace;
  }, [isSelf, isBlockedRelative, isMinorNode, selfNode?.placeOfOrigin, node.placeOfOrigin]);

  const hasCommonCard =
    !isSelf &&
    !isBlockedRelative &&
    !isMinorNode &&
    (sharedTraits.length > 0 || Boolean(sameFamilyName) || Boolean(sameOriginPlace));

  const circleGroups: Array<{ label: string; entries: FamilyCircleEntry[] }> = [
    { label: familyCircle.parents.length === 1 ? 'Parent' : 'Parents', entries: familyCircle.parents },
    { label: familyCircle.spouses.length > 1 ? 'Spouses' : 'Spouse', entries: familyCircle.spouses },
    { label: familyCircle.children.length === 1 ? 'Child' : 'Children', entries: familyCircle.children },
    { label: familyCircle.siblings.length === 1 ? 'Sibling' : 'Siblings', entries: familyCircle.siblings },
  ].filter((group) => group.entries.length > 0);

  const canSeeAbout =
    !isBlockedRelative &&
    (isSelf ||
      !node.isLiving ||
      (node.hasAccount && node.visibility !== 'private')) &&
    Boolean(
      node.tagline ||
        node.bio ||
        node.notes ||
        node.occupation ||
        node.currentCity ||
        (node.languages && node.languages.length > 0) ||
        node.placeOfOrigin ||
        (!node.isLiving && (node.birthDate || node.deathDate)),
    );

  const canSeeConnections = !isBlockedRelative && (familyCircle.hasAny || Boolean(branchContextPhrase));
  const canSeeLifeHighlights =
    !isBlockedRelative &&
    !isMinorNode &&
    (isSelf || (node.hasAccount && node.visibility !== 'private')) &&
    Boolean(node.lifeHighlights && node.lifeHighlights.length > 0);

  type AccordionSectionKey = 'about' | 'traits' | 'connections' | 'highlights' | 'stories';
  const [openSections, setOpenSections] = useState<Set<AccordionSectionKey>>(() => {
    const initial = new Set<AccordionSectionKey>();
    if (visibleTraits.length > 0) initial.add('traits');
    else if (canSeeAbout) initial.add('about');
    return initial;
  });

  const toggleSection = (key: AccordionSectionKey) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const relationshipSubtitle = isSelf
    ? 'Your family profile'
    : `${getDisplayRelationshipLabel(node)}${
        !node.isLiving ? ' · In memory' : node.relationshipConfidence === 'unconfirmed' ? ' · Unconfirmed' : ''
      }`;

  const showPrimaryMessageBtn =
    !isSelf && !isMinorNode && node.isLiving && node.hasAccount && !isBlockedRelative && Boolean(onMessage);
  const showPrimaryInviteBtn =
    !isSelf && !isSharedBranchNode && !isMinorNode && node.isLiving && !node.hasAccount && !isBlockedRelative;

  return (
    <div className="max-w-2xl mx-auto px-4 py-3 pb-12 space-y-3 bg-gs-bg">
      {/* Top Relative Identity Card (matches RelativeProfile.dc) */}
      <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3.5 min-w-0">
            <UserAvatar
              firstName={node.firstName}
              lastName={node.lastName}
              avatarUrl={node.avatarUrl}
              avatarStyle={node.avatarStyle}
              size="xl"
              fallbackClassName="bg-gs-green text-white font-bold"
              className="!h-[72px] !w-[72px] shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-[20px] font-bold leading-snug text-gs-text truncate">
                {fullName}
              </h1>
              {node.otherNames && (
                <p className="text-[12px] text-gs-muted truncate">Also known as {node.otherNames}</p>
              )}
              <p className="mt-0.5 text-[14px] text-gs-muted capitalize truncate">
                {relationshipSubtitle}
              </p>
              {node.placeOfOrigin && (
                <div className="mt-1.5">
                  {onOpenPlace || onNavigateToPlaces ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenPlace && node.placeOfOrigin) {
                          const target = parsePlaceTargetFromLabel(node.placeOfOrigin);
                          if (target) {
                            onOpenPlace(target);
                            return;
                          }
                        }
                        onNavigateToPlaces?.();
                      }}
                      className="inline-flex items-center rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green hover:bg-gs-green/15 transition"
                    >
                      {node.placeOfOrigin}
                    </button>
                  ) : (
                    <span className="inline-flex items-center rounded-2xl bg-gs-green-tint px-3 py-1 text-[13px] font-semibold text-gs-green">
                      {node.placeOfOrigin}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {overflowItems.length > 0 && (
            <div className="shrink-0 -mr-1 -mt-1">
              <OverflowMenu
                label={`Options for ${fullName}`}
                hasIndicatorDot={!isSelf && node.relationshipConfidence === 'unconfirmed'}
                buttonClassName="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-field hover:text-gs-text"
                items={overflowItems}
              />
            </div>
          )}
        </div>

        {showPrimaryMessageBtn && (
          <button
            type="button"
            onClick={() => onMessage?.(node)}
            className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white hover:opacity-95 transition"
          >
            Message
          </button>
        )}

        {showPrimaryInviteBtn && (
          <button
            type="button"
            onClick={() => {
              setEditPopupMode(null);
              setConfirmDisconnect(false);
              setExtendPopupOpen(false);
              setInvitePopupOpen(true);
            }}
            className="min-h-11 w-full rounded-[22px] bg-gs-green px-5 text-[15px] font-bold text-white hover:opacity-95 transition"
          >
            Invite {node.firstName} to GeoSmart
          </button>
        )}
      </section>

      {relFixSentMsg && (
        <div
          role="status"
          className="rounded-xl bg-gs-success-bg px-3.5 py-2.5 text-[13px] font-medium text-gs-success-fg flex items-center gap-2"
        >
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{relFixSentMsg}</span>
        </div>
      )}

      {/* Quiet status banners */}
      {isOwnedContribution && sharedMeta?.memberId && (
        <div className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3.5 flex flex-col gap-2.5 text-[13px] text-gs-text">
          <p className="leading-[1.45]">
            Added by <strong>{sharedMeta.createdByName || 'a family member'}</strong> in your shared branch{' '}
            <strong>{sharedMeta.branchLabel}</strong>. Save them to your personal family tree to edit details or invite them.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {onAdoptOwnedContribution && (
              <button
                type="button"
                disabled={handlingContribution}
                onClick={async () => {
                  setHandlingContribution(true);
                  try {
                    await onAdoptOwnedContribution(sharedMeta.branchKey, sharedMeta.memberId!);
                  } finally {
                    setHandlingContribution(false);
                  }
                }}
                className="min-h-10 px-4 rounded-xl bg-gs-green text-white text-[13px] font-semibold hover:opacity-95 transition disabled:opacity-50"
              >
                {handlingContribution ? 'Saving…' : 'Save to my tree'}
              </button>
            )}
            {onDismissOwnedContribution && (
              <button
                type="button"
                disabled={handlingContribution}
                onClick={async () => {
                  setHandlingContribution(true);
                  try {
                    await onDismissOwnedContribution(sharedMeta.branchKey, sharedMeta.memberId!);
                  } finally {
                    setHandlingContribution(false);
                  }
                }}
                className="min-h-10 px-4 rounded-xl border border-gs-border bg-gs-surface text-gs-muted text-[13px] font-semibold hover:text-gs-danger-fg hover:border-gs-danger-border transition disabled:opacity-50"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      )}

      {!isSelf && node.relationshipConfidence === 'unconfirmed' && (
        <div className="rounded-xl border border-gs-warning-border bg-gs-warning-bg px-3.5 py-2.5 flex items-center gap-2 text-[13px] font-medium text-gs-warning-fg">
          <HelpCircle className="w-4 h-4 shrink-0" />
          <span>
            {isSharedBranchNode && !isOwnedContribution
              ? 'Relationship marked as unconfirmed by the branch owner.'
              : 'Relationship marked as unconfirmed — confirm from the menu when verified.'}
          </span>
        </div>
      )}

      {isBlockedRelative && (
        <div className="rounded-2xl border border-gs-border bg-gs-surface px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[13px] text-gs-text">
          <div className="flex items-start gap-2">
            <EyeOff className="w-4 h-4 text-gs-muted shrink-0 mt-0.5" />
            <span>
              You are silently hidden from <strong>{fullName}</strong>. They cannot see, search for, invite, or suggest anything about you (and were not notified).
            </span>
          </div>
          <button
            type="button"
            disabled={blockingRelative}
            onClick={async () => {
              if (!currentUser?.uid) return;
              const targetKey = blockedRecordId || node.linkedUid || targetMemberId;
              if (!targetKey) return;
              setBlockingRelative(true);
              try {
                await unblockRelativeFs(currentUser.uid, targetKey);
                setIsBlockedRelative(false);
                setBlockedRecordId(null);
                onUpdated();
              } finally {
                setBlockingRelative(false);
              }
            }}
            className="min-h-11 px-4 rounded-[22px] border border-gs-border bg-gs-bg hover:bg-gs-field text-[13px] font-semibold text-gs-text whitespace-nowrap shrink-0"
          >
            {blockingRelative ? 'Removing…' : 'Remove hide'}
          </button>
        </div>
      )}

      {isMinorNode && (
        <div className="rounded-2xl border border-gs-border bg-gs-green-tint px-4 py-3 flex items-start gap-2.5 text-[13px] text-gs-green">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">Under-18 Child Profile Protections Active</p>
            <p className="leading-relaxed">
              Limited childhood fields only. Invitations, messaging, and kin suggestions are disabled under age 18.
            </p>
          </div>
        </div>
      )}

      {/* "In common with you" Card (strictly real shared chosen traits & shared surname/origin) */}
      {hasCommonCard && (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
          <h2 className="text-[15px] font-bold text-gs-text">In common with you</h2>
          <div className="flex flex-wrap gap-2">
            {sharedTraits.map((tr) => (
              <span
                key={`shared-${tr.id}`}
                className="inline-block rounded-2xl border border-gs-green/30 bg-gs-green-tint px-3 py-1.5 text-[13px] font-semibold text-gs-green"
              >
                {tr.name}
              </span>
            ))}
            {sameFamilyName && (
              <span className="inline-block rounded-2xl border border-gs-green/30 bg-gs-green-tint px-3 py-1.5 text-[13px] font-semibold text-gs-green">
                Same family: {sameFamilyName}
              </span>
            )}
            {sameOriginPlace && (
              <span className="inline-block rounded-2xl border border-gs-green/30 bg-gs-green-tint px-3 py-1.5 text-[13px] font-semibold text-gs-green">
                From {sameOriginPlace}
              </span>
            )}
          </div>
          <p className="text-[12px] text-gs-muted">Shared traits you both chose to show.</p>
        </section>
      )}

      {/* Accordion Card: ONLY render permitted, populated sections (zero locked placeholders) */}
      {(canSeeAbout || visibleTraits.length > 0 || canSeeConnections || canSeeLifeHighlights || !isBlockedRelative) && (
        <section className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border">
          {canSeeAbout && (
            <div>
              <button
                type="button"
                aria-expanded={openSections.has('about')}
                onClick={() => toggleSection('about')}
                className="flex min-h-[52px] w-full items-center justify-between gap-2 text-left"
              >
                <span className="text-[15px] font-semibold text-gs-text">About</span>
                {openSections.has('about') ? (
                  <ChevronDown className="h-4 w-4 text-gs-muted shrink-0" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-gs-muted shrink-0" />
                )}
              </button>
              {openSections.has('about') && (
                <div className="pb-3.5 space-y-2.5 text-[14px] text-gs-text">
                  {node.tagline && (isSelf || node.hasAccount) && (
                    <p className="font-semibold text-gs-green">{node.tagline}</p>
                  )}
                  {node.bio && (isSelf || node.hasAccount) && (
                    <p className="leading-relaxed whitespace-pre-line">{node.bio}</p>
                  )}
                  {node.notes && (
                    <div className="space-y-0.5">
                      <span className="block text-[12px] font-semibold text-gs-muted">
                        {!node.isLiving ? `Remembering ${node.firstName}` : 'Family note'}
                      </span>
                      <p className="leading-relaxed whitespace-pre-line">{node.notes}</p>
                    </div>
                  )}
                  {!node.isLiving && (node.birthDate || node.deathDate) && (
                    <div className="grid grid-cols-2 gap-4 pt-1 text-[13px]">
                      <div>
                        <span className="block text-[12px] text-gs-muted">Born</span>
                        <span className="font-semibold">{node.birthDate || 'Not recorded'}</span>
                      </div>
                      <div>
                        <span className="block text-[12px] text-gs-muted">Passed</span>
                        <span className="font-semibold">{node.deathDate || 'Not recorded'}</span>
                      </div>
                    </div>
                  )}
                  {(isSelf || node.hasAccount) && (node.occupation || node.currentCity || (node.languages && node.languages.length > 0)) && (
                    <div className="space-y-1.5 pt-1 text-[13px]">
                      {node.occupation && (
                        <div className="flex items-center gap-2 text-gs-text">
                          <Briefcase className="h-4 w-4 text-gs-muted shrink-0" />
                          <span>{node.occupation}</span>
                        </div>
                      )}
                      {node.currentCity && (
                        <div className="flex items-center gap-2 text-gs-text">
                          <MapPin className="h-4 w-4 text-gs-muted shrink-0" />
                          <span>Lives in {node.currentCity}</span>
                        </div>
                      )}
                      {node.languages && node.languages.length > 0 && (
                        <div className="flex items-center gap-2 text-gs-text">
                          <Languages className="h-4 w-4 text-gs-muted shrink-0" />
                          <span>{node.languages.join(', ')}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {visibleTraits.length > 0 && (
            <div>
              <button
                type="button"
                aria-expanded={openSections.has('traits')}
                onClick={() => toggleSection('traits')}
                className="flex min-h-[52px] w-full items-center justify-between gap-2 text-left"
              >
                <span className="text-[15px] font-semibold text-gs-text">Interests and traits</span>
                {openSections.has('traits') ? (
                  <ChevronDown className="h-4 w-4 text-gs-muted shrink-0" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-gs-muted shrink-0" />
                )}
              </button>
              {openSections.has('traits') && (
                <div className="flex flex-wrap gap-2 pb-3.5">
                  {visibleTraits.map((trait) => {
                    const isShared =
                      !isSelf &&
                      selfTraitKeys.has(`${trait.category}::${normalizeTraitTerm(trait.name)}`);
                    return (
                      <span
                        key={trait.id}
                        className={`inline-block rounded-2xl border px-3 py-1.5 text-[13px] font-semibold ${
                          isShared
                            ? 'border-gs-green/30 bg-gs-green-tint text-gs-green'
                            : 'border-gs-border bg-gs-surface text-gs-text'
                        }`}
                      >
                        {trait.name}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {canSeeConnections && (
            <div>
              <button
                type="button"
                aria-expanded={openSections.has('connections')}
                onClick={() => toggleSection('connections')}
                className="flex min-h-[52px] w-full items-center justify-between gap-2 text-left"
              >
                <span className="text-[15px] font-semibold text-gs-text">Family connections</span>
                {openSections.has('connections') ? (
                  <ChevronDown className="h-4 w-4 text-gs-muted shrink-0" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-gs-muted shrink-0" />
                )}
              </button>
              {openSections.has('connections') && (
                <div className="pb-3.5 space-y-2.5">
                  {circleGroups.map((group) => (
                    <div key={group.label} className="flex items-baseline gap-2.5">
                      <span className="w-16 shrink-0 text-[12px] text-gs-muted">{group.label}</span>
                      <div className="flex flex-wrap gap-1.5 min-w-0">
                        {group.entries.map((entry) =>
                          onSelectPerson ? (
                            <button
                              key={`${group.label}-${entry.personId}`}
                              type="button"
                              onClick={() => onSelectPerson(entry.personId)}
                              className="min-h-9 rounded-2xl border border-gs-border bg-gs-bg px-3 py-1 text-[13px] font-semibold text-gs-green hover:bg-gs-green-tint transition text-left"
                            >
                              {entry.name}
                            </button>
                          ) : (
                            <span
                              key={`${group.label}-${entry.personId}`}
                              className="text-[13px] font-medium text-gs-text"
                            >
                              {entry.name}
                            </span>
                          ),
                        )}
                      </div>
                    </div>
                  ))}
                  {branchContextPhrase && (
                    <p className="text-[12px] text-gs-muted">Branch link: {branchContextPhrase}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {canSeeLifeHighlights && (
            <div>
              <button
                type="button"
                aria-expanded={openSections.has('highlights')}
                onClick={() => toggleSection('highlights')}
                className="flex min-h-[52px] w-full items-center justify-between gap-2 text-left"
              >
                <span className="text-[15px] font-semibold text-gs-text">Life highlights</span>
                {openSections.has('highlights') ? (
                  <ChevronDown className="h-4 w-4 text-gs-muted shrink-0" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-gs-muted shrink-0" />
                )}
              </button>
              {openSections.has('highlights') && (
                <ul className="pb-3.5 space-y-2">
                  {node.lifeHighlights!.map((hl) => (
                    <li key={hl.id} className="text-[13px] text-gs-text">
                      <span className="font-bold">{hl.title}</span>
                      {hl.period && <span className="text-gs-muted ml-1.5">({hl.period})</span>}
                      {hl.detail && <p className="text-gs-muted mt-0.5 leading-relaxed">{hl.detail}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {!isBlockedRelative && (
            <div>
              <button
                type="button"
                aria-expanded={openSections.has('stories')}
                onClick={() => toggleSection('stories')}
                className="flex min-h-[52px] w-full items-center justify-between gap-2 text-left"
              >
                <span className="text-[15px] font-semibold text-gs-text">Stories &amp; memories</span>
                {openSections.has('stories') ? (
                  <ChevronDown className="h-4 w-4 text-gs-muted shrink-0" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-gs-muted shrink-0" />
                )}
              </button>
              {openSections.has('stories') && (
                <div className="pb-3.5">
                  <PersonMemoriesPanel
                    variant="modal"
                    hideHeader
                    lockedPersonNumericId={isSelf ? 0 : node.personId}
                    lockedPersonName={isSelf ? 'You' : fullName}
                    lockedPersonLinkedUid={!isSelf ? node.linkedUid || undefined : undefined}
                    selfTreePersonId={isSelf ? node.personId : undefined}
                    onStoriesChanged={() => {
                      onUpdated();
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Suggest trait/fact card for confirmed living adult relatives */}
      {!isSelf && node.isLiving && !isMinorNode && node.relationshipConfidence === 'confirmed' && !isBlockedRelative && (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <p className="text-[14px] font-bold text-gs-text">
              Know a skill, hobby, or fact about {node.firstName}?
            </p>
            <p className="text-[12px] text-gs-muted">
              {!node.hasAccount
                ? `Stays private to you until ${node.firstName} joins GeoSmart.`
                : `Only you and ${node.firstName} see your suggestion until accepted.`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSuggestModalOpen(true)}
            className="min-h-11 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[22px] border border-gs-border bg-gs-bg hover:bg-gs-field text-[13px] font-bold text-gs-text whitespace-nowrap shrink-0 transition"
          >
            <Sparkles className="w-4 h-4 text-gs-green" />
            <span>Suggest edit</span>
          </button>
        </section>
      )}

      {/* Grow Family Branch Popup */}
      {(canAddToSharedBranch || onAddRelativeFor) && extendPopupOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setExtendPopupOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="extend-branch-popup-title"
            className="w-full max-w-sm bg-gs-surface rounded-2xl shadow-2xl border border-gs-border overflow-hidden"
          >
            <div className="border-b border-gs-border bg-gs-surface px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <GitBranchPlus className="w-5 h-5 text-gs-green shrink-0" />
                <div className="min-w-0">
                  <h4 id="extend-branch-popup-title" className="font-bold text-base text-gs-text truncate">
                    Grow family branch
                  </h4>
                  <p className="text-xs text-gs-muted truncate">
                    {canAddToSharedBranch && sharedMeta
                      ? `Connect someone to ${isSelf && sharedMeta.perspectiveMode === 'viewer' ? 'you' : node.firstName} in ${sharedMeta.branchLabel}`
                      : isSelf
                      ? 'Add a relative directly to your profile'
                      : `Connect someone directly to ${node.firstName}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExtendPopupOpen(false)}
                aria-label="Close grow branch dialog"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {!isSharedBranchNode &&
                contributableBranches.length > 0 &&
                onAddRelativeInSharedBranch && (
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-gs-muted">
                      Where should this relative be added?
                    </span>
                    <div className="space-y-1.5">
                      {contributableBranches.map((branch) => {
                        const selected = growTargetKey === branch.branchKey;
                        return (
                          <button
                            key={branch.branchKey}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setGrowTargetKey(branch.branchKey)}
                            className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                              selected
                                ? 'border-gs-green bg-gs-green-tint text-gs-text'
                                : 'border-gs-border bg-gs-bg text-gs-text hover:bg-gs-field'
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-bold">
                                {branch.branchLabel} (shared with {branch.ownerName})
                              </span>
                              <span className="block truncate text-[11px] text-gs-muted">
                                {branch.ownerName} sees them on their tree right away
                              </span>
                            </span>
                            {selected && <Check className="w-4 h-4 text-gs-green shrink-0" />}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-pressed={growTargetKey === 'own'}
                        onClick={() => setGrowTargetKey('own')}
                        className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                          growTargetKey === 'own'
                            ? 'border-gs-green bg-gs-green-tint text-gs-text'
                            : 'border-gs-border bg-gs-bg text-gs-text hover:bg-gs-field'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-bold">
                            My personal tree only
                          </span>
                          <span className="block truncate text-[11px] text-gs-muted">
                            Private to you — not sent to {contributableBranches[0].ownerName}
                          </span>
                        </span>
                        {growTargetKey === 'own' && (
                          <Check className="w-4 h-4 text-gs-green shrink-0" />
                        )}
                      </button>
                    </div>
                  </div>
                )}
              <p className="text-xs leading-relaxed text-gs-muted">
                {canAddToSharedBranch && sharedMeta
                  ? `Choose how this new relative is connected to ${isSelf && sharedMeta.perspectiveMode === 'viewer' ? 'you' : node.firstName}.`
                  : isSelf
                  ? 'Choose which relationship to add to your generation or branch.'
                  : `Choose how this new person is connected to ${node.firstName}.`}
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { rel: 'parent', label: '+ Parent' },
                    { rel: 'spouse', label: '+ Spouse' },
                    { rel: 'sibling', label: '+ Sibling' },
                    { rel: 'child', label: '+ Child' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.rel}
                    type="button"
                    onClick={() => {
                      setExtendPopupOpen(false);
                      onClose();
                      if (canAddToSharedBranch && sharedMeta && onAddRelativeInSharedBranch) {
                        onAddRelativeInSharedBranch(
                          sharedMeta.branchKey,
                          sharedMeta.isBranchOwnerNode ? null : sharedMeta.memberId || null,
                          item.rel,
                        );
                      } else if (
                        !isSharedBranchNode &&
                        growTargetKey !== 'own' &&
                        onAddRelativeInSharedBranch
                      ) {
                        const targetBranch = contributableBranches.find(
                          (b) => b.branchKey === growTargetKey,
                        );
                        if (targetBranch) {
                          let anchorMemberId: string | null = null;
                          if (node.linkedUid && targetBranch.ownerUid === node.linkedUid) {
                            anchorMemberId = null;
                          } else if (isSelf && currentUser?.uid) {
                            anchorMemberId =
                              targetBranch.members.find((bm) => bm.linkedUid === currentUser.uid)
                                ?.id || null;
                          } else if (node.linkedUid) {
                            anchorMemberId =
                              targetBranch.members.find((bm) => bm.linkedUid === node.linkedUid)
                                ?.id || null;
                          } else {
                            const fn = (node.firstName || '').trim().toLowerCase();
                            anchorMemberId =
                              targetBranch.members.find(
                                (bm) => (bm.firstName || '').trim().toLowerCase() === fn,
                              )?.id || null;
                          }
                          onAddRelativeInSharedBranch(
                            targetBranch.branchKey,
                            anchorMemberId,
                            item.rel,
                          );
                          return;
                        }
                        onAddRelativeFor?.(isSelf ? 0 : node.personId, item.rel);
                      } else if (onAddRelativeFor) {
                        onAddRelativeFor(isSelf ? 0 : node.personId, item.rel);
                      }
                    }}
                    className="min-h-12 rounded-xl border border-gs-border bg-gs-bg px-3 text-xs font-semibold text-gs-text hover:bg-gs-green-tint hover:text-gs-green transition whitespace-nowrap"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Invite Living Relative Popup (opened from 3-dot menu) */}
      {!isSelf && !node.hasAccount && node.isLiving && invitePopupOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !inviting) {
              setInvitePopupOpen(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-member-popup-title"
            className="w-full max-w-md bg-gs-surface rounded-2xl shadow-2xl border border-gs-border overflow-hidden flex flex-col max-h-[88vh]"
          >
            <div className="border-b border-gs-border bg-gs-surface px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Share2 className="w-5 h-5 text-gs-green shrink-0" />
                <div className="min-w-0">
                  <h4 id="invite-member-popup-title" className="font-bold text-base text-gs-text truncate">
                    Invite {node.firstName} to GeoSmart
                  </h4>
                  <p className="text-xs text-gs-muted truncate">
                    Share a branch invitation with their chosen permission level
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={inviting}
                onClick={() => setInvitePopupOpen(false)}
                aria-label="Close invite dialog"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-sm text-gs-text">
              <p className="text-xs text-gs-muted leading-relaxed">
                Choose which family branch {node.firstName} can access and their permission level. They will create their own account and choose to accept or decline. You stay the single owner of this branch.
              </p>

              {inviteResults.length > 0 ? (
                <div className="p-3.5 bg-gs-bg rounded-xl border border-gs-border space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gs-border pb-2">
                    <div>
                      <span className="text-xs font-semibold text-gs-muted block">
                        {inviteResults[0].shareMode === 'account'
                          ? inviteResults.length === 1
                            ? 'Shared directly in GeoSmart'
                            : `${inviteResults.length} branches shared in GeoSmart`
                          : inviteResults[0].shareMode === 'email'
                            ? 'Email invitation sent'
                            : 'Invitation ready to share'}
                      </span>
                      <p className="text-xs font-bold text-gs-text">
                        {inviteResults.map((r) => r.branchLabel).join(', ')} · Permission: {formatPermissionLabel(inviteResults[0].permissionLevel)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInviteResults([]);
                        setCopiedField(null);
                      }}
                      className="text-xs font-semibold text-gs-green hover:underline shrink-0"
                    >
                      Share more
                    </button>
                  </div>

                  {inviteResults[0].shareMode === 'account' ? (
                    <div className="rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3.5 space-y-1.5 text-xs text-gs-success-fg">
                      <p className="font-semibold">
                        Delivered directly to <strong className="font-bold">{node.firstName}&apos;s GeoSmart account</strong>
                      </p>
                      <p className="text-gs-text/85 leading-relaxed">
                        {node.firstName} will see {inviteResults.length === 1 ? 'this shared branch' : `all ${inviteResults.length} shared branches`} under Invitations inside GeoSmart — no email, share link, or code needed.
                      </p>
                    </div>
                  ) : inviteResults[0].shareMode === 'email' ? (
                    <div className="rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3.5 space-y-1.5 text-xs text-gs-success-fg">
                      <p className="font-semibold">
                        Sent directly to{' '}
                        <strong className="font-bold">{inviteResults[0].inviteeEmail || 'their account email'}</strong>
                      </p>
                      <p className="text-gs-text/85 leading-relaxed">
                        {node.firstName} will see {inviteResults.length === 1 ? 'this invitation' : `all ${inviteResults.length} invitations`} directly inside GeoSmart when signed in with that email — no share link or code needed.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {inviteResults.map((res, idx) => {
                        const msgText = buildInvitationShareText({
                          inviterName: res.inviterName,
                          personName: res.personName,
                          branchLabel: res.branchLabel,
                          permissionLevel: res.permissionLevel,
                          inviteUrl: res.inviteUrl,
                          inviteCode: res.inviteCode,
                        });
                        const linkKey = `link-${res.inviteId}`;
                        const textKey = `text-${res.inviteId}`;
                        const codeKey = `code-${res.inviteId}`;
                        return (
                          <div
                            key={res.inviteId}
                            className={idx > 0 ? 'pt-3 border-t border-gs-border space-y-2.5' : 'space-y-2.5'}
                          >
                            {inviteResults.length > 1 && (
                              <p className="text-xs font-bold text-gs-text">
                                {idx + 1}. {res.branchLabel}
                              </p>
                            )}
                            <div className="space-y-1">
                              <span className="text-xs font-semibold text-gs-muted block">
                                Invite link
                              </span>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                  type="text"
                                  readOnly
                                  value={res.inviteUrl}
                                  aria-label={`Invitation link for ${res.branchLabel}`}
                                  className="flex-1 px-2.5 py-2 text-xs bg-gs-surface border border-gs-border rounded-lg text-gs-text font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() => copyInviteValue(linkKey, 'link', res.inviteUrl, res)}
                                  className="min-h-11 px-3.5 bg-gs-green text-white rounded-[22px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition shrink-0 whitespace-nowrap"
                                >
                                  {copiedField === linkKey ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                                  <span>{copiedField === linkKey ? 'Link copied' : 'Copy link'}</span>
                                </button>
                              </div>
                            </div>

                            <div className="space-y-1.5">
                              <span className="text-xs font-semibold text-gs-muted block">
                                Share via SMS or WhatsApp
                              </span>
                              <textarea
                                readOnly
                                rows={3}
                                value={msgText}
                                aria-label={`SMS and WhatsApp share message for ${res.branchLabel}`}
                                className="w-full px-2.5 py-2 text-xs bg-gs-surface border border-gs-border rounded-lg text-gs-text resize-none"
                              />
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <button
                                  type="button"
                                  onClick={() => copyInviteValue(textKey, 'text', msgText, res)}
                                  className="min-h-11 px-3 rounded-[22px] border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                                >
                                  {copiedField === textKey ? <Check className="w-3.5 h-3.5 text-gs-green" /> : <Copy className="w-3.5 h-3.5" />}
                                  <span>{copiedField === textKey ? 'Copied text' : 'Copy text'}</span>
                                </button>
                                <a
                                  href={buildWhatsAppShareHref(msgText)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => {
                                    if (currentUser?.uid) {
                                      void recordBranchShareChannelFs(currentUser.uid, {
                                        channel: 'whatsapp',
                                        invitationId: res.inviteId,
                                        branchId: res.branchId,
                                        branchLabel: res.branchLabel,
                                        permissionLevel: res.permissionLevel,
                                        targetName: res.personName,
                                      });
                                    }
                                  }}
                                  className="min-h-11 px-3 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>WhatsApp</span>
                                </a>
                                <a
                                  href={buildSmsShareHref(msgText)}
                                  onClick={() => {
                                    if (currentUser?.uid) {
                                      void recordBranchShareChannelFs(currentUser.uid, {
                                        channel: 'sms',
                                        invitationId: res.inviteId,
                                        branchId: res.branchId,
                                        branchLabel: res.branchLabel,
                                        permissionLevel: res.permissionLevel,
                                        targetName: res.personName,
                                      });
                                    }
                                  }}
                                  className="min-h-11 px-3 rounded-[22px] border border-gs-border bg-gs-green-tint hover:opacity-90 text-gs-green text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>SMS message</span>
                                </a>
                              </div>
                            </div>

                            <div className="flex items-center justify-between pt-2 border-t border-gs-border gap-2">
                              <div>
                                <span className="text-xs font-medium text-gs-muted block">One-time code</span>
                                <span className="font-mono text-sm font-bold text-gs-text tracking-wider">
                                  {res.inviteCode}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => copyInviteValue(codeKey, 'code', res.inviteCode, res)}
                                className="min-h-11 px-3 rounded-[22px] border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-medium text-gs-text inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                {copiedField === codeKey ? <Check className="w-3.5 h-3.5 text-gs-green" /> : <Copy className="w-3.5 h-3.5" />}
                                <span>{copiedField === codeKey ? 'Copied' : 'Copy code'}</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <form onSubmit={handleCreateInvite} className="space-y-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-gs-text">
                        Branches to share{' '}
                        <span className="font-normal text-gs-muted">
                          ({selectedBranchIds.length === 1 && selectedBranchIds[0] === 'all'
                            ? 'Whole Family Tree'
                            : `${selectedBranchIds.length} selected`})
                        </span>
                      </span>
                      {!(selectedBranchIds.length === 1 && selectedBranchIds[0] === 'all') && (
                        <button
                          type="button"
                          onClick={() => setSelectedBranchIds(['all'])}
                          className="text-xs font-semibold text-gs-green hover:underline"
                        >
                          Whole tree
                        </button>
                      )}
                    </div>
                    <div className="max-h-48 overflow-y-auto rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
                      {branchOptions.map((option) => {
                        const checked = selectedBranchIds.includes(option.branchId);
                        return (
                          <label
                            key={option.branchId}
                            className={`flex items-center gap-2.5 px-3 py-2 min-h-11 cursor-pointer transition ${
                              checked ? 'bg-gs-green-tint/70' : 'hover:bg-gs-bg/70'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleNodeBranchSelection(option.branchId)}
                              className="h-4 w-4 rounded border-gs-border accent-gs-green shrink-0"
                            />
                            <span className="text-xs font-medium text-gs-text truncate">
                              {option.branchLabel} ({option.memberCount ?? 0})
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-gs-text mb-1">
                      Permission level
                    </span>
                    <div className="grid grid-cols-3 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                      {(['view', 'add', 'edit'] as BranchPermissionLevel[]).map((level) => (
                        <button
                          key={level}
                          type="button"
                          aria-pressed={permissionLevel === level}
                          onClick={() => setPermissionLevel(level)}
                          className={`min-h-11 rounded-[18px] px-1.5 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                            permissionLevel === level
                              ? 'border border-gs-border bg-gs-surface text-gs-text font-bold'
                              : 'text-gs-muted hover:text-gs-text'
                          }`}
                        >
                          {formatPermissionLabel(level)}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-gs-muted">
                      {describePermissionLevel(permissionLevel)}
                    </p>
                  </div>

                  {isSignedUserNode ? (
                    <div className="rounded-xl border border-gs-success-fg/25 bg-gs-success-bg p-3 text-xs text-gs-success-fg">
                      <p className="font-semibold">
                        Direct in-app share to {node.firstName}&apos;s GeoSmart account
                      </p>
                      <p className="text-gs-text/80 mt-0.5">
                        No email address, invite link, or code is needed.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div>
                        <span className="block text-xs font-semibold text-gs-text mb-1">
                          How to send
                        </span>
                        <div className="grid grid-cols-2 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                          <button
                            type="button"
                            aria-pressed={shareMode === 'link'}
                            onClick={() => setShareMode('link')}
                            className={`min-h-11 rounded-[18px] px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                              shareMode === 'link'
                                ? 'border border-gs-border bg-gs-surface text-gs-text font-bold'
                                : 'text-gs-muted hover:text-gs-text'
                            }`}
                          >
                            Link / SMS / WhatsApp
                          </button>
                          <button
                            type="button"
                            aria-pressed={shareMode === 'email'}
                            onClick={() => setShareMode('email')}
                            className={`min-h-11 rounded-[18px] px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                              shareMode === 'email'
                                ? 'border border-gs-border bg-gs-surface text-gs-text font-bold'
                                : 'text-gs-muted hover:text-gs-text'
                            }`}
                          >
                            Email only
                          </button>
                        </div>
                      </div>

                      {shareMode === 'email' && (
                        <div className="space-y-1">
                          <input
                            type="email"
                            value={inviteeEmail}
                            onChange={(e) => setInviteeEmail(e.target.value)}
                            required
                            maxLength={254}
                            placeholder="Enter their verified email"
                            className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green bg-gs-surface text-gs-text"
                          />
                          <p className="text-[11px] text-gs-muted">
                            Email-only invitations appear directly in their GeoSmart account — no share code or link is generated.
                          </p>
                        </div>
                      )}
                    </>
                  )}

                  {inviteError && <p className="text-xs text-gs-error-fg">{inviteError}</p>}
                  <button
                    type="submit"
                    disabled={inviting || selectedBranchIds.length === 0}
                    className="w-full min-h-11 py-2 bg-gs-green hover:opacity-95 text-white text-xs font-bold rounded-[22px] transition disabled:opacity-60"
                  >
                    {inviting
                      ? 'Sharing...'
                      : isSignedUserNode
                        ? selectedBranchIds.length === 1 && selectedBranchIds[0] === 'all'
                          ? `Share Whole Family Tree with ${node.firstName}`
                          : selectedBranchIds.length === 1
                            ? `Share 1 branch with ${node.firstName}`
                            : `Share ${selectedBranchIds.length} branches with ${node.firstName}`
                        : shareMode === 'link'
                          ? selectedBranchIds.length > 1
                            ? `Create ${selectedBranchIds.length} invite links`
                            : 'Create invite link & message'
                          : selectedBranchIds.length > 1
                            ? `Send ${selectedBranchIds.length} email invitations`
                            : 'Create email invitation'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Focused Edit Popup (Note, Roots & Dates, or Full Details) */}
      {!isSelf && (node.relationshipId || node.personId) && editPopupMode && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !savingEdit) {
              setEditPopupMode(null);
              setEditError(null);
            }
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="member-edit-popup-title"
            onSubmit={handleSaveEdit}
            className="w-full max-w-md bg-gs-surface rounded-2xl shadow-2xl border border-gs-border overflow-hidden flex flex-col max-h-[88vh]"
          >
            <div className="border-b border-gs-border bg-gs-surface px-5 py-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 id="member-edit-popup-title" className="font-bold text-base text-gs-text truncate">
                  {editPopupMode === 'note'
                    ? !editIsLiving
                      ? `Remembering ${node.firstName}`
                      : `Note about ${node.firstName}`
                    : editPopupMode === 'roots_dates'
                    ? `Roots & life dates · ${node.firstName}`
                    : canEditUnclaimedProfile
                    ? `Edit ${node.firstName}'s details`
                    : 'Edit relationship'}
                </h4>
                <p className="text-xs text-gs-muted truncate">
                  {editPopupMode === 'note'
                    ? 'Capture their personality, trade, or a favorite memory'
                    : editPopupMode === 'roots_dates'
                    ? 'Record where they are from and key life dates'
                    : fullName}
                </p>
              </div>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setEditPopupMode(null);
                  setEditError(null);
                }}
                aria-label="Close editor"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-sm text-gs-text">
              {editPopupMode === 'note' && (
                <>
                  <div>
                    <label htmlFor="popup-note-input" className="block text-xs font-semibold text-gs-text mb-1.5">
                      {!editIsLiving ? 'Personal note & life story' : 'Personal note'}
                    </label>
                    <textarea
                      id="popup-note-input"
                      ref={notesTextareaRef}
                      rows={5}
                      maxLength={600}
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      placeholder={
                        !editIsLiving
                          ? `What was ${node.firstName} known for? Share their trade, personality, favorite saying, or resting place…`
                          : `Add a personal note about ${node.firstName}…`
                      }
                      className="w-full px-3.5 py-2.5 text-sm leading-relaxed border border-gs-border rounded-xl bg-gs-surface text-gs-text resize-none focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                    <div className="mt-1.5 flex items-center justify-between text-xs text-gs-muted">
                      <span>{editNotes.length}/600 characters</span>
                      <button
                        type="button"
                        onClick={() => setEditPopupMode('full')}
                        className="font-semibold text-gs-green hover:underline"
                      >
                        Edit full profile instead
                      </button>
                    </div>
                  </div>
                </>
              )}

              {editPopupMode === 'roots_dates' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">
                        Origin Town / City
                      </label>
                      <input
                        ref={firstDateInputRef}
                        type="text"
                        maxLength={120}
                        value={editOriginName}
                        onChange={(e) => setEditOriginName(e.target.value)}
                        placeholder="e.g. Enugu"
                        className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">
                        Origin Country
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={editOriginCountry}
                        onChange={(e) => setEditOriginCountry(e.target.value)}
                        placeholder="e.g. Nigeria"
                        className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">
                        Birth Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={editBirthDate}
                        onChange={(e) => setEditBirthDate(e.target.value)}
                        placeholder="e.g. 1942"
                        className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gs-text mb-1">
                        Passing Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={editDeathDate}
                        onChange={(e) => setEditDeathDate(e.target.value)}
                        placeholder="e.g. 2018"
                        className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gs-text mb-1">
                      Middle / Maiden / Other Names
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={editOtherNames}
                      onChange={(e) => setEditOtherNames(e.target.value)}
                      placeholder="Optional"
                      className="w-full min-h-11 px-3 py-2 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setEditPopupMode('full')}
                      className="text-xs font-semibold text-gs-green hover:underline"
                    >
                      Edit relationship &amp; name too
                    </button>
                  </div>
                </>
              )}

              {editPopupMode === 'full' && (
                <>
                  <div>
                    <span className="block text-xs font-medium text-gs-muted mb-1">
                      Relationship Status
                    </span>
                    <div className="grid grid-cols-2 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                      <button
                        type="button"
                        aria-pressed={editConfidence === 'confirmed'}
                        onClick={() => setEditConfidence('confirmed')}
                        className={`min-h-11 rounded-[18px] px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                          editConfidence === 'confirmed'
                            ? 'bg-gs-green text-white font-bold'
                            : 'text-gs-muted hover:text-gs-text'
                        }`}
                      >
                        Confirmed
                      </button>
                      <button
                        type="button"
                        aria-pressed={editConfidence === 'unconfirmed'}
                        onClick={() => setEditConfidence('unconfirmed')}
                        className={`min-h-11 rounded-[18px] px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                          editConfidence === 'unconfirmed'
                            ? 'bg-gs-warning-bg text-gs-warning-fg font-bold'
                            : 'text-gs-muted hover:text-gs-text'
                        }`}
                      >
                        Unconfirmed
                      </button>
                    </div>
                  </div>

                  {canEditUnclaimedProfile && (
                    <>
                      <div>
                        <span className="block text-xs font-medium text-gs-muted mb-1">Relative Status</span>
                        <div className="grid grid-cols-2 items-stretch gap-1 rounded-[22px] bg-gs-field p-1">
                          <button
                            type="button"
                            onClick={() => setEditIsLiving(true)}
                            className={`min-h-11 rounded-[18px] px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                              editIsLiving ? 'border border-gs-border bg-gs-surface text-gs-text font-bold' : 'text-gs-muted hover:text-gs-text'
                            }`}
                          >
                            Living
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditIsLiving(false)}
                            className={`min-h-11 rounded-[18px] px-2 py-2 text-center text-xs font-semibold leading-tight whitespace-normal transition ${
                              !editIsLiving ? 'border border-gs-border bg-gs-surface text-gs-text font-bold' : 'text-gs-muted hover:text-gs-text'
                            }`}
                          >
                            Deceased (In Memory)
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-gs-muted mb-1">First Name *</label>
                          <input
                            type="text"
                            required
                            maxLength={80}
                            value={editFirstName}
                            onChange={(e) => setEditFirstName(e.target.value)}
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gs-muted mb-1">Last Name *</label>
                          <input
                            type="text"
                            required
                            maxLength={80}
                            value={editLastName}
                            onChange={(e) => setEditLastName(e.target.value)}
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-gs-muted mb-1">Gender</label>
                    <select
                      value={editGender}
                      onChange={(e) => setEditGender(e.target.value)}
                      disabled={!canEditUnclaimedProfile}
                      className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-1.5 text-xs text-gs-text disabled:bg-gs-field disabled:text-gs-muted"
                    >
                      {familyGenderOptions.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                    {!canEditUnclaimedProfile && (
                      <p className="mt-1 text-xs text-gs-muted">Only this account holder can change their gender.</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gs-muted mb-1">Connected to</label>
                    <select
                      value={editAnchorPersonId}
                      onChange={(e) => {
                        const nextAnchorId = Number(e.target.value);
                        setEditAnchorPersonId(nextAnchorId);
                        if (editRelType === 'child') {
                          const nextCandidates = getPartnerCandidatesForAnchor(
                            nextAnchorId,
                            existingMembers,
                            undefined,
                            node.personId,
                          );
                          const hasCurrentCo = nextCandidates.some((c) => c.personId === editCoAnchorPersonId);
                          if (!hasCurrentCo) {
                            setEditCoAnchorPersonId(0);
                          }
                        } else {
                          setEditCoAnchorPersonId(0);
                        }
                      }}
                      className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                    >
                      <option value={0}>You (Your Profile)</option>
                      {existingMembers
                        .filter((m) => {
                          if (m.personId === node.personId) return false;
                          let cursor = m.anchorPersonNumericId || 0;
                          const seen = new Set<number>([m.personId]);
                          while (cursor > 0) {
                            if (cursor === node.personId) return false;
                            if (seen.has(cursor)) break;
                            seen.add(cursor);
                            const next = existingMembers.find((item) => item.personId === cursor);
                            cursor = next?.anchorPersonNumericId || 0;
                          }
                          return true;
                        })
                        .map((m) => (
                          <option key={m.personId} value={m.personId}>
                            {m.firstName} {m.lastName} ({getDisplayRelationshipLabel(m)})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-gs-muted mb-1">
                      Relationship to{' '}
                      {editAnchorPersonId
                        ? existingMembers.find((m) => m.personId === editAnchorPersonId)?.firstName || 'Selected Relative'
                        : 'You'}
                    </label>
                    <select
                      value={editRelType}
                      onChange={(e) => {
                        const nextRel = e.target.value as RelationshipType;
                        setEditRelType(nextRel);
                        if (nextRel !== 'child') {
                          setEditCoAnchorPersonId(0);
                        }
                      }}
                      className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                    >
                      {getRelationshipOptions(editGender).map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>

                  {editRelType === 'child' && (() => {
                    const partnerCandidates = getPartnerCandidatesForAnchor(
                      editAnchorPersonId,
                      existingMembers,
                      undefined,
                      node.personId,
                    );
                    const savedExtra =
                      editCoAnchorPersonId > 0 &&
                      !partnerCandidates.some((c) => c.personId === editCoAnchorPersonId)
                        ? existingMembers.find((m) => m.personId === editCoAnchorPersonId)
                        : undefined;
                    if (partnerCandidates.length === 0 && !savedExtra) return null;
                    return (
                      <div>
                        <label className="block text-xs font-medium text-gs-muted mb-1">
                          Second Parent (Optional)
                        </label>
                        <select
                          value={editCoAnchorPersonId}
                          onChange={(e) => setEditCoAnchorPersonId(Number(e.target.value))}
                          className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                        >
                          <option value={0}>None (single / other parent)</option>
                          {partnerCandidates.map((candidate) => (
                            <option key={candidate.personId} value={candidate.personId}>
                              {candidate.label}
                            </option>
                          ))}
                          {savedExtra && (
                            <option value={savedExtra.personId}>
                              {savedExtra.firstName} {savedExtra.lastName} ({getDisplayRelationshipLabel(savedExtra)})
                            </option>
                          )}
                        </select>
                        <p className="mt-1 text-xs text-gs-muted">
                          Shows both parents together when married or co-parenting; leave &quot;None&quot; for another relationship.
                        </p>
                      </div>
                    );
                  })()}

                  {canEditUnclaimedProfile && !editIsLiving && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-gs-muted mb-1">
                          Middle / Maiden / Other Names
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          value={editOtherNames}
                          onChange={(e) => setEditOtherNames(e.target.value)}
                          placeholder="Optional"
                          className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-gs-muted mb-1">Birth Year / Date</label>
                          <input
                            type="text"
                            maxLength={32}
                            value={editBirthDate}
                            onChange={(e) => setEditBirthDate(e.target.value)}
                            placeholder="e.g. 1942"
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gs-muted mb-1">Passing Year / Date</label>
                          <input
                            type="text"
                            maxLength={32}
                            value={editDeathDate}
                            onChange={(e) => setEditDeathDate(e.target.value)}
                            placeholder="e.g. 2018"
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-gs-muted mb-1">Origin Town / City</label>
                          <input
                            type="text"
                            maxLength={120}
                            value={editOriginName}
                            onChange={(e) => setEditOriginName(e.target.value)}
                            placeholder="e.g. Enugu"
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gs-muted mb-1">Origin Country</label>
                          <input
                            type="text"
                            maxLength={100}
                            value={editOriginCountry}
                            onChange={(e) => setEditOriginCountry(e.target.value)}
                            placeholder="e.g. Nigeria"
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {canEditNotes && (
                    <div>
                      <label className="block text-xs font-medium text-gs-muted mb-1">
                        {!editIsLiving ? 'Life Details & Remembrance Notes' : 'Notes'}
                      </label>
                      <textarea
                        ref={notesTextareaRef}
                        rows={3}
                        maxLength={600}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Life story, resting place, or family memories..."
                        className="w-full px-3 py-2 text-xs border border-gs-border rounded-xl bg-gs-surface text-gs-text resize-none"
                      />
                    </div>
                  )}
                </>
              )}

              {editValidation.errors.length > 0 && (
                <div className="rounded-xl border border-gs-error-fg/20 bg-gs-error-bg p-3 text-xs text-gs-error-fg space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>Impossible family record detected</span>
                  </div>
                  {editValidation.errors.map((err, idx) => (
                    <p key={idx}>{err}</p>
                  ))}
                </div>
              )}

              {editValidation.errors.length === 0 && editValidation.warnings.length > 0 && (
                <div className="rounded-xl border border-gs-warning-fg/20 bg-gs-warning-bg p-3 text-xs text-gs-warning-fg space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Please double-check these dates</span>
                  </div>
                  {editValidation.warnings.map((warn, idx) => (
                    <p key={idx}>{warn}</p>
                  ))}
                </div>
              )}

              {editError && (
                <p className="text-xs text-gs-error-fg font-medium">{editError}</p>
              )}
            </div>

            <div className="px-5 py-3.5 bg-gs-bg border-t border-gs-border flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setEditPopupMode(null);
                  setEditError(null);
                }}
                className="min-h-11 px-4 py-2 rounded-[22px] bg-gs-surface border border-gs-border text-xs font-medium text-gs-text hover:bg-gs-field transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || editValidation.errors.length > 0}
                className="min-h-11 px-4 py-2 rounded-[22px] bg-gs-green hover:opacity-95 text-white text-xs font-bold leading-tight text-center transition disabled:opacity-50"
              >
                {savingEdit
                  ? 'Saving…'
                  : editPopupMode === 'note'
                  ? 'Save note'
                  : editPopupMode === 'roots_dates'
                  ? 'Save details'
                  : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Disconnect Confirmation Popup */}
      {!isSelf && (node.relationshipId || node.personId) && confirmDisconnect && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !disconnecting) {
              setConfirmDisconnect(false);
              setDisconnectError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="disconnect-member-title"
            className="w-full max-w-sm bg-gs-surface rounded-2xl shadow-2xl border border-gs-border p-6 space-y-4"
          >
            <div className="flex items-start gap-2.5 text-gs-error-fg">
              <Trash2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 id="disconnect-member-title" className="text-base font-bold text-gs-text">
                  Disconnect {fullName}?
                </h4>
                <p className="text-xs leading-relaxed text-gs-muted">
                  This will remove {fullName} and their relationship link from your family tree.
                </p>
              </div>
            </div>
            {disconnectError && (
              <p className="text-xs text-gs-error-fg font-medium">{disconnectError}</p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => {
                  setConfirmDisconnect(false);
                  setDisconnectError(null);
                }}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-field px-4 py-2 text-xs font-medium text-gs-text hover:opacity-90 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={async () => {
                  setDisconnecting(true);
                  setDisconnectError(null);
                  try {
                    await onRemove(node.relationshipId || node.personId, fullName);
                    onClose();
                  } catch (err: any) {
                    setDisconnectError(
                      formatFirestoreUiError(
                        err,
                        "We couldn't disconnect this person right now. Check your connection and try again.",
                      ),
                    );
                    setDisconnecting(false);
                  }
                }}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg hover:opacity-90 px-4 py-2 text-xs font-bold leading-tight text-center text-white transition disabled:opacity-50"
              >
                {disconnecting ? 'Disconnecting…' : 'Confirm disconnect'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Block & Hide Relative Confirmation Popup */}
      {canSilentBlock && confirmBlockRelative && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !blockingRelative) {
              setConfirmBlockRelative(false);
              setBlockRelativeError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="block-relative-title"
            className="w-full max-w-sm bg-gs-surface rounded-2xl shadow-2xl border border-gs-border p-6 space-y-4"
          >
            <div className="flex items-start gap-2.5 text-gs-error-fg">
              <EyeOff className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h4 id="block-relative-title" className="text-base font-bold text-gs-text">
                  Hide from &amp; block {fullName}?
                </h4>
                <ul className="text-xs leading-relaxed text-gs-muted space-y-1 list-disc pl-4">
                  <li>{fullName} cannot see your profile, stories, events, or shared branches.</li>
                  <li>They cannot search for, invite, or suggest anything about you.</li>
                  <li>Any active branch access or invitations with them are quietly closed.</li>
                  <li><strong className="text-gs-text">They are never notified.</strong></li>
                </ul>
              </div>
            </div>
            {blockRelativeError && (
              <p className="text-xs text-gs-error-fg font-medium">{blockRelativeError}</p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={blockingRelative}
                onClick={() => {
                  setConfirmBlockRelative(false);
                  setBlockRelativeError(null);
                }}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-field px-4 py-2 text-xs font-medium text-gs-text hover:opacity-90 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={blockingRelative}
                onClick={async () => {
                  if (!currentUser?.uid) return;
                  setBlockingRelative(true);
                  setBlockRelativeError(null);
                  try {
                    const created = await blockRelativeFs(currentUser.uid, {
                      blockedUid: node.linkedUid || undefined,
                      blockedMemberId: targetMemberId || undefined,
                      blockedName: fullName,
                      reason: 'Silently hidden from family profile',
                    });
                    setIsBlockedRelative(true);
                    setBlockedRecordId(created.id);
                    setConfirmBlockRelative(false);
                    onUpdated();
                  } catch (err) {
                    setBlockRelativeError(
                      formatFirestoreUiError(err, 'Could not hide from this relative.'),
                    );
                  } finally {
                    setBlockingRelative(false);
                  }
                }}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg hover:opacity-90 px-4 py-2 text-xs font-bold leading-tight text-center text-white transition disabled:opacity-50"
              >
                {blockingRelative ? 'Hiding…' : 'Hide silently'}
              </button>
            </div>
          </div>
        </div>
      )}

      {currentUser?.uid && suggestModalOpen && (
        <SuggestProfileFactModal
          isOpen={suggestModalOpen}
          onClose={() => setSuggestModalOpen(false)}
          suggesterUid={currentUser.uid}
          node={node}
          onSubmitted={onUpdated}
        />
      )}

      {relFixModalOpen && sharedMeta && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-gs-surface rounded-2xl border border-gs-border shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-gs-border flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-gs-text">Propose relationship correction</h3>
                <p className="text-xs text-gs-muted truncate">
                  Sent to {sharedMeta.ownerName} for review · does not silently change records
                </p>
              </div>
              <button
                type="button"
                aria-label="Close relationship correction form"
                onClick={() => setRelFixModalOpen(false)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitRelFix} className="p-5 space-y-4">
              <div className="rounded-xl border border-gs-border bg-gs-bg px-3.5 py-2.5 text-xs text-gs-muted space-y-0.5">
                <p className="font-semibold text-gs-text">{fullName}</p>
                <p>
                  Current: {getDisplayRelationshipLabel(node)} · {sharedMeta.structuralContextLabel}
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1">
                  Proposed relationship *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={relFixProposed}
                  onChange={(e) => setRelFixProposed(e.target.value)}
                  placeholder="e.g. Aunt (Williams's sister), or Cousin"
                  className="w-full min-h-11 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gs-text mb-1">
                  Note for {sharedMeta.ownerName} (Optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={relFixNote}
                  onChange={(e) => setRelFixNote(e.target.value)}
                  placeholder="Explain who they are connected to or what needs updating..."
                  className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-sm text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green resize-none"
                />
              </div>
              {relFixError && <p className="text-xs text-gs-error-fg">{relFixError}</p>}
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRelFixModalOpen(false)}
                  className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-xs font-semibold text-gs-text hover:bg-gs-field"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={relFixSubmitting}
                  className="min-h-11 rounded-[22px] bg-gs-green hover:opacity-95 px-5 text-xs font-bold text-white disabled:opacity-50"
                >
                  {relFixSubmitting ? 'Sending…' : 'Send proposal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Remove Own Added Relative From Shared Branch Confirmation Popup */}
      {canRemoveOwnSharedBranchMember && sharedMeta && sharedMeta.memberId && confirmRemoveSharedMember && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !removingSharedMember) {
              setConfirmRemoveSharedMember(false);
              setRemoveSharedMemberError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="remove-shared-member-title"
            className="w-full max-w-sm bg-gs-surface rounded-2xl shadow-2xl border border-gs-border p-6 space-y-4"
          >
            <div className="flex items-start gap-2.5 text-gs-error-fg">
              <Trash2 className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h4 id="remove-shared-member-title" className="text-base font-bold text-gs-text">
                  Remove {fullName} from {sharedMeta.branchLabel}?
                </h4>
                <p className="text-xs leading-relaxed text-gs-muted">
                  This removes the entry you added to {sharedMeta.ownerName}&apos;s shared branch and logs the removal in their audit trail.
                </p>
              </div>
            </div>
            {removeSharedMemberError && (
              <p className="text-xs text-gs-error-fg font-medium">{removeSharedMemberError}</p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={removingSharedMember}
                onClick={() => {
                  setConfirmRemoveSharedMember(false);
                  setRemoveSharedMemberError(null);
                }}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-field px-4 py-2 text-xs font-medium text-gs-text hover:opacity-90 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removingSharedMember}
                onClick={async () => {
                  if (!onRemoveSharedBranchMember || !sharedMeta.memberId) return;
                  setRemovingSharedMember(true);
                  setRemoveSharedMemberError(null);
                  try {
                    await onRemoveSharedBranchMember(
                      sharedMeta.branchKey,
                      sharedMeta.permissionId,
                      sharedMeta.memberId,
                      fullName,
                    );
                    setConfirmRemoveSharedMember(false);
                    onClose();
                  } catch (err) {
                    setRemoveSharedMemberError(
                      formatFirestoreUiError(err, 'Could not remove this relative right now.'),
                    );
                  } finally {
                    setRemovingSharedMember(false);
                  }
                }}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg hover:opacity-90 px-4 py-2 text-xs font-bold leading-tight text-center text-white transition disabled:opacity-50"
              >
                {removingSharedMember ? 'Removing…' : 'Remove relative'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leave Shared Branch Confirmation Popup */}
      {canLeaveSharedBranch && sharedMeta && confirmLeaveSharedBranch && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !leavingSharedBranch) {
              setConfirmLeaveSharedBranch(false);
              setLeaveSharedBranchError(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="leave-shared-branch-title"
            className="w-full max-w-sm bg-gs-surface rounded-2xl shadow-2xl border border-gs-border p-6 space-y-4"
          >
            <div className="flex items-start gap-2.5 text-gs-error-fg">
              <LogOut className="w-5 h-5 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h4 id="leave-shared-branch-title" className="text-base font-bold text-gs-text">
                  Leave {sharedMeta.branchLabel}?
                </h4>
                <p className="text-xs leading-relaxed text-gs-muted">
                  You will no longer see {sharedMeta.ownerName}&apos;s shared branch in your family list or tree. Your own private family records and {sharedMeta.ownerName}&apos;s records will not be deleted.
                </p>
              </div>
            </div>
            {leaveSharedBranchError && (
              <p className="text-xs text-gs-error-fg font-medium">{leaveSharedBranchError}</p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={leavingSharedBranch}
                onClick={() => {
                  setConfirmLeaveSharedBranch(false);
                  setLeaveSharedBranchError(null);
                }}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-field px-4 py-2 text-xs font-medium text-gs-text hover:opacity-90 transition disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={leavingSharedBranch}
                onClick={async () => {
                  if (!onLeaveSharedBranch) return;
                  setLeavingSharedBranch(true);
                  setLeaveSharedBranchError(null);
                  try {
                    await onLeaveSharedBranch(
                      sharedMeta.branchKey,
                      sharedMeta.permissionId,
                      sharedMeta.branchLabel,
                      sharedMeta.ownerName,
                    );
                    setConfirmLeaveSharedBranch(false);
                    onClose();
                  } catch (err) {
                    setLeaveSharedBranchError(
                      formatFirestoreUiError(err, 'Could not leave this shared branch right now.'),
                    );
                  } finally {
                    setLeavingSharedBranch(false);
                  }
                }}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-error-fg hover:opacity-90 px-4 py-2 text-xs font-bold leading-tight text-center text-white transition disabled:opacity-50"
              >
                {leavingSharedBranch ? 'Leaving…' : 'Leave branch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
