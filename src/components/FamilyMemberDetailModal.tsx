import React, { useMemo, useRef, useState } from 'react';
import {
  X,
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
  Tag,
  Sparkles,
  UserCheck,
  UserX,
  EyeOff,
  ShieldCheck,
} from 'lucide-react';
import { isUnder18Ymd } from '../lib/age-utils.ts';
import { TRAIT_CATEGORY_LABELS } from '../lib/trait-catalog.ts';
import type {
  BranchPermissionLevel,
  FamilyMemberWithPerson,
  FamilyTreeNode,
  InvitationShareMode,
  RelationshipConfidence,
  RelationshipType,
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
  createFamilyInvitationFs,
  listBlockedRelativesFs,
  recordBranchShareChannelFs,
  unblockRelativeFs,
  updateFamilyRelationshipFs,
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
  onClose: () => void;
  idToken: string | null;
  onUpdated: () => void;
  onRemove: (relationshipId: number, name: string) => void;
  existingMembers?: FamilyMemberWithPerson[];
  onAddRelativeFor?: (anchorPersonId: number, defaultRelType?: RelationshipType) => void;
  onSelectPerson?: (personId: number) => void;
  initialEditOpen?: boolean;
}

export const FamilyMemberDetailModal: React.FC<FamilyMemberDetailModalProps> = ({
  node,
  onClose,
  onUpdated,
  onRemove,
  existingMembers = [],
  onAddRelativeFor,
  onSelectPerson,
  initialEditOpen = false,
}) => {
  const { currentUser } = useAuth();
  if (!node) return null;

  const isSelf = Boolean(node.isSelf);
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
  const [shareMode, setShareMode] = useState<InvitationShareMode>('link');
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    () => branchOptions[0]?.branchId || `person_${node.personId}`,
  );
  const [permissionLevel, setPermissionLevel] = useState<BranchPermissionLevel>('view');
  const [inviteeEmail, setInviteeEmail] = useState('');
  const [inviteResult, setInviteResult] = useState<{
    inviteCode: string;
    inviteId: string;
    inviteUrl: string;
    shareMode: InvitationShareMode;
    branchId: string;
    branchLabel: string;
    permissionLevel: BranchPermissionLevel;
    inviterName: string;
    personName: string;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'link' | 'text' | 'code' | null>(null);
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

  // Suggest trait/fact & relative blocking states
  const [suggestModalOpen, setSuggestModalOpen] = useState(false);
  const [isBlockedRelative, setIsBlockedRelative] = useState(false);
  const [blockedRecordId, setBlockedRecordId] = useState<string | null>(null);
  const [confirmBlockRelative, setConfirmBlockRelative] = useState(false);
  const [blockingRelative, setBlockingRelative] = useState(false);
  const [blockRelativeError, setBlockRelativeError] = useState<string | null>(null);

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
  const targetMemberId = node.memberDocId || matchedMember?.memberDocId || '';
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
      setEditError(err.message || 'Failed to confirm relationship status');
    } finally {
      setConfirmingStatus(false);
    }
  };

  // Generate an invitation for this family member & branch
  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setInviting(true);
    setInviteError(null);

    try {
      const selectedBranch =
        branchOptions.find((option) => option.branchId === selectedBranchId) || branchOptions[0];
      const data = await createFamilyInvitationFs(currentUser.uid, {
        personId: node.personId,
        inviteeEmail: shareMode === 'email' ? inviteeEmail.trim() : '',
        relationshipType: node.relationshipType,
        shareMode,
        branchId: selectedBranch?.branchId || `person_${node.personId}`,
        branchScope: selectedBranch?.branchScope || 'person',
        branchRootPersonId: selectedBranch?.branchRootPersonId ?? node.personId,
        branchLabel: selectedBranch?.branchLabel || `${node.firstName}'s Branch`,
        permissionLevel,
      });
      setInviteResult(data);
      setCopiedField(null);
      onUpdated();
    } catch (err: any) {
      setInviteError(err.message || 'Failed to create invitation');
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
      setEditError(err.message || 'Failed to update relationship');
    } finally {
      setSavingEdit(false);
    }
  };

  const shareMessageText = inviteResult
    ? buildInvitationShareText({
        inviterName: inviteResult.inviterName,
        personName: inviteResult.personName,
        branchLabel: inviteResult.branchLabel,
        permissionLevel: inviteResult.permissionLevel,
        inviteUrl: inviteResult.inviteUrl,
        inviteCode: inviteResult.inviteCode,
      })
    : '';

  const copyInviteValue = (field: 'link' | 'text' | 'code', value: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2500);
    if (currentUser?.uid && inviteResult && (field === 'link' || field === 'text')) {
      void recordBranchShareChannelFs(currentUser.uid, {
        channel: field === 'link' ? 'link' : 'sms',
        invitationId: inviteResult.inviteId,
        branchId: inviteResult.branchId,
        branchLabel: inviteResult.branchLabel,
        permissionLevel: inviteResult.permissionLevel,
        targetName: inviteResult.personName,
      });
    }
  };

  const overflowItems: OverflowMenuItem[] = [];
  if (!isSelf && canEditNotes) {
    overflowItems.push({
      id: 'edit-note',
      label: node.notes ? 'Edit note' : 'Add note',
      icon: <FileText className="w-4 h-4" />,
      onClick: () => openEditPopup('note'),
    });
  }
  if (!isSelf && canEditUnclaimedProfile && !node.isLiving) {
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
  if (!isSelf && (node.relationshipId || node.personId)) {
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
  if (onAddRelativeFor) {
    overflowItems.push({
      id: 'extend-lineage',
      label: 'Grow family branch',
      icon: <GitBranchPlus className="w-4 h-4" />,
      dividerBefore: overflowItems.length > 0,
      onClick: () => {
        setEditPopupMode(null);
        setConfirmDisconnect(false);
        setInvitePopupOpen(false);
        setExtendPopupOpen(true);
      },
    });
  }
  if (!isSelf && !node.hasAccount && node.isLiving && !isMinorNode && !isBlockedRelative) {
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
  if (!isSelf && node.isLiving && !isMinorNode && node.relationshipConfidence === 'confirmed' && !isBlockedRelative) {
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
  if (!isSelf && (node.relationshipId || node.personId)) {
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

  const circleGroups: Array<{ label: string; entries: FamilyCircleEntry[] }> = [
    { label: familyCircle.parents.length === 1 ? 'Parent' : 'Parents', entries: familyCircle.parents },
    { label: familyCircle.spouses.length > 1 ? 'Spouses' : 'Spouse', entries: familyCircle.spouses },
    { label: familyCircle.children.length === 1 ? 'Child' : 'Children', entries: familyCircle.children },
    { label: familyCircle.siblings.length === 1 ? 'Sibling' : 'Siblings', entries: familyCircle.siblings },
  ].filter((group) => group.entries.length > 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Portrait Header */}
        <div className="bg-[#05224C] px-5 sm:px-6 py-5 text-white flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <UserAvatar
              firstName={node.firstName}
              lastName={node.lastName}
              avatarUrl={node.avatarUrl}
              avatarStyle={node.avatarStyle}
              size="lg"
              fallbackClassName="bg-white/15 text-sky-100"
              className="ring-2 ring-white/20 rounded-full"
            />
            <div className="min-w-0">
              <h3 className="font-bold text-xl leading-snug tracking-tight text-white truncate">
                {fullName}
              </h3>
              {node.otherNames && (
                <p className="text-xs text-sky-200/90 truncate">
                  Also known as {node.otherNames}
                </p>
              )}
              <p className="mt-1 text-xs font-medium text-sky-100 capitalize truncate">
                {primarySubtitle}
              </p>
              <p className="text-xs text-sky-200/80 truncate">{lifeOrAccountSubtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0 -mr-1 -mt-1">
            {overflowItems.length > 0 && (
              <OverflowMenu
                label={`Options for ${fullName}`}
                hasIndicatorDot={!isSelf && node.relationshipConfidence === 'unconfirmed'}
                buttonClassName="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
                items={overflowItems}
              />
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close member details"
              className="inline-flex min-h-11 min-w-11 items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1 text-sm text-slate-700">
          {/* Quiet status note when relationship is unconfirmed (confirm via 3-dot menu) */}
          {!isSelf && node.relationshipConfidence === 'unconfirmed' && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 flex items-center gap-2 text-xs font-medium text-amber-900">
              <HelpCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>Relationship marked as unconfirmed — confirm from the menu when verified.</span>
            </div>
          )}

          {isBlockedRelative && (
            <div className="rounded-xl border border-slate-300 bg-slate-100 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-800">
              <div className="flex items-start gap-2">
                <EyeOff className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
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
                className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#05224C] whitespace-nowrap shrink-0"
              >
                {blockingRelative ? 'Removing…' : 'Remove hide'}
              </button>
            </div>
          )}

          {isMinorNode && (
            <div className="rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 flex items-start gap-2.5 text-xs text-sky-950">
              <ShieldCheck className="w-4 h-4 text-[#05224C] shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-[#05224C]">Under-18 Child Profile Protections Active</p>
                <p className="text-sky-900 leading-relaxed">
                  Limited childhood fields only. Invitations, messaging, and kin suggestions are disabled under age 18, and only close family chosen by the parent or guardian can view this child&apos;s profile.
                </p>
              </div>
            </div>
          )}

          {/* 1. Personal Story, Tagline & Character First */}
          {(node.tagline || node.bio || node.notes) && (
            <section className="space-y-2">
              {node.tagline && (isSelf || node.hasAccount) && (
                <p className="text-sm font-medium text-[#05224C]">{node.tagline}</p>
              )}
              {node.bio && (isSelf || node.hasAccount) && (
                <div className="space-y-1">
                  <h4 className="text-xs font-semibold text-slate-500">
                    {isSelf ? 'About you' : `About ${node.firstName}`}
                  </h4>
                  <p className="text-[15px] leading-relaxed text-slate-800 whitespace-pre-line">
                    {node.bio}
                  </p>
                </div>
              )}
              {node.notes && (
                <div className="space-y-1">
                  <h4 className="text-xs font-semibold text-slate-500">
                    {!node.isLiving
                      ? `Remembering ${node.firstName}`
                      : isSelf
                      ? 'Your note'
                      : `Family note about ${node.firstName}`}
                  </h4>
                  <p className="text-[15px] leading-relaxed text-slate-800 whitespace-pre-line">
                    {node.notes}
                  </p>
                </div>
              )}
            </section>
          )}

          {/* 2. Roots, Shared Living Details, Life Dates & Family Circle */}
          <section className="divide-y divide-slate-100 border-y border-slate-100">
            {/* Shared Occupation, Current City, Languages & Traits (linked living relatives only) */}
            {(isSelf || node.hasAccount) &&
              (node.occupation ||
                node.currentCity ||
                (node.languages && node.languages.length > 0) ||
                (node.traits && node.traits.length > 0)) && (
                <div className="py-3 space-y-2.5">
                  {node.occupation && (
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Briefcase className="w-4 h-4 text-[#05224C]/70 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="block text-xs font-medium text-slate-500">Occupation</span>
                        <span className="block text-sm font-medium text-slate-800 mt-0.5">
                          {node.occupation}
                        </span>
                      </div>
                    </div>
                  )}
                  {node.currentCity && (
                    <div className="flex items-start gap-2.5 min-w-0">
                      <MapPin className="w-4 h-4 text-[#05224C]/70 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="block text-xs font-medium text-slate-500">Current city</span>
                        <span className="block text-sm font-medium text-slate-800 mt-0.5">
                          {node.currentCity}
                        </span>
                      </div>
                    </div>
                  )}
                  {node.languages && node.languages.length > 0 && (
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Languages className="w-4 h-4 text-[#05224C]/70 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="block text-xs font-medium text-slate-500">Languages</span>
                        <span className="block text-sm font-medium text-slate-800 mt-0.5">
                          {node.languages.join(', ')}
                        </span>
                      </div>
                    </div>
                  )}
                  {node.traits && node.traits.length > 0 && (
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Tag className="w-4 h-4 text-[#05224C]/70 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <span className="block text-xs font-medium text-slate-500">
                          Traits &amp; interests
                        </span>
                        <div className="flex flex-wrap gap-1.5 mt-1">
                          {node.traits.map((trait) => (
                            <span
                              key={trait.id}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-800"
                            >
                              <span>{trait.name}</span>
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                {TRAIT_CATEGORY_LABELS[trait.category]}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

            {/* Shared Life Highlights */}
            {(isSelf || node.hasAccount) && node.lifeHighlights && node.lifeHighlights.length > 0 && (
              <div className="py-3 space-y-2">
                <span className="block text-xs font-medium text-slate-500">Life highlights</span>
                <ul className="space-y-2">
                  {node.lifeHighlights.map((hl) => (
                    <li key={hl.id} className="text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">{hl.title}</span>
                      {hl.period && <span className="text-slate-500 ml-1.5">({hl.period})</span>}
                      {hl.detail && <p className="text-slate-600 mt-0.5 leading-relaxed">{hl.detail}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Geographic Roots */}
            <div className="py-3 flex items-start gap-2.5 min-w-0">
              <MapPin className="w-4 h-4 text-[#05224C]/70 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <span className="block text-xs font-medium text-slate-500">
                  Geographic roots
                </span>
                <span className="block text-sm font-medium text-slate-800 mt-0.5">
                  {node.placeOfOrigin || 'Not recorded yet'}
                </span>
              </div>
            </div>

            {/* Life Span (for remembered relatives) */}
            {!node.isLiving && (node.birthDate || node.deathDate) && (
              <div className="py-3 grid grid-cols-2 gap-6">
                <div>
                  <span className="block text-xs font-medium text-slate-500">Born</span>
                  <span className="block text-sm font-medium text-slate-800 mt-0.5">
                    {node.birthDate || 'Not recorded'}
                  </span>
                </div>
                <div>
                  <span className="block text-xs font-medium text-slate-500">Passed</span>
                  <span className="block text-sm font-medium text-slate-800 mt-0.5">
                    {node.deathDate || 'Not recorded'}
                  </span>
                </div>
              </div>
            )}

            {/* Family Circle */}
            {(familyCircle.hasAny || branchContextPhrase) && (
              <div className="py-3 space-y-2.5">
                <span className="block text-xs font-medium text-slate-500">
                  Family circle
                </span>
                {circleGroups.length > 0 && (
                  <div className="space-y-2">
                    {circleGroups.map((group) => (
                      <div key={group.label} className="flex items-baseline gap-2.5">
                        <span className="w-16 shrink-0 text-xs text-slate-400">
                          {group.label}
                        </span>
                        <div className="flex flex-wrap gap-1.5 min-w-0">
                          {group.entries.map((entry) =>
                            onSelectPerson ? (
                              <button
                                key={`${group.label}-${entry.personId}`}
                                type="button"
                                onClick={() => onSelectPerson(entry.personId)}
                                className="min-h-8 rounded-lg border border-slate-200 bg-slate-50/80 px-2.5 py-1 text-xs font-medium text-[#05224C] hover:bg-sky-50 hover:border-sky-200 transition text-left"
                              >
                                {entry.name}
                              </button>
                            ) : (
                              <span
                                key={`${group.label}-${entry.personId}`}
                                className="text-xs font-medium text-slate-800"
                              >
                                {entry.name}
                              </span>
                            ),
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {branchContextPhrase && (
                  <p className="text-xs text-slate-500">
                    Branch link: {branchContextPhrase}
                  </p>
                )}
              </div>
            )}
          </section>

          {!isSelf && node.isLiving && !isMinorNode && (
            <section className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold text-slate-900">
                  {isBlockedRelative
                    ? `You are silently hidden from ${node.firstName}`
                    : node.relationshipConfidence === 'unconfirmed'
                      ? `Confirm ${node.firstName}'s relationship to suggest profile additions`
                      : `Know a skill, hobby, or fact about ${node.firstName}?`}
                </p>
                <p className="text-[11px] text-slate-500">
                  {!node.hasAccount
                    ? `Stays private to you until ${node.firstName} joins GeoSmart.`
                    : isBlockedRelative
                      ? 'They cannot see, search for, invite, or suggest anything about you.'
                      : `Only you and ${node.firstName} see your suggestion until accepted.`}
                </p>
              </div>
              {!isBlockedRelative && node.relationshipConfidence === 'confirmed' && (
                <button
                  type="button"
                  onClick={() => setSuggestModalOpen(true)}
                  className="min-h-11 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#05224C] whitespace-nowrap shrink-0 transition"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Suggest trait or fact</span>
                </button>
              )}
            </section>
          )}

          {/* 3. Stories, Photos & Voice Notes */}
          <PersonMemoriesPanel
            variant="modal"
            lockedPersonNumericId={isSelf ? 0 : node.personId}
            lockedPersonName={isSelf ? 'You' : fullName}
            selfTreePersonId={isSelf ? node.personId : undefined}
            onStoriesChanged={() => {
              onUpdated();
            }}
          />

        </div>

        {/* Footer */}
        <div className="bg-slate-50 px-6 py-3 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition"
          >
            Close
          </button>
        </div>
      </div>

      {/* Grow Family Branch Popup (opened from 3-dot menu) */}
      {onAddRelativeFor && extendPopupOpen && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setExtendPopupOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="extend-branch-popup-title"
            className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <GitBranchPlus className="w-5 h-5 text-sky-200 shrink-0" />
                <div className="min-w-0">
                  <h4 id="extend-branch-popup-title" className="font-bold text-base truncate">
                    Grow family branch
                  </h4>
                  <p className="text-xs text-sky-200/90 truncate">
                    {isSelf
                      ? 'Add a relative directly to your profile'
                      : `Connect someone directly to ${node.firstName}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExtendPopupOpen(false)}
                aria-label="Close grow branch dialog"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs leading-relaxed text-slate-600">
                {isSelf
                  ? 'Choose which relationship to add to your generation or branch.'
                  : `Choose how this new person is connected to ${node.firstName}.`}
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setExtendPopupOpen(false);
                    onClose();
                    onAddRelativeFor(isSelf ? 0 : node.personId, 'parent');
                  }}
                  className="min-h-12 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-[#05224C] hover:bg-sky-50 hover:border-sky-200 transition whitespace-nowrap"
                >
                  + Parent
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExtendPopupOpen(false);
                    onClose();
                    onAddRelativeFor(isSelf ? 0 : node.personId, 'spouse');
                  }}
                  className="min-h-12 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-[#05224C] hover:bg-sky-50 hover:border-sky-200 transition whitespace-nowrap"
                >
                  + Spouse
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExtendPopupOpen(false);
                    onClose();
                    onAddRelativeFor(isSelf ? 0 : node.personId, 'sibling');
                  }}
                  className="min-h-12 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-[#05224C] hover:bg-sky-50 hover:border-sky-200 transition whitespace-nowrap"
                >
                  + Sibling
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExtendPopupOpen(false);
                    onClose();
                    onAddRelativeFor(isSelf ? 0 : node.personId, 'child');
                  }}
                  className="min-h-12 rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-[#05224C] hover:bg-sky-50 hover:border-sky-200 transition whitespace-nowrap"
                >
                  + Child
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Invite Living Relative Popup (opened from 3-dot menu) */}
      {!isSelf && !node.hasAccount && node.isLiving && invitePopupOpen && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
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
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]"
          >
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Share2 className="w-5 h-5 text-sky-200 shrink-0" />
                <div className="min-w-0">
                  <h4 id="invite-member-popup-title" className="font-bold text-base truncate">
                    Invite {node.firstName} to GeoSmart
                  </h4>
                  <p className="text-xs text-sky-200/90 truncate">
                    Share a branch invitation with their chosen permission level
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={inviting}
                onClick={() => setInvitePopupOpen(false)}
                aria-label="Close invite dialog"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-sm text-slate-700">
              <p className="text-xs text-slate-600 leading-relaxed">
                Choose which family branch {node.firstName} can access and their permission level. They will create their own account and choose to accept or decline. You stay the single owner of this branch.
              </p>

              {inviteResult ? (
                <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-2">
                    <div>
                      <span className="text-xs font-semibold text-slate-500 block">
                        Invitation ready to share
                      </span>
                      <p className="text-xs font-bold text-[#05224C]">
                        {inviteResult.branchLabel} · Permission: {formatPermissionLabel(inviteResult.permissionLevel)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setInviteResult(null);
                        setCopiedField(null);
                      }}
                      className="text-xs font-semibold text-sky-700 hover:underline"
                    >
                      Create new
                    </button>
                  </div>

                  <div className="space-y-1">
                    <span className="text-xs font-semibold text-slate-500 block">
                      Invite link
                    </span>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        readOnly
                        value={inviteResult.inviteUrl}
                        aria-label="Invitation link"
                        className="flex-1 px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => copyInviteValue('link', inviteResult.inviteUrl)}
                        className="min-h-11 px-3.5 bg-[#05224C] text-white rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#083068] transition shrink-0 whitespace-nowrap"
                      >
                        {copiedField === 'link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                        <span>{copiedField === 'link' ? 'Link copied' : 'Copy link'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-slate-500 block">
                      Share via SMS or WhatsApp
                    </span>
                    <textarea
                      readOnly
                      rows={3}
                      value={shareMessageText}
                      aria-label="SMS and WhatsApp share message"
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-700 resize-none"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => copyInviteValue('text', shareMessageText)}
                        className="min-h-11 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                      >
                        {copiedField === 'text' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedField === 'text' ? 'Copied text' : 'Copy text'}</span>
                      </button>
                      <a
                        href={buildWhatsAppShareHref(shareMessageText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          if (currentUser?.uid) {
                            void recordBranchShareChannelFs(currentUser.uid, {
                              channel: 'whatsapp',
                              invitationId: inviteResult.inviteId,
                              branchId: inviteResult.branchId,
                              branchLabel: inviteResult.branchLabel,
                              permissionLevel: inviteResult.permissionLevel,
                              targetName: inviteResult.personName,
                            });
                          }
                        }}
                        className="min-h-11 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                      <a
                        href={buildSmsShareHref(shareMessageText)}
                        onClick={() => {
                          if (currentUser?.uid) {
                            void recordBranchShareChannelFs(currentUser.uid, {
                              channel: 'sms',
                              invitationId: inviteResult.inviteId,
                              branchId: inviteResult.branchId,
                              branchLabel: inviteResult.branchLabel,
                              permissionLevel: inviteResult.permissionLevel,
                              targetName: inviteResult.personName,
                            });
                          }
                        }}
                        className="min-h-11 px-3 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>SMS message</span>
                      </a>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 gap-2">
                    <div>
                      <span className="text-xs font-medium text-slate-400 block">One-time code</span>
                      <span className="font-mono text-sm font-bold text-[#05224C] tracking-wider">
                        {inviteResult.inviteCode}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyInviteValue('code', inviteResult.inviteCode)}
                      className="min-h-11 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {copiedField === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedField === 'code' ? 'Copied' : 'Copy code'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleCreateInvite} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Family branch to share
                    </label>
                    <select
                      value={selectedBranchId}
                      onChange={(e) => setSelectedBranchId(e.target.value)}
                      className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:ring-2 focus:ring-[#05224C]"
                    >
                      {branchOptions.map((option) => (
                        <option key={option.branchId} value={option.branchId}>
                          {option.branchLabel} ({option.memberCount ?? 0})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1">
                      Permission level
                    </span>
                    <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
                      {(['view', 'add', 'edit'] as BranchPermissionLevel[]).map((level) => (
                        <button
                          key={level}
                          type="button"
                          aria-pressed={permissionLevel === level}
                          onClick={() => setPermissionLevel(level)}
                          className={`min-h-11 rounded-lg px-2 text-xs font-semibold transition ${
                            permissionLevel === level
                              ? 'bg-[#05224C] text-white'
                              : 'text-slate-600 hover:bg-white'
                          }`}
                        >
                          {formatPermissionLabel(level)}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      {describePermissionLevel(permissionLevel)}
                    </p>
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-1">
                      How to send
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
                      <button
                        type="button"
                        aria-pressed={shareMode === 'link'}
                        onClick={() => setShareMode('link')}
                        className={`min-h-11 rounded-lg px-2 text-xs font-semibold transition ${
                          shareMode === 'link'
                            ? 'bg-[#05224C] text-white'
                            : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        Link / SMS / WhatsApp
                      </button>
                      <button
                        type="button"
                        aria-pressed={shareMode === 'email'}
                        onClick={() => setShareMode('email')}
                        className={`min-h-11 rounded-lg px-2 text-xs font-semibold transition ${
                          shareMode === 'email'
                            ? 'bg-[#05224C] text-white'
                            : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        Specific email only
                      </button>
                    </div>
                  </div>

                  {shareMode === 'email' && (
                    <input
                      type="email"
                      value={inviteeEmail}
                      onChange={(e) => setInviteeEmail(e.target.value)}
                      required
                      maxLength={254}
                      placeholder="Enter their verified email"
                      className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-[#05224C] bg-white"
                    />
                  )}

                  {inviteError && <p className="text-xs text-red-600">{inviteError}</p>}
                  <button
                    type="submit"
                    disabled={inviting}
                    className="w-full min-h-11 py-2 bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold rounded-lg transition disabled:opacity-60"
                  >
                    {inviting
                      ? 'Creating invitation...'
                      : shareMode === 'link'
                      ? 'Create invite link & message'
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
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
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
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]"
          >
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 id="member-edit-popup-title" className="font-bold text-base truncate">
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
                <p className="text-xs text-sky-200/90 truncate">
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
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white transition shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1 text-sm text-slate-700">
              {editPopupMode === 'note' && (
                <>
                  <div>
                    <label htmlFor="popup-note-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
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
                      className="w-full px-3.5 py-2.5 text-sm leading-relaxed border border-slate-300 rounded-xl bg-white resize-none focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                    />
                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                      <span>{editNotes.length}/600 characters</span>
                      <button
                        type="button"
                        onClick={() => setEditPopupMode('full')}
                        className="font-semibold text-[#05224C] hover:underline"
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
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Origin Town / City
                      </label>
                      <input
                        ref={firstDateInputRef}
                        type="text"
                        maxLength={120}
                        value={editOriginName}
                        onChange={(e) => setEditOriginName(e.target.value)}
                        placeholder="e.g. Enugu"
                        className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Origin Country
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={editOriginCountry}
                        onChange={(e) => setEditOriginCountry(e.target.value)}
                        placeholder="e.g. Nigeria"
                        className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Birth Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={editBirthDate}
                        onChange={(e) => setEditBirthDate(e.target.value)}
                        placeholder="e.g. 1942"
                        className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Passing Year / Date
                      </label>
                      <input
                        type="text"
                        maxLength={32}
                        value={editDeathDate}
                        onChange={(e) => setEditDeathDate(e.target.value)}
                        placeholder="e.g. 2018"
                        className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Middle / Maiden / Other Names
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={editOtherNames}
                      onChange={(e) => setEditOtherNames(e.target.value)}
                      placeholder="Optional"
                      className="w-full min-h-11 px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setEditPopupMode('full')}
                      className="text-xs font-semibold text-[#05224C] hover:underline"
                    >
                      Edit relationship &amp; name too
                    </button>
                  </div>
                </>
              )}

              {editPopupMode === 'full' && (
                <>
                  <div>
                    <span className="block text-xs font-medium text-slate-600 mb-1">
                      Relationship Status
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
                      <button
                        type="button"
                        aria-pressed={editConfidence === 'confirmed'}
                        onClick={() => setEditConfidence('confirmed')}
                        className={`min-h-11 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                          editConfidence === 'confirmed'
                            ? 'bg-emerald-700 text-white'
                            : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        Confirmed
                      </button>
                      <button
                        type="button"
                        aria-pressed={editConfidence === 'unconfirmed'}
                        onClick={() => setEditConfidence('unconfirmed')}
                        className={`min-h-11 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                          editConfidence === 'unconfirmed'
                            ? 'bg-amber-600 text-white'
                            : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        Unconfirmed
                      </button>
                    </div>
                  </div>

                  {canEditUnclaimedProfile && (
                    <>
                      <div>
                        <span className="block text-xs font-medium text-slate-600 mb-1">Relative Status</span>
                        <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
                          <button
                            type="button"
                            onClick={() => setEditIsLiving(true)}
                            className={`min-h-11 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                              editIsLiving ? 'bg-[#05224C] text-white' : 'text-slate-600 hover:bg-white'
                            }`}
                          >
                            Living
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditIsLiving(false)}
                            className={`min-h-11 rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                              !editIsLiving ? 'bg-[#05224C] text-white' : 'text-slate-600 hover:bg-white'
                            }`}
                          >
                            Deceased (In Memory)
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">First Name *</label>
                          <input
                            type="text"
                            required
                            maxLength={80}
                            value={editFirstName}
                            onChange={(e) => setEditFirstName(e.target.value)}
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">Last Name *</label>
                          <input
                            type="text"
                            required
                            maxLength={80}
                            value={editLastName}
                            onChange={(e) => setEditLastName(e.target.value)}
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Gender</label>
                    <select
                      value={editGender}
                      onChange={(e) => setEditGender(e.target.value)}
                      disabled={!canEditUnclaimedProfile}
                      className="w-full min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs disabled:bg-slate-100 disabled:text-slate-500"
                    >
                      {familyGenderOptions.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                    {!canEditUnclaimedProfile && (
                      <p className="mt-1 text-xs text-slate-500">Only this account holder can change their gender.</p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">Connected to</label>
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
                      className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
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
                    <label className="block text-xs font-medium text-slate-600 mb-1">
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
                      className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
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
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Second Parent (Optional)
                        </label>
                        <select
                          value={editCoAnchorPersonId}
                          onChange={(e) => setEditCoAnchorPersonId(Number(e.target.value))}
                          className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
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
                        <p className="mt-1 text-xs text-slate-500">
                          Shows both parents together when married or co-parenting; leave &quot;None&quot; for another relationship.
                        </p>
                      </div>
                    );
                  })()}

                  {canEditUnclaimedProfile && !editIsLiving && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 mb-1">
                          Middle / Maiden / Other Names
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          value={editOtherNames}
                          onChange={(e) => setEditOtherNames(e.target.value)}
                          placeholder="Optional"
                          className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">Birth Year / Date</label>
                          <input
                            type="text"
                            maxLength={32}
                            value={editBirthDate}
                            onChange={(e) => setEditBirthDate(e.target.value)}
                            placeholder="e.g. 1942"
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">Passing Year / Date</label>
                          <input
                            type="text"
                            maxLength={32}
                            value={editDeathDate}
                            onChange={(e) => setEditDeathDate(e.target.value)}
                            placeholder="e.g. 2018"
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">Origin Town / City</label>
                          <input
                            type="text"
                            maxLength={120}
                            value={editOriginName}
                            onChange={(e) => setEditOriginName(e.target.value)}
                            placeholder="e.g. Enugu"
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-600 mb-1">Origin Country</label>
                          <input
                            type="text"
                            maxLength={100}
                            value={editOriginCountry}
                            onChange={(e) => setEditOriginCountry(e.target.value)}
                            placeholder="e.g. Nigeria"
                            className="w-full min-h-11 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {canEditNotes && (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        {!editIsLiving ? 'Life Details & Remembrance Notes' : 'Notes'}
                      </label>
                      <textarea
                        ref={notesTextareaRef}
                        rows={3}
                        maxLength={600}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Life story, resting place, or family memories..."
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white resize-none"
                      />
                    </div>
                  )}
                </>
              )}

              {editValidation.errors.length > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-red-900">
                    <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    <span>Impossible family record detected</span>
                  </div>
                  {editValidation.errors.map((err, idx) => (
                    <p key={idx}>{err}</p>
                  ))}
                </div>
              )}

              {editValidation.errors.length === 0 && editValidation.warnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>Please double-check these dates</span>
                  </div>
                  {editValidation.warnings.map((warn, idx) => (
                    <p key={idx}>{warn}</p>
                  ))}
                </div>
              )}

              {editError && (
                <p className="text-xs text-red-600 font-medium">{editError}</p>
              )}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setEditPopupMode(null);
                  setEditError(null);
                }}
                className="min-h-11 px-4 rounded-xl bg-white border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-100 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit || editValidation.errors.length > 0}
                className="min-h-11 px-4 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold transition disabled:opacity-50 whitespace-nowrap"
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
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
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
            className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-4"
          >
            <div className="flex items-start gap-2.5 text-red-800">
              <Trash2 className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 id="disconnect-member-title" className="text-base font-bold text-slate-900">
                  Disconnect {fullName}?
                </h4>
                <p className="text-xs leading-relaxed text-slate-600">
                  This will remove {fullName} and their relationship link from your family tree.
                </p>
              </div>
            </div>
            {disconnectError && (
              <p className="text-xs text-red-600 font-medium">{disconnectError}</p>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => {
                  setConfirmDisconnect(false);
                  setDisconnectError(null);
                }}
                className="min-h-11 flex-1 rounded-xl bg-slate-100 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 transition disabled:opacity-50"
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
                    setDisconnectError(err.message || 'Failed to disconnect');
                    setDisconnecting(false);
                  }
                }}
                className="min-h-11 flex-1 rounded-xl bg-red-600 hover:bg-red-700 px-4 py-2 text-xs font-bold text-white transition disabled:opacity-50 whitespace-nowrap"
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
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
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
            className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-4"
          >
            <div className="flex items-start gap-2.5 text-red-800">
              <EyeOff className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <h4 id="block-relative-title" className="text-base font-bold text-slate-900">
                  Hide from &amp; block {fullName}?
                </h4>
                <ul className="text-xs leading-relaxed text-slate-600 space-y-1 list-disc pl-4">
                  <li>{fullName} cannot see your profile, stories, events, or shared branches.</li>
                  <li>They cannot search for, invite, or suggest anything about you.</li>
                  <li>Any active branch access or invitations with them are quietly closed.</li>
                  <li><strong>They are never notified.</strong></li>
                </ul>
              </div>
            </div>
            {blockRelativeError && (
              <p className="text-xs text-red-600 font-medium">{blockRelativeError}</p>
            )}
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                disabled={blockingRelative}
                onClick={() => {
                  setConfirmBlockRelative(false);
                  setBlockRelativeError(null);
                }}
                className="min-h-11 flex-1 rounded-xl bg-slate-100 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 transition disabled:opacity-50"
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
                className="min-h-11 flex-1 rounded-xl bg-red-600 hover:bg-red-700 px-4 py-2 text-xs font-bold text-white transition disabled:opacity-50 whitespace-nowrap"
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
    </div>
  );
};
