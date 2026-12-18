import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext.tsx';
import { useInvitationNotifications } from './InvitationNotificationsContext.tsx';
import {
  X,
  Settings,
  Lock,
  Globe,
  Share2,
  Download,
  Trash2,
  Check,
  Database,
  User,
  RotateCcw,
  UserCheck,
  EyeOff,
  UserX,
  LogOut,
  MapPin,
  ShieldCheck,
  Pencil,
  Eye,
  AlertTriangle,
} from 'lucide-react';
import type {
  BlockedRelativeRecord,
  BranchPermissionLevel,
  BranchPermissionRecord,
  CommunityDirectoryEntry,
  CommunityDirectoryListingFields,
  CommunityMembershipSummary,
  CommunityVerificationTier,
  CommunityWithConnection,
  ConsentRecord,
  FamilyGroup,
  FamilyInvitationRecord,
  FamilyMemberWithPerson,
  FamilyStorySummary,
  FieldVisibilityLevel,
  PersonProfileFieldKey,
  PlaceWithConnection,
  SharingAuditCategory,
  SharingAuditEntry,
  VisibilitySetting,
} from '../types.ts';
import {
  blockRelativeFs,
  exportUserDataFs,
  getFamilyStoriesFs,
  getOwnerBranchPermissionsFs,
  getSentFamilyInvitationsFs,
  getSharingAuditTrailFs,
  getSuggestMeToPeopleFs,
  getUserCommunitiesFs,
  getUserFamilyFs,
  getUserFamilyGroupsFs,
  getUserPlacesFs,
  hideMyCommunityDirectoryListingFs,
  listBlockedRelativesFs,
  listConsentRecordsFs,
  listMyCommunityMembershipsFs,
  revokeBranchPermissionFs,
  revokeConsentRecordFs,
  revokeFamilyInvitationFs,
  saveMyCommunityDirectoryEntryFs,
  setSuggestMeToPeopleFs,
  unblockRelativeFs,
  updateBranchPermissionLevelFs,
  updateFamilyStorySharingFs,
  updateMyStewardProfileNameOptInFs,
  updatePlaceConnectionFs,
  updateProfileFieldVisibilityFs,
  updateUserProfileFs,
  withdrawMyCommunityDirectoryListingFs,
  withdrawOrLeaveCommunityFs,
} from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  DEFAULT_PROFILE_FIELD_VISIBILITY,
  PROFILE_FIELD_KEYS,
  PROFILE_FIELD_LABELS,
  describeFieldAudience,
  formatFieldVisibilityLabel,
  normalizeFieldVisibility,
  type AudienceContext,
} from '../lib/profile-visibility.ts';
import { FieldVisibilityControl } from './FieldVisibilityControl.tsx';
import { formatPermissionLabel } from '../lib/branch-sharing.ts';
import { LanguageSelector } from './LanguageSelector.tsx';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenEditProfile: () => void;
  onOpenDeleteAccount: () => void;
}

function formatStoryKind(kind: FamilyStorySummary['itemKind']): string {
  switch (kind) {
    case 'voice_note':
      return 'Voice note';
    case 'photo':
      return 'Photo';
    case 'video':
      return 'Video';
    default:
      return 'Written story';
  }
}

function formatAuditCategoryLabel(category: SharingAuditCategory): string {
  switch (category) {
    case 'branches':
      return 'Branches';
    case 'memories':
      return 'Memories';
    case 'communities':
      return 'Communities';
    default:
      return 'Profile & places';
  }
}

const DEFAULT_DIR_LISTING_FIELDS: CommunityDirectoryListingFields = {
  showDisplayName: false,
  showMemberType: false,
  showRoleOrCraft: false,
  showSkills: false,
  showLocality: false,
  showHeritageOrigin: false,
  showBio: false,
  showLanguages: false,
  showContactNote: false,
};

function formatVerificationTierLabel(tier: CommunityVerificationTier): string {
  if (tier === 'verified') return 'Verified';
  if (tier === 'community-confirmed') return 'Community-confirmed';
  return 'Self-reported';
}

function formatCommunityLocation(summary: CommunityMembershipSummary): string {
  const src = summary.community || summary.discovery;
  return [src.village, src.district, src.region, src.country]
    .map((part) => (part || '').trim())
    .filter(Boolean)
    .join(', ');
}

function formatCommunityKindLabel(kind: 'village' | 'clan' | 'association'): string {
  if (kind === 'clan') return 'Clan';
  if (kind === 'association') return 'Association';
  return 'Village';
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onOpenEditProfile,
  onOpenDeleteAccount,
}) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();
  const { t } = useTranslation();
  const { alertsEnabled, updateInvitationAlerts } = useInvitationNotifications();
  const [activeSection, setActiveSection] = useState<'privacy' | 'account' | 'preferences' | 'data'>('privacy');

  const [savingProfileVisibility, setSavingProfileVisibility] = useState(false);
  const [privacySuccess, setPrivacySuccess] = useState<string | null>(null);
  const [privacyRecordsLoading, setPrivacyRecordsLoading] = useState(false);
  const [privacyRecordsError, setPrivacyRecordsError] = useState<string | null>(null);

  const [placeConnections, setPlaceConnections] = useState<PlaceWithConnection[]>([]);
  const [communityConnections, setCommunityConnections] = useState<CommunityWithConnection[]>([]);
  const [communityMemberships, setCommunityMemberships] = useState<CommunityMembershipSummary[]>([]);
  const [branchPermissions, setBranchPermissions] = useState<BranchPermissionRecord[]>([]);
  const [sentInvitations, setSentInvitations] = useState<FamilyInvitationRecord[]>([]);
  const [stories, setStories] = useState<FamilyStorySummary[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>([]);
  const [familyGroups, setFamilyGroups] = useState<FamilyGroup[]>([]);
  const [blockedRelatives, setBlockedRelatives] = useState<BlockedRelativeRecord[]>([]);
  const [consentRecords, setConsentRecords] = useState<ConsentRecord[]>([]);
  const [auditEntries, setAuditEntries] = useState<SharingAuditEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState<'all' | SharingAuditCategory>('all');

  // Inline community directory editor & leave-effect confirmation state
  const [editingDirCommunityId, setEditingDirCommunityId] = useState<string | null>(null);
  const [dirDraftListed, setDirDraftListed] = useState(false);
  const [dirDraftFields, setDirDraftFields] = useState<CommunityDirectoryListingFields>({
    ...DEFAULT_DIR_LISTING_FIELDS,
  });
  const [dirDraftDisplayName, setDirDraftDisplayName] = useState('');
  const [dirDraftRoleOrCraft, setDirDraftRoleOrCraft] = useState('');
  const [dirDraftSkills, setDirDraftSkills] = useState('');
  const [dirDraftLocality, setDirDraftLocality] = useState('');
  const [dirDraftHeritageOrigin, setDirDraftHeritageOrigin] = useState('');
  const [dirDraftBio, setDirDraftBio] = useState('');
  const [dirDraftLanguagesText, setDirDraftLanguagesText] = useState('');
  const [dirDraftContactNote, setDirDraftContactNote] = useState('');
  const [leaveConfirmTarget, setLeaveConfirmTarget] = useState<CommunityMembershipSummary | null>(null);

  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [blockMode, setBlockMode] = useState<'tree' | 'email'>('tree');
  const [selectedBlockMemberKey, setSelectedBlockMemberKey] = useState('');
  const [blockEmailInput, setBlockEmailInput] = useState('');
  const [blockEmailName, setBlockEmailName] = useState('');
  const [blockSubmitBusy, setBlockSubmitBusy] = useState(false);
  const [blockSubmitError, setBlockSubmitError] = useState<string | null>(null);

  // Preference toggles
  const [discoveryNotifications, setDiscoveryNotifications] = useState(true);
  const [suggestMeToPeople, setSuggestMeToPeople] = useState(false);
  const [savingSuggestMe, setSavingSuggestMe] = useState(false);
  const [suggestMeError, setSuggestMeError] = useState<string | null>(null);
  const [savingMatchAlerts, setSavingMatchAlerts] = useState(false);
  const [matchAlertsError, setMatchAlertsError] = useState<string | null>(null);

  // Export state
  const [exporting, setExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const loadPrivacyDashboardData = useCallback(async (uid: string) => {
    setPrivacyRecordsLoading(true);
    setPrivacyRecordsError(null);
    try {
      const [
        places,
        communities,
        r2Memberships,
        permissions,
        invitations,
        allStories,
        members,
        groups,
        blocked,
        consents,
        audit,
      ] = await Promise.all([
        getUserPlacesFs(uid),
        getUserCommunitiesFs(uid),
        listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]),
        getOwnerBranchPermissionsFs(uid).catch(() => [] as BranchPermissionRecord[]),
        getSentFamilyInvitationsFs(uid).catch(() => [] as FamilyInvitationRecord[]),
        getFamilyStoriesFs(uid).catch(() => [] as FamilyStorySummary[]),
        getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
        getUserFamilyGroupsFs(uid).catch(() => [] as FamilyGroup[]),
        listBlockedRelativesFs(uid).catch(() => [] as BlockedRelativeRecord[]),
        listConsentRecordsFs(uid).catch(() => [] as ConsentRecord[]),
        getSharingAuditTrailFs(uid).catch(() => [] as SharingAuditEntry[]),
      ]);
      const suggestEnabled = await getSuggestMeToPeopleFs(uid).catch(() => false);
      setSuggestMeToPeople(suggestEnabled);
      setPlaceConnections(places);
      setCommunityConnections(communities);
      setCommunityMemberships(r2Memberships);
      setBranchPermissions(permissions);
      setSentInvitations(invitations);
      setStories(allStories);
      setFamilyMembers(members);
      setFamilyGroups(groups);
      setBlockedRelatives(blocked);
      setConsentRecords(consents);
      setAuditEntries(audit);
    } catch (error) {
      console.error('Failed to load privacy dashboard:', error);
      setPrivacyRecordsError('Could not load all sharing records. Please try again.');
    } finally {
      setPrivacyRecordsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !currentUser?.uid) return;
    void loadPrivacyDashboardData(currentUser.uid);
  }, [isOpen, currentUser?.uid, loadPrivacyDashboardData]);

  const refreshAuditOnly = useCallback(async (uid: string) => {
    const latest = await getSharingAuditTrailFs(uid).catch(() => null);
    if (latest) setAuditEntries(latest);
  }, []);

  const showTemporarySuccess = (message: string) => {
    setPrivacySuccess(message);
    window.setTimeout(() => {
      setPrivacySuccess((prev) => (prev === message ? null : prev));
    }, 3200);
  };

  const profileVisibility: VisibilitySetting = userOverview?.profile?.visibility || 'private';
  const fieldVisibility = useMemo(
    () =>
      normalizeFieldVisibility(
        userOverview?.profile?.fieldVisibility,
        userOverview?.profile?.visibility,
      ),
    [userOverview?.profile?.fieldVisibility, userOverview?.profile?.visibility],
  );

  const connectedRelatives = useMemo(
    () => familyMembers.filter((m) => Boolean(m.hasAccount)),
    [familyMembers],
  );

  const joinedCommunities = useMemo(
    () => communityMemberships.filter((m) => m.membership.status === 'confirmed'),
    [communityMemberships],
  );

  const pendingCommunityRequests = useMemo(
    () => communityMemberships.filter((m) => m.membership.status === 'pending'),
    [communityMemberships],
  );

  const listedDirectoryCount = useMemo(
    () =>
      joinedCommunities.filter(
        (m) => m.community?.status === 'active' && m.myDirectoryEntry?.listed === true,
      ).length,
    [joinedCommunities],
  );

  const communitySharedProfileFields = useMemo(
    () => PROFILE_FIELD_KEYS.filter((k) => fieldVisibility[k] === 'community'),
    [fieldVisibility],
  );

  const audienceContext: AudienceContext = useMemo(
    () => ({
      connectedKinNames: connectedRelatives
        .map((m) => `${m.firstName} ${m.lastName}`.trim())
        .filter(Boolean),
      linkedCommunityNames: Array.from(
        new Set([
          ...joinedCommunities
            .map((m) => (m.community?.name || m.discovery.name).trim())
            .filter(Boolean),
          ...communityConnections.map((c) => c.name.trim()).filter(Boolean),
        ]),
      ),
    }),
    [connectedRelatives, joinedCommunities, communityConnections],
  );

  const connectedAudienceSummary = useMemo(() => {
    if (connectedRelatives.length === 0) {
      return 'no connected family accounts yet (only you can see it right now)';
    }
    const names = connectedRelatives
      .slice(0, 3)
      .map((m) => `${m.firstName} ${m.lastName}`.trim())
      .filter(Boolean);
    const remaining = connectedRelatives.length - names.length;
    if (remaining > 0) {
      return `${connectedRelatives.length} connected relatives (${names.join(', ')}, and ${remaining} more)`;
    }
    return `${connectedRelatives.length} connected ${connectedRelatives.length === 1 ? 'relative' : 'relatives'} (${names.join(', ')})`;
  }, [connectedRelatives]);

  const sharedProfileFieldsCount = useMemo(
    () => PROFILE_FIELD_KEYS.filter((key) => fieldVisibility[key] !== 'private').length,
    [fieldVisibility],
  );

  const activeBranchPermissions = useMemo(
    () => branchPermissions.filter((p) => p.status === 'active'),
    [branchPermissions],
  );

  const pendingInvitations = useMemo(
    () => sentInvitations.filter((inv) => inv.status === 'pending'),
    [sentInvitations],
  );

  const ownedStories = useMemo(
    () => stories.filter((s) => s.isOwner),
    [stories],
  );

  const sharedOwnedStories = useMemo(
    () => ownedStories.filter((s) => s.visibility === 'family'),
    [ownedStories],
  );

  const privateOwnedStoriesCount = ownedStories.length - sharedOwnedStories.length;

  const sharedPlaces = useMemo(
    () => placeConnections.filter((p) => p.visibility !== 'private'),
    [placeConnections],
  );

  const filteredAuditEntries = useMemo(() => {
    if (auditFilter === 'all') return auditEntries;
    return auditEntries.filter((entry) => entry.category === auditFilter);
  }, [auditEntries, auditFilter]);

  if (!isOpen) return null;

  const handleFieldVisibilityChange = async (
    fieldKey: PersonProfileFieldKey,
    nextLevel: FieldVisibilityLevel,
  ) => {
    if (!currentUser?.uid || fieldVisibility[fieldKey] === nextLevel) return;
    setSavingProfileVisibility(true);
    setBusyActionKey(`field:${fieldKey}`);
    setPrivacyRecordsError(null);
    try {
      await updateProfileFieldVisibilityFs(currentUser.uid, fieldKey, nextLevel);
      await Promise.all([refreshOverview(), refreshAuditOnly(currentUser.uid)]);
      showTemporarySuccess(
        `Updated "${PROFILE_FIELD_LABELS[fieldKey]}" privacy to ${formatFieldVisibilityLabel(nextLevel)}.`,
      );
    } catch (err: any) {
      console.error('Error updating profile field privacy:', err);
      setPrivacyRecordsError(
        formatFirestoreUiError(err, 'Could not update this field privacy setting.'),
      );
    } finally {
      setSavingProfileVisibility(false);
      setBusyActionKey(null);
    }
  };

  const handleMakeAllProfilePrivate = async () => {
    if (!currentUser?.uid || sharedProfileFieldsCount === 0) return;
    setSavingProfileVisibility(true);
    setPrivacyRecordsError(null);
    try {
      await updateUserProfileFs(currentUser.uid, {
        fieldVisibility: { ...DEFAULT_PROFILE_FIELD_VISIBILITY },
      });
      await Promise.all([refreshOverview(), refreshAuditOnly(currentUser.uid)]);
      showTemporarySuccess('All profile fields are now private (visible only to you).');
    } catch (err: any) {
      console.error('Error making all profile fields private:', err);
      setPrivacyRecordsError(
        formatFirestoreUiError(err, 'Could not make all profile fields private.'),
      );
    } finally {
      setSavingProfileVisibility(false);
    }
  };

  const handleBranchPermissionChange = async (
    perm: BranchPermissionRecord,
    nextLevel: BranchPermissionLevel,
  ) => {
    if (!currentUser?.uid || nextLevel === perm.permissionLevel) return;
    const key = `perm:${perm.id}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await updateBranchPermissionLevelFs(currentUser.uid, perm.id, nextLevel);
      setBranchPermissions((curr) =>
        curr.map((item) =>
          item.id === perm.id
            ? { ...item, permissionLevel: nextLevel, status: 'active', updatedAt: new Date().toISOString() }
            : item,
        ),
      );
      await refreshAuditOnly(currentUser.uid);
      showTemporarySuccess(
        `Changed ${perm.granteeName}'s access on ${perm.branchLabel} to ${formatPermissionLabel(nextLevel)}.`,
      );
    } catch (err: any) {
      console.error('Failed to change branch permission:', err);
      setPrivacyRecordsError(formatFirestoreUiError(err, 'Could not update branch permission.'));
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleRevokeBranchPermission = async (perm: BranchPermissionRecord) => {
    if (!currentUser?.uid) return;
    const key = `revoke-perm:${perm.id}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await revokeBranchPermissionFs(currentUser.uid, perm.id);
      setBranchPermissions((curr) =>
        curr.map((item) =>
          item.id === perm.id
            ? { ...item, status: 'revoked', revokedAt: new Date().toISOString() }
            : item,
        ),
      );
      await refreshAuditOnly(currentUser.uid);
      showTemporarySuccess(`Revoked ${perm.granteeName}'s access to ${perm.branchLabel}.`);
    } catch (err: any) {
      console.error('Failed to revoke branch permission:', err);
      setPrivacyRecordsError(
        formatFirestoreUiError(err, 'Could not revoke this branch permission.'),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleRevokeInvitation = async (inv: FamilyInvitationRecord) => {
    if (!currentUser?.uid) return;
    const targetId = inv.inviteId || String(inv.id);
    const key = `revoke-inv:${targetId}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await revokeFamilyInvitationFs(currentUser.uid, targetId);
      setSentInvitations((curr) =>
        curr.map((item) =>
          (item.inviteId || String(item.id)) === targetId ? { ...item, status: 'revoked' } : item,
        ),
      );
      await refreshAuditOnly(currentUser.uid);
      showTemporarySuccess(
        `Revoked pending invitation for ${inv.inviteeEmail || inv.personName || 'relative'}.`,
      );
    } catch (err: any) {
      console.error('Failed to revoke invitation:', err);
      setPrivacyRecordsError(formatFirestoreUiError(err, 'Could not revoke this invitation.'));
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleMakeStoryPrivate = async (story: FamilyStorySummary) => {
    if (!currentUser?.uid || story.visibility === 'private') return;
    const key = `story:${story.id}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await updateFamilyStorySharingFs(currentUser.uid, story.id, 'private');
      setStories((curr) =>
        curr.map((item) => (item.id === story.id ? { ...item, visibility: 'private' } : item)),
      );
      await refreshAuditOnly(currentUser.uid);
      showTemporarySuccess(`"${story.title}" is now private (only visible to you).`);
    } catch (err: any) {
      console.error('Failed to update memory privacy:', err);
      setPrivacyRecordsError(formatFirestoreUiError(err, 'Could not make this memory private.'));
    } finally {
      setBusyActionKey(null);
    }
  };

  const handlePlaceVisibilityChange = async (
    place: PlaceWithConnection,
    nextVisibility: VisibilitySetting,
  ) => {
    if (!currentUser?.uid || nextVisibility === place.visibility) return;
    const key = `place:${place.connectionId}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await updatePlaceConnectionFs(currentUser.uid, place.connectionId, {
        name: place.name,
        country: place.country,
        stateRegion: place.stateRegion,
        districtLga: place.districtLga,
        townCity: place.townCity,
        villageLocality: place.villageLocality,
        placeType: place.placeType,
        connectionType: place.connectionType,
        humanLabel: place.humanLabel,
        isCurrent: place.isCurrent,
        notes: place.notes,
        visibility: nextVisibility,
      });
      setPlaceConnections((current) =>
        current.map((item) =>
          item.connectionId === place.connectionId ? { ...item, visibility: nextVisibility } : item,
        ),
      );
      await Promise.all([refreshOverview(), refreshAuditOnly(currentUser.uid)]);
      showTemporarySuccess(
        nextVisibility === 'private'
          ? `${place.name}, ${place.country} is now private.`
          : `Updated sharing for ${place.name}, ${place.country}.`,
      );
    } catch (error: any) {
      console.error('Failed to update place sharing:', error);
      setPrivacyRecordsError(
        formatFirestoreUiError(error, 'Could not update this place sharing setting.'),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleUnblockRelative = async (rel: BlockedRelativeRecord) => {
    if (!currentUser?.uid) return;
    const key = `unblock:${rel.id}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await unblockRelativeFs(currentUser.uid, rel.id || rel.blockedUid);
      setBlockedRelatives((curr) => curr.filter((b) => b.id !== rel.id));
      await refreshAuditOnly(currentUser.uid);
      showTemporarySuccess(`Removed hide & block for ${rel.blockedName}.`);
    } catch (error: unknown) {
      setPrivacyRecordsError(formatFirestoreUiError(error, 'Could not remove hide & block.'));
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleAddBlockedRelative = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setBlockSubmitError(null);
    setBlockSubmitBusy(true);
    try {
      let created: BlockedRelativeRecord;
      if (blockMode === 'tree') {
        const picked = familyMembers.find((m) => m.memberDocId === selectedBlockMemberKey);
        if (!picked) {
          throw new Error('Choose a relative from your family tree.');
        }
        const name = `${picked.firstName} ${picked.lastName}`.trim() || 'Relative';
        created = await blockRelativeFs(currentUser.uid, {
          blockedUid: picked.linkedUid || undefined,
          blockedMemberId: picked.memberDocId,
          blockedName: name,
          reason: 'Hidden silently from Privacy Dashboard',
        });
        setSelectedBlockMemberKey('');
      } else {
        const cleanEmail = blockEmailInput.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw new Error('Enter a valid email address.');
        }
        const name = blockEmailName.trim() || cleanEmail.split('@')[0] || 'Relative';
        created = await blockRelativeFs(currentUser.uid, {
          blockedEmail: cleanEmail,
          blockedName: name,
          reason: 'Hidden silently by email from Privacy Dashboard',
        });
        setBlockEmailInput('');
        setBlockEmailName('');
      }
      await loadPrivacyDashboardData(currentUser.uid);
      showTemporarySuccess(
        `You are now silently hidden from ${created.blockedName}. No notification was sent.`,
      );
    } catch (error: unknown) {
      setBlockSubmitError(formatFirestoreUiError(error, 'Could not hide from this relative.'));
    } finally {
      setBlockSubmitBusy(false);
    }
  };

  const notifyCommunityViewsChanged = () => {
    window.dispatchEvent(new CustomEvent('geosmart:community-privacy-changed'));
  };

  const openDirectoryQuickEditor = (summary: CommunityMembershipSummary) => {
    const entry = summary.myDirectoryEntry;
    const isCommActive = (summary.community?.status || summary.discovery.status) === 'active';
    setEditingDirCommunityId(summary.communityId);
    setDirDraftListed(entry ? entry.listed : isCommActive);
    setDirDraftFields(
      entry
        ? { ...entry.listingFields }
        : {
            ...DEFAULT_DIR_LISTING_FIELDS,
            showDisplayName: true,
            showMemberType: true,
          },
    );
    setDirDraftDisplayName(
      entry?.displayName ||
        summary.membership.personDisplayName ||
        `${userOverview?.person?.firstName || ''} ${userOverview?.person?.lastName || ''}`.trim() ||
        'Member',
    );
    setDirDraftRoleOrCraft(entry?.roleOrCraft || '');
    setDirDraftSkills(entry?.skills || '');
    setDirDraftLocality(entry?.locality || '');
    setDirDraftHeritageOrigin(entry?.heritageOrigin || '');
    setDirDraftBio(entry?.bio || '');
    setDirDraftLanguagesText((entry?.languages || []).join(', '));
    setDirDraftContactNote(entry?.contactNote || '');
  };

  const handleOneTapTurnOffDirectoryField = async (
    summary: CommunityMembershipSummary,
    fieldKey: keyof CommunityDirectoryListingFields,
    fieldLabel: string,
  ) => {
    if (!currentUser?.uid || !summary.myDirectoryEntry) return;
    const entry = summary.myDirectoryEntry;
    const key = `dir-field:${summary.communityId}:${fieldKey}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      const nextFields: CommunityDirectoryListingFields = {
        ...entry.listingFields,
        [fieldKey]: false,
      };
      const updated = await saveMyCommunityDirectoryEntryFs(currentUser.uid, summary.communityId, {
        listed: entry.listed,
        listingFields: nextFields,
        displayName: entry.displayName,
        skills: entry.skills,
        roleOrCraft: entry.roleOrCraft,
        locality: entry.locality,
        heritageOrigin: entry.heritageOrigin,
        bio: entry.bio,
        languages: entry.languages,
        contactNote: entry.contactNote,
      });
      setCommunityMemberships((curr) =>
        curr.map((item) =>
          item.communityId === summary.communityId ? { ...item, myDirectoryEntry: updated } : item,
        ),
      );
      await refreshAuditOnly(currentUser.uid);
      notifyCommunityViewsChanged();
      showTemporarySuccess(
        `Removed "${fieldLabel}" from your listing in ${summary.community?.name || summary.discovery.name}.`,
      );
    } catch (error: unknown) {
      setPrivacyRecordsError(formatFirestoreUiError(error, 'Could not update your directory field.'));
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleSaveDirectoryQuickEditor = async (
    e: React.FormEvent,
    summary: CommunityMembershipSummary,
  ) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    const key = `dir-save:${summary.communityId}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      const isCommActive = (summary.community?.status || summary.discovery.status) === 'active';
      const parsedLanguages = dirDraftLanguagesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const updated = await saveMyCommunityDirectoryEntryFs(currentUser.uid, summary.communityId, {
        listed: isCommActive && dirDraftListed,
        listingFields: dirDraftFields,
        displayName: dirDraftDisplayName,
        skills: dirDraftSkills,
        roleOrCraft: dirDraftRoleOrCraft,
        locality: dirDraftLocality,
        heritageOrigin: dirDraftHeritageOrigin,
        bio: dirDraftBio,
        languages: parsedLanguages,
        contactNote: dirDraftContactNote,
      });
      setCommunityMemberships((curr) =>
        curr.map((item) =>
          item.communityId === summary.communityId ? { ...item, myDirectoryEntry: updated } : item,
        ),
      );
      setEditingDirCommunityId(null);
      await refreshAuditOnly(currentUser.uid);
      notifyCommunityViewsChanged();
      showTemporarySuccess(
        updated.listed
          ? `Updated what is listed about you in ${summary.community?.name || summary.discovery.name}.`
          : `Saved hidden directory preferences for ${summary.community?.name || summary.discovery.name}.`,
      );
    } catch (error: unknown) {
      setPrivacyRecordsError(
        formatFirestoreUiError(error, 'Could not save your community directory preferences.'),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleToggleDirectoryListed = async (
    summary: CommunityMembershipSummary,
    nextListed: boolean,
  ) => {
    if (!currentUser?.uid) return;
    const key = `dir-toggle:${summary.communityId}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      const commName = summary.community?.name || summary.discovery.name;
      if (!nextListed) {
        await hideMyCommunityDirectoryListingFs(currentUser.uid, summary.communityId);
        setCommunityMemberships((curr) =>
          curr.map((item) =>
            item.communityId === summary.communityId && item.myDirectoryEntry
              ? { ...item, myDirectoryEntry: { ...item.myDirectoryEntry, listed: false } }
              : item,
          ),
        );
        showTemporarySuccess(
          `Hid your directory listing in ${commName}. Confirmed members can no longer see you in the directory.`,
        );
      } else {
        const entry = summary.myDirectoryEntry;
        const fields = entry?.listingFields || {
          ...DEFAULT_DIR_LISTING_FIELDS,
          showDisplayName: true,
          showMemberType: true,
        };
        const updated = await saveMyCommunityDirectoryEntryFs(currentUser.uid, summary.communityId, {
          listed: true,
          listingFields: fields,
          displayName: entry?.displayName || summary.membership.personDisplayName,
          skills: entry?.skills || '',
          roleOrCraft: entry?.roleOrCraft || '',
          locality: entry?.locality || '',
          heritageOrigin: entry?.heritageOrigin || '',
          bio: entry?.bio || '',
          languages: entry?.languages || [],
          contactNote: entry?.contactNote || '',
        });
        setCommunityMemberships((curr) =>
          curr.map((item) =>
            item.communityId === summary.communityId ? { ...item, myDirectoryEntry: updated } : item,
          ),
        );
        showTemporarySuccess(`Your chosen fields are now listed in ${commName}'s directory.`);
      }
      await refreshAuditOnly(currentUser.uid);
      notifyCommunityViewsChanged();
    } catch (error: unknown) {
      setPrivacyRecordsError(
        formatFirestoreUiError(error, 'Could not change your community directory visibility.'),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleWithdrawDirectoryListing = async (summary: CommunityMembershipSummary) => {
    if (!currentUser?.uid) return;
    const key = `dir-withdraw:${summary.communityId}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await withdrawMyCommunityDirectoryListingFs(currentUser.uid, summary.communityId);
      setCommunityMemberships((curr) =>
        curr.map((item) =>
          item.communityId === summary.communityId ? { ...item, myDirectoryEntry: null } : item,
        ),
      );
      if (editingDirCommunityId === summary.communityId) {
        setEditingDirCommunityId(null);
      }
      await refreshAuditOnly(currentUser.uid);
      notifyCommunityViewsChanged();
      showTemporarySuccess(
        `Withdrew and removed your directory listing from ${summary.community?.name || summary.discovery.name}.`,
      );
    } catch (error: unknown) {
      setPrivacyRecordsError(
        formatFirestoreUiError(error, 'Could not withdraw your community directory listing.'),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleToggleStewardNameOptIn = async (
    summary: CommunityMembershipSummary,
    showNameOnProfile: boolean,
  ) => {
    if (!currentUser?.uid) return;
    const key = `steward-name:${summary.communityId}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await updateMyStewardProfileNameOptInFs(
        currentUser.uid,
        summary.communityId,
        showNameOnProfile,
      );
      await Promise.all([
        loadPrivacyDashboardData(currentUser.uid),
      ]);
      notifyCommunityViewsChanged();
      showTemporarySuccess(
        showNameOnProfile
          ? `Your steward name is now shown on ${summary.community?.name || summary.discovery.name}'s profile.`
          : `Hid your steward name from ${summary.community?.name || summary.discovery.name}'s profile.`,
      );
    } catch (error: unknown) {
      setPrivacyRecordsError(
        formatFirestoreUiError(error, 'Could not update your steward profile name preference.'),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleConfirmLeaveCommunity = async (summary: CommunityMembershipSummary) => {
    if (!currentUser?.uid) return;
    const key = `leave-comm:${summary.communityId}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      const wasPending = summary.membership.status === 'pending';
      const commName = summary.community?.name || summary.discovery.name;
      await withdrawOrLeaveCommunityFs(currentUser.uid, summary.communityId);
      setLeaveConfirmTarget(null);
      if (editingDirCommunityId === summary.communityId) {
        setEditingDirCommunityId(null);
      }
      await Promise.all([loadPrivacyDashboardData(currentUser.uid), refreshOverview()]);
      notifyCommunityViewsChanged();
      showTemporarySuccess(
        wasPending
          ? `Withdrew your request to join ${commName}.`
          : `You left ${commName}. You were removed from its register, directory, and counts while your personal and family records stayed intact.`,
      );
    } catch (error: unknown) {
      setPrivacyRecordsError(
        formatFirestoreUiError(error, 'Could not leave this community right now.'),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleRevokeConsentRecord = async (consent: ConsentRecord) => {
    if (!currentUser?.uid || consent.status === 'revoked') return;
    if (consent.scope === 'community_membership') {
      const matched = communityMemberships.find(
        (m) => m.communityId === consent.storyId && m.membership.status !== 'left',
      );
      if (matched) {
        setLeaveConfirmTarget(matched);
        return;
      }
    }
    const key = `consent:${consent.id}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await revokeConsentRecordFs(currentUser.uid, consent.id);
      const nowIso = new Date().toISOString();
      setConsentRecords((curr) =>
        curr.map((c) => (c.id === consent.id ? { ...c, status: 'revoked', revokedAtIso: nowIso } : c)),
      );
      setStories((curr) =>
        curr.map((s) =>
          s.elderConsentId === consent.id
            ? { ...s, visibility: 'private', elderConsentRevoked: true }
            : s,
        ),
      );
      await Promise.all([refreshAuditOnly(currentUser.uid), loadPrivacyDashboardData(currentUser.uid)]);
      notifyCommunityViewsChanged();
      showTemporarySuccess(
        consent.scope === 'community_membership'
          ? 'Withdrew consent and left the community. Your personal and family records remain untouched.'
          : `Revoked elder dictation permission from ${consent.subjectName}. Any linked story is now private.`,
      );
    } catch (error: unknown) {
      setPrivacyRecordsError(
        formatFirestoreUiError(error, 'Could not revoke this consent record.'),
      );
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleToggleMatchAlerts = async () => {
    setSavingMatchAlerts(true);
    setMatchAlertsError(null);
    try {
      await updateInvitationAlerts(!alertsEnabled);
    } catch (error) {
      console.error('Error updating invitation alerts:', error);
      setMatchAlertsError('Could not save this preference. Please try again.');
    } finally {
      setSavingMatchAlerts(false);
    }
  };

  const handleExportData = async () => {
    if (!currentUser?.uid) return;
    setExporting(true);
    setExportSuccess(null);
    setExportError(null);
    try {
      const exportData = await exportUserDataFs(currentUser.uid);
      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStamp = new Date().toISOString().slice(0, 10);
      a.download = `geosmart-full-export-${dateStamp}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setExportSuccess('Full data archive downloaded.');
      window.setTimeout(() => setExportSuccess(null), 4000);
    } catch (err: any) {
      console.error('Error exporting data:', err);
      setExportError(
        formatFirestoreUiError(err, 'Could not prepare your data export. Please try again.'),
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        {/* Header */}
        <div className="shrink-0 bg-[#05224C] px-4 sm:px-6 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-sky-300 shrink-0">
              <Settings className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="settings-modal-title" className="font-bold text-base truncate">
                {t('settings.title')}
              </h3>
              <p className="text-xs text-sky-200 truncate">
                {t('settings.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label={t('settings.close')}
            onClick={onClose}
            className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="shrink-0 flex border-b border-slate-200 bg-slate-50/70 px-4 sm:px-6 pt-2.5 space-x-1 overflow-x-auto text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveSection('privacy')}
            className={`whitespace-nowrap shrink-0 pb-2.5 px-3 border-b-2 transition ${
              activeSection === 'privacy'
                ? 'border-[#05224C] text-[#05224C]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t('settings.tabPrivacy')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('data')}
            className={`whitespace-nowrap shrink-0 pb-2.5 px-3 border-b-2 transition ${
              activeSection === 'data'
                ? 'border-[#05224C] text-[#05224C]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t('settings.tabData')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('account')}
            className={`whitespace-nowrap shrink-0 pb-2.5 px-3 border-b-2 transition ${
              activeSection === 'account'
                ? 'border-[#05224C] text-[#05224C]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t('settings.tabAccount')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('preferences')}
            className={`whitespace-nowrap shrink-0 pb-2.5 px-3 border-b-2 transition ${
              activeSection === 'preferences'
                ? 'border-[#05224C] text-[#05224C]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t('settings.tabPreferences')}
          </button>
        </div>

        {/* Section Contents */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* 1. Privacy Dashboard */}
          {activeSection === 'privacy' && (
            <div className="space-y-6">
              {privacySuccess && (
                <div
                  role="status"
                  className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center space-x-2"
                >
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{privacySuccess}</span>
                </div>
              )}

              {privacyRecordsError && (
                <p className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700" role="alert">
                  {privacyRecordsError}
                </p>
              )}

              {/* Summary Overview */}
              <div className="grid grid-cols-2 sm:grid-cols-5 border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/50">
                <div className="p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Your Profile</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                    {sharedProfileFieldsCount === 0
                      ? 'All private'
                      : `${sharedProfileFieldsCount} of ${PROFILE_FIELD_KEYS.length} shared`}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {sharedProfileFieldsCount === 0
                      ? 'Only you'
                      : 'Per-field controls'}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Shared Branches</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                    {activeBranchPermissions.length} active
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {pendingInvitations.length} pending {pendingInvitations.length === 1 ? 'invite' : 'invites'}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Shared Memories</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                    {sharedOwnedStories.length} shared
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {privateOwnedStoriesCount} private
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Shared Places</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                    {sharedPlaces.length} of {placeConnections.length}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {profileVisibility === 'private' && sharedPlaces.length > 0 ? 'Paused by private profile' : 'Places you added'}
                  </p>
                </div>
                <div className="p-3.5 col-span-2 sm:col-span-1">
                  <p className="text-[11px] font-medium text-slate-500">Communities</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
                    {joinedCommunities.length} joined
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {listedDirectoryCount} in directory
                    {pendingCommunityRequests.length > 0 ? ` · ${pendingCommunityRequests.length} pending` : ''}
                  </p>
                </div>
              </div>

              {/* A. Per-Field Profile Privacy */}
              <section className="space-y-3 border-t border-slate-200 pt-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900">Your Profile Fields &amp; Who Sees Them</h4>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Every profile field defaults to Private. Change or revoke sharing for any field below in one tap. Nothing is ever listed on public search engines.
                    </p>
                  </div>
                  {sharedProfileFieldsCount > 0 && (
                    <button
                      type="button"
                      disabled={savingProfileVisibility}
                      onClick={() => void handleMakeAllProfilePrivate()}
                      className="min-h-10 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
                    >
                      {savingProfileVisibility ? 'Updating…' : 'Make all private'}
                    </button>
                  )}
                </div>

                <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                  {PROFILE_FIELD_KEYS.map((key) => {
                    const level = fieldVisibility[key];
                    const isUpdating = busyActionKey === `field:${key}`;
                    return (
                      <li
                        key={key}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-semibold text-slate-900">
                            {PROFILE_FIELD_LABELS[key]}
                          </p>
                          <p className="text-[11px] text-slate-600 leading-snug">
                            {describeFieldAudience(level, audienceContext)}
                          </p>
                        </div>
                        <div className="shrink-0">
                          <FieldVisibilityControl
                            fieldLabel={PROFILE_FIELD_LABELS[key]}
                            value={level}
                            disabled={savingProfileVisibility || isUpdating}
                            onChange={(nextLevel) => void handleFieldVisibilityChange(key, nextLevel)}
                            showAudienceText={false}
                            compact
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>

              {/* B. Shared Family Branches & Pending Invitations */}
              <section className="space-y-3 border-t border-slate-200 pt-5">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Shared Family Branches &amp; Access</h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Every person you have given branch access to, what they can do, and any open invitations you can cancel in one tap.
                  </p>
                </div>

                {privacyRecordsLoading ? (
                  <p className="text-xs text-slate-500 py-2">Loading shared branches and invitations…</p>
                ) : activeBranchPermissions.length === 0 && pendingInvitations.length === 0 ? (
                  <p className="text-xs text-slate-600 py-2">
                    You have not shared any family branches or sent pending invitations. Everything in your family tree stays private to you.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                    {activeBranchPermissions.map((perm) => {
                      const isChanging = busyActionKey === `perm:${perm.id}`;
                      const isRevoking = busyActionKey === `revoke-perm:${perm.id}`;
                      const permPlain =
                        perm.permissionLevel === 'edit'
                          ? 'Can view, add, and edit relatives in this branch'
                          : perm.permissionLevel === 'add'
                            ? 'Can view this branch and add relatives'
                            : 'Can view this branch only (read-only)';
                      return (
                        <li
                          key={perm.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-slate-900">
                              {perm.branchLabel} · Shared with {perm.granteeName || 'Connected relative'}
                            </p>
                            <p className="text-[11px] text-slate-600">{permPlain}</p>
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              Access active since {new Date(perm.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              aria-label={`Permission level for ${perm.granteeName} on ${perm.branchLabel}`}
                              value={perm.permissionLevel}
                              disabled={isChanging || isRevoking}
                              onChange={(e) =>
                                void handleBranchPermissionChange(
                                  perm,
                                  e.target.value as BranchPermissionLevel,
                                )
                              }
                              className="min-h-10 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:opacity-60"
                            >
                              <option value="view">View only</option>
                              <option value="add">View &amp; add</option>
                              <option value="edit">View, add &amp; edit</option>
                            </select>
                            <button
                              type="button"
                              disabled={isChanging || isRevoking}
                              onClick={() => void handleRevokeBranchPermission(perm)}
                              className="min-h-10 px-3 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
                            >
                              {isRevoking ? 'Revoking…' : 'Revoke access'}
                            </button>
                          </div>
                        </li>
                      );
                    })}

                    {pendingInvitations.map((inv) => {
                      const invKey = inv.inviteId || String(inv.id);
                      const isRevokingInv = busyActionKey === `revoke-inv:${invKey}`;
                      const recipientText = inv.inviteeEmail
                        ? inv.inviteeEmail
                        : `${inv.personName} (via invitation link)`;
                      const modeText =
                        inv.shareMode === 'link' ? 'Pending shareable link' : 'Pending email invitation';
                      return (
                        <li
                          key={invKey}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/40"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-slate-900">
                              {inv.branchLabel || 'Whole Family Tree'} · Invited {recipientText}
                            </p>
                            <p className="text-[11px] text-slate-600">
                              {modeText} · Will grant {formatPermissionLabel(inv.permissionLevel)} access if accepted
                            </p>
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              Sent {new Date(inv.createdAt).toLocaleDateString()} · Expires{' '}
                              {new Date(inv.expiresAt).toLocaleDateString()}
                            </p>
                          </div>
                          <div className="flex items-center shrink-0">
                            <button
                              type="button"
                              disabled={isRevokingInv}
                              onClick={() => void handleRevokeInvitation(inv)}
                              className="min-h-10 px-3 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
                            >
                              {isRevokingInv ? 'Revoking…' : 'Revoke invite'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* C. Shared Stories, Photos & Voice Notes */}
              <section className="space-y-3 border-t border-slate-200 pt-5">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Shared Stories, Photos &amp; Voice Notes
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Items you shared can be viewed and played (read-only) by {connectedAudienceSummary}. Everything else stays private to you.
                  </p>
                </div>

                {privacyRecordsLoading ? (
                  <p className="text-xs text-slate-500 py-2">Loading shared memories…</p>
                ) : sharedOwnedStories.length === 0 ? (
                  <p className="text-xs text-slate-600 py-1">
                    None of your stories, photos, or voice notes are shared right now.
                    {privateOwnedStoriesCount > 0 && (
                      <span className="text-slate-500 tabular-nums">
                        {' '}
                        All {privateOwnedStoriesCount} saved items remain private to you.
                      </span>
                    )}
                  </p>
                ) : (
                  <div className="space-y-2">
                    <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                      {sharedOwnedStories.map((story) => {
                        const isUpdatingStory = busyActionKey === `story:${story.id}`;
                        return (
                          <li
                            key={story.id}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {story.title} · {formatStoryKind(story.itemKind)}
                                {story.personName ? ` for ${story.personName}` : ''}
                              </p>
                              <p className="text-[11px] text-slate-600">
                                Shared with: {connectedRelatives.length > 0 ? `${connectedRelatives.length} connected ${connectedRelatives.length === 1 ? 'relative' : 'relatives'}` : 'Connected family (when linked)'} · Permission: View &amp; play only
                              </p>
                              <p className="text-[11px] text-slate-400 tabular-nums">
                                Added {new Date(story.createdAt).toLocaleDateString()}
                                {story.language ? ` · Language: ${story.language}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={isUpdatingStory}
                              onClick={() => void handleMakeStoryPrivate(story)}
                              className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
                            >
                              {isUpdatingStory ? 'Updating…' : 'Make private'}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {privateOwnedStoriesCount > 0 && (
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {privateOwnedStoriesCount} additional{' '}
                        {privateOwnedStoriesCount === 1 ? 'memory' : 'memories'} are private and visible only to you.
                      </p>
                    )}
                  </div>
                )}
              </section>

              {/* D. Place Sharing */}
              <section className="space-y-3 border-t border-slate-200 pt-5">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Place Connections</h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    A place appears in connected family views (read-only) only when both your profile and that place allow sharing.
                  </p>
                </div>

                {privacyRecordsLoading ? (
                  <p className="text-xs text-slate-500 py-2">Loading your place connections…</p>
                ) : placeConnections.length === 0 ? (
                  <p className="text-xs text-slate-500">You have no connected place records.</p>
                ) : (
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                    {placeConnections.map((place) => {
                      const isSavingPlace = busyActionKey === `place:${place.connectionId}`;
                      const audienceText =
                        place.visibility === 'private'
                          ? 'Only you can see this place'
                          : profileVisibility === 'private'
                            ? 'Marked shared, but hidden while your Profile is Private'
                            : `Visible (read-only) to ${connectedRelatives.length > 0 ? 'connected family' : 'connected family when linked'}`;
                      return (
                        <li
                          key={place.connectionId}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {place.name}, {place.country} · {place.humanLabel || place.connectionType}
                            </p>
                            <p className="text-[11px] text-slate-600">{audienceText}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <select
                              aria-label={`Sharing for ${place.name}, ${place.country}`}
                              value={place.visibility}
                              disabled={isSavingPlace}
                              onChange={(event) =>
                                void handlePlaceVisibilityChange(
                                  place,
                                  event.target.value as VisibilitySetting,
                                )
                              }
                              className="min-h-10 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 disabled:opacity-60"
                            >
                              <option value="private">Private (only you)</option>
                              <option value="shared">Shared with family</option>
                              <option value="public">Public (connected family)</option>
                            </select>
                            {place.visibility !== 'private' && (
                              <button
                                type="button"
                                disabled={isSavingPlace}
                                onClick={() => void handlePlaceVisibilityChange(place, 'private')}
                                className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
                              >
                                Make private
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* E. Communities Joined, Directory Listings & Visibility Controls */}
              <section className="space-y-3 border-t border-slate-200 pt-5">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    Communities Joined &amp; Directory Listings
                  </h4>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    See every community you joined, what is listed about you, who can see it, and change or withdraw any listing in one tap. Leaving a community removes you from its register, directory, and counts while keeping your personal and family records safe.
                  </p>
                </div>

                {privacyRecordsLoading ? (
                  <p className="text-xs text-slate-500 py-2">Loading your communities and listings…</p>
                ) : joinedCommunities.length === 0 && pendingCommunityRequests.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                    You have not joined any community yet. Your personal profile, family tree, and stories remain strictly private to you and the relatives you choose.
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {joinedCommunities.map((summary) => {
                      const comm = summary.community;
                      const commName = comm?.name || summary.discovery.name;
                      const commKind = formatCommunityKindLabel(
                        comm?.communityKind || summary.discovery.communityKind,
                      );
                      const commStatus = comm?.status || summary.discovery.status;
                      const minGroupSize = comm?.minGroupSize ?? 5;
                      const threshold = comm?.activationThreshold ?? 20;
                      const locationLine = formatCommunityLocation(summary);
                      const memberTypeLabel =
                        summary.membership.memberType === 'extended' ? 'Extended member' : 'Resident';
                      const entry: CommunityDirectoryEntry | null = summary.myDirectoryEntry || null;
                      const isEditingThisDir = editingDirCommunityId === summary.communityId;
                      const isActiveSteward = summary.mySteward?.status === 'active';
                      const stewardNameVisible =
                        isActiveSteward && summary.mySteward?.showNameOnProfile === true;
                      const stewardNameShownToPublic =
                        stewardNameVisible &&
                        summary.mySteward?.role !== 'field_agent' &&
                        Boolean(
                          summary.publicProfile?.enabled &&
                            summary.publicProfile?.visibility?.visibleToNonMembers &&
                            summary.publicProfile?.visibility?.showNamedStewards,
                        );

                      const listedFieldRows: Array<{
                        key: keyof CommunityDirectoryListingFields;
                        label: string;
                        value: string;
                      }> = [];
                      if (entry) {
                        const lf = entry.listingFields;
                        if (lf.showDisplayName && entry.displayName) {
                          listedFieldRows.push({
                            key: 'showDisplayName',
                            label: 'Display name',
                            value: entry.displayName,
                          });
                        }
                        if (lf.showMemberType && entry.memberTypeLabel) {
                          listedFieldRows.push({
                            key: 'showMemberType',
                            label: 'Connection type',
                            value:
                              entry.memberTypeLabel === 'extended' ? 'Extended member' : 'Resident',
                          });
                        }
                        if (lf.showRoleOrCraft && entry.roleOrCraft) {
                          listedFieldRows.push({
                            key: 'showRoleOrCraft',
                            label: 'Role in community',
                            value: entry.roleOrCraft,
                          });
                        }
                        if (lf.showSkills && entry.skills) {
                          listedFieldRows.push({
                            key: 'showSkills',
                            label: 'Skills',
                            value: entry.skills,
                          });
                        }
                        if (lf.showContactNote && entry.contactNote) {
                          listedFieldRows.push({
                            key: 'showContactNote',
                            label: 'Contact preference',
                            value: entry.contactNote,
                          });
                        }
                        if (lf.showLocality && entry.locality) {
                          listedFieldRows.push({
                            key: 'showLocality',
                            label: 'Area / Locality',
                            value: entry.locality,
                          });
                        }
                        if (lf.showHeritageOrigin && entry.heritageOrigin) {
                          listedFieldRows.push({
                            key: 'showHeritageOrigin',
                            label: 'Compound / Kindred',
                            value: entry.heritageOrigin,
                          });
                        }
                        if (lf.showBio && entry.bio) {
                          listedFieldRows.push({
                            key: 'showBio',
                            label: 'Short bio',
                            value: entry.bio,
                          });
                        }
                        if (lf.showLanguages && entry.languages.length > 0) {
                          listedFieldRows.push({
                            key: 'showLanguages',
                            label: 'Languages',
                            value: entry.languages.join(', '),
                          });
                        }
                      }

                      return (
                        <div
                          key={summary.communityId}
                          className="rounded-xl border border-slate-200 bg-white p-4 space-y-3.5"
                        >
                          {/* Community Identity Header */}
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <h5 className="text-sm font-bold text-slate-900">{commName}</h5>
                                <span className="text-xs font-medium text-slate-500">
                                  · {commKind} · {commStatus === 'active' ? 'Active' : 'Forming'}
                                </span>
                              </div>
                              {locationLine && (
                                <p className="text-xs text-slate-600 flex items-center gap-1.5">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span>{locationLine}</span>
                                </p>
                              )}
                              <p className="text-xs text-slate-700">
                                <span className="font-semibold">Your membership:</span> {memberTypeLabel}{' '}
                                · Tier:{' '}
                                <span className="font-semibold text-[#05224C]">
                                  {formatVerificationTierLabel(summary.membership.verificationTier)}
                                </span>
                                {isActiveSteward && (
                                  <span className="text-slate-600">
                                    {' '}
                                    ·{' '}
                                    {summary.stewardRole === 'field_agent'
                                      ? 'Approved field agent'
                                      : summary.stewardRole === 'founding_steward'
                                        ? 'Founding steward'
                                        : summary.stewardRole === 'elder_advisor'
                                          ? 'Elder advisor'
                                          : 'Steward'}
                                  </span>
                                )}
                              </p>
                            </div>

                            <button
                              type="button"
                              disabled={busyActionKey === `leave-comm:${summary.communityId}`}
                              onClick={() => setLeaveConfirmTarget(summary)}
                              className="min-h-11 px-3.5 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 inline-flex items-center justify-center gap-1.5 shrink-0 self-start disabled:opacity-50 transition"
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>Leave community</span>
                            </button>
                          </div>

                          {/* 1. Member Register & Counts Visibility */}
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-1 text-xs">
                            <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 text-[#05224C] shrink-0" />
                              <span>Member Register &amp; Anonymized Counts</span>
                            </p>
                            <p className="text-slate-700 leading-relaxed">
                              <span className="font-medium">Who can see it:</span> Only confirmed stewards of{' '}
                              <span className="font-semibold">{commName}</span> can view your register entry (name, {memberTypeLabel.toLowerCase()} status, and verification tier). Your membership is never visible to other communities or the public, and group counts stay hidden below {minGroupSize} members.
                            </p>
                          </div>

                          {/* 2. Directory Listing: What is listed, Who can see it, & One-Tap Controls */}
                          <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                              <div className="space-y-1 min-w-0">
                                <p className="text-xs font-bold text-slate-900">
                                  Directory Listing:{' '}
                                  {commStatus !== 'active'
                                    ? 'Locked while community is forming'
                                    : entry?.listed
                                      ? 'Listed (opt-in)'
                                      : entry
                                        ? 'Hidden draft (not shown)'
                                        : 'Not listed'}
                                </p>
                                <p className="text-[11px] text-slate-600 leading-relaxed">
                                  <span className="font-semibold text-slate-800">Who can see it:</span>{' '}
                                  {commStatus !== 'active'
                                    ? `Nobody — the directory stays locked until ${commName} reaches ${threshold} confirmed members.`
                                    : entry?.listed
                                      ? `Visible only to confirmed members of ${commName}. Never visible to non-members, other communities, or public search engines.`
                                      : `Nobody — you are hidden from ${commName}'s directory right now.`}
                                </p>
                              </div>
                            </div>

                            {entry && listedFieldRows.length > 0 ? (
                              <div className="space-y-2">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Fields {entry.listed && commStatus === 'active' ? 'currently visible to confirmed members' : 'saved in your hidden draft'}
                                </p>
                                <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/50">
                                  {listedFieldRows.map((row) => {
                                    const fieldBusyKey = `dir-field:${summary.communityId}:${row.key}`;
                                    const isBusy = busyActionKey === fieldBusyKey;
                                    return (
                                      <li
                                        key={row.key}
                                        className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                      >
                                        <div className="min-w-0">
                                          <span className="font-semibold text-slate-900">{row.label}: </span>
                                          <span className="text-slate-700 break-words">{row.value}</span>
                                        </div>
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() =>
                                            void handleOneTapTurnOffDirectoryField(
                                              summary,
                                              row.key,
                                              row.label,
                                            )
                                          }
                                          className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 shrink-0 self-start sm:self-auto disabled:opacity-50"
                                        >
                                          {isBusy ? 'Removing…' : 'Remove field'}
                                        </button>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-600">
                                Nothing about you is listed in {commName}&rsquo;s directory.
                              </p>
                            )}

                            {/* One-tap controls to change, hide, show, or withdraw listing */}
                            <div className="flex flex-wrap gap-2 pt-1">
                              {commStatus === 'active' && (
                                <button
                                  type="button"
                                  disabled={busyActionKey === `dir-toggle:${summary.communityId}`}
                                  onClick={() =>
                                    void handleToggleDirectoryListed(summary, !(entry?.listed === true))
                                  }
                                  className={`min-h-11 px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 transition ${
                                    entry?.listed
                                      ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950'
                                      : 'border-[#05224C] bg-white hover:bg-sky-50 text-[#05224C]'
                                  }`}
                                >
                                  {entry?.listed ? (
                                    <>
                                      <EyeOff className="w-3.5 h-3.5" />
                                      <span>Hide from directory</span>
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="w-3.5 h-3.5" />
                                      <span>Show in directory</span>
                                    </>
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  isEditingThisDir
                                    ? setEditingDirCommunityId(null)
                                    : openDirectoryQuickEditor(summary)
                                }
                                className="min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>{isEditingThisDir ? 'Close editor' : 'Change listed fields'}</span>
                              </button>

                              {entry && (
                                <button
                                  type="button"
                                  disabled={busyActionKey === `dir-withdraw:${summary.communityId}`}
                                  onClick={() => void handleWithdrawDirectoryListing(summary)}
                                  className="min-h-11 px-3.5 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Withdraw listing</span>
                                </button>
                              )}
                            </div>

                            {/* Inline Directory Listing Quick-Editor */}
                            {isEditingThisDir && (
                              <form
                                onSubmit={(e) => void handleSaveDirectoryQuickEditor(e, summary)}
                                className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-slate-900">
                                    Choose exactly what is listed in {commName}
                                  </p>
                                  <span className="text-[11px] text-slate-500">Opt-in per field</span>
                                </div>

                                {commStatus === 'active' ? (
                                  <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={dirDraftListed}
                                      onChange={(e) => setDirDraftListed(e.target.checked)}
                                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#05224C]"
                                    />
                                    <span className="text-xs text-slate-800">
                                      <span className="font-semibold">List me in the community directory</span>
                                      <span className="block text-[11px] text-slate-500">
                                        Visible only to confirmed members of {commName}.
                                      </span>
                                    </span>
                                  </label>
                                ) : (
                                  <p className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-lg p-2.5">
                                    This community is still forming. Your choices stay hidden until {threshold} confirmed members join and you choose to list.
                                  </p>
                                )}

                                <div className="space-y-2">
                                  <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                                    <input
                                      type="checkbox"
                                      checked={dirDraftFields.showDisplayName}
                                      onChange={(e) =>
                                        setDirDraftFields((f) => ({ ...f, showDisplayName: e.target.checked }))
                                      }
                                      className="mt-1 w-4 h-4 rounded border-slate-300 text-[#05224C]"
                                    />
                                    <div className="flex-1 space-y-1.5">
                                      <span className="text-xs font-semibold text-slate-900 block">
                                        Display name
                                      </span>
                                      {dirDraftFields.showDisplayName && (
                                        <input
                                          type="text"
                                          required
                                          maxLength={120}
                                          value={dirDraftDisplayName}
                                          onChange={(e) => setDirDraftDisplayName(e.target.value)}
                                          className="w-full min-h-10 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                        />
                                      )}
                                    </div>
                                  </label>

                                  <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                                    <input
                                      type="checkbox"
                                      checked={dirDraftFields.showMemberType}
                                      onChange={(e) =>
                                        setDirDraftFields((f) => ({ ...f, showMemberType: e.target.checked }))
                                      }
                                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#05224C]"
                                    />
                                    <span className="text-xs text-slate-900">
                                      <span className="font-semibold">Resident / Extended member label</span>
                                      <span className="block text-[11px] text-slate-500">
                                        Shows as {memberTypeLabel}
                                      </span>
                                    </span>
                                  </label>

                                  <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                                    <input
                                      type="checkbox"
                                      checked={dirDraftFields.showRoleOrCraft}
                                      onChange={(e) =>
                                        setDirDraftFields((f) => ({ ...f, showRoleOrCraft: e.target.checked }))
                                      }
                                      className="mt-1 w-4 h-4 rounded border-slate-300 text-[#05224C]"
                                    />
                                    <div className="flex-1 space-y-1.5">
                                      <span className="text-xs font-semibold text-slate-900 block">
                                        Role in the community
                                      </span>
                                      {dirDraftFields.showRoleOrCraft && (
                                        <input
                                          type="text"
                                          maxLength={120}
                                          value={dirDraftRoleOrCraft}
                                          onChange={(e) => setDirDraftRoleOrCraft(e.target.value)}
                                          placeholder="e.g. Women's coordinator, Choir member"
                                          className="w-full min-h-10 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                        />
                                      )}
                                    </div>
                                  </label>

                                  <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                                    <input
                                      type="checkbox"
                                      checked={dirDraftFields.showSkills}
                                      onChange={(e) =>
                                        setDirDraftFields((f) => ({ ...f, showSkills: e.target.checked }))
                                      }
                                      className="mt-1 w-4 h-4 rounded border-slate-300 text-[#05224C]"
                                    />
                                    <div className="flex-1 space-y-1.5">
                                      <span className="text-xs font-semibold text-slate-900 block">
                                        Skills
                                      </span>
                                      {dirDraftFields.showSkills && (
                                        <input
                                          type="text"
                                          maxLength={240}
                                          value={dirDraftSkills}
                                          onChange={(e) => setDirDraftSkills(e.target.value)}
                                          placeholder="e.g. Tailoring, first aid, farming"
                                          className="w-full min-h-10 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                        />
                                      )}
                                    </div>
                                  </label>

                                  <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-slate-200 bg-white">
                                    <input
                                      type="checkbox"
                                      checked={dirDraftFields.showContactNote}
                                      onChange={(e) =>
                                        setDirDraftFields((f) => ({ ...f, showContactNote: e.target.checked }))
                                      }
                                      className="mt-1 w-4 h-4 rounded border-slate-300 text-[#05224C]"
                                    />
                                    <div className="flex-1 space-y-1.5">
                                      <span className="text-xs font-semibold text-slate-900 block">
                                        Contact preference
                                      </span>
                                      {dirDraftFields.showContactNote && (
                                        <input
                                          type="text"
                                          maxLength={200}
                                          value={dirDraftContactNote}
                                          onChange={(e) => setDirDraftContactNote(e.target.value)}
                                          placeholder="e.g. Message via community steward or email"
                                          className="w-full min-h-10 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                                        />
                                      )}
                                    </div>
                                  </label>
                                </div>

                                <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => setEditingDirCommunityId(null)}
                                    className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="submit"
                                    disabled={busyActionKey === `dir-save:${summary.communityId}`}
                                    className="flex-1 min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold disabled:opacity-50"
                                  >
                                    {busyActionKey === `dir-save:${summary.communityId}`
                                      ? 'Saving…'
                                      : 'Save listing choices'}
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>

                          {/* 3. Steward Name on Community Profile (if active steward) */}
                          {isActiveSteward && (
                            <div className="rounded-xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                              <div className="min-w-0 space-y-0.5">
                                <p className="font-semibold text-slate-900">
                                  Steward Name on Community Profile:{' '}
                                  {stewardNameVisible ? 'Shown' : 'Hidden'}
                                </p>
                                <p className="text-[11px] text-slate-600 leading-relaxed">
                                  {stewardNameShownToPublic
                                    ? `Visible to confirmed members of ${commName} and non-members viewing the public community profile.`
                                    : stewardNameVisible
                                      ? `Visible to confirmed members of ${commName} only.`
                                      : 'Your steward name is hidden from the community profile.'}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={busyActionKey === `steward-name:${summary.communityId}`}
                                onClick={() =>
                                  void handleToggleStewardNameOptIn(summary, !stewardNameVisible)
                                }
                                className="min-h-10 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 shrink-0 self-start sm:self-auto disabled:opacity-50"
                              >
                                {busyActionKey === `steward-name:${summary.communityId}`
                                  ? 'Updating…'
                                  : stewardNameVisible
                                    ? 'Hide steward name'
                                    : 'Show steward name'}
                              </button>
                            </div>
                          )}

                          {/* 4. Reminder of Personal Profile Fields set to Community audience */}
                          {communitySharedProfileFields.length > 0 && (
                            <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                              <span className="font-semibold text-slate-800">
                                Profile fields shared with {commName}:
                              </span>{' '}
                              {communitySharedProfileFields
                                .map((k) => PROFILE_FIELD_LABELS[k])
                                .join(', ')}
                              . You can switch any of these to Kin or Private in Section A above.
                            </p>
                          )}
                        </div>
                      );
                    })}

                    {/* Pending Join Requests */}
                    {pendingCommunityRequests.map((summary) => {
                      const commName = summary.discovery.name;
                      const locationLine = formatCommunityLocation(summary);
                      const memberTypeLabel =
                        summary.membership.memberType === 'extended' ? 'Extended member' : 'Resident';
                      return (
                        <div
                          key={summary.communityId}
                          className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5 text-xs">
                            <p className="font-bold text-slate-900">
                              {commName} · Pending join request ({memberTypeLabel})
                            </p>
                            {locationLine && <p className="text-slate-600">{locationLine}</p>}
                            <p className="text-[11px] text-slate-700">
                              <span className="font-semibold">Who can see it:</span> Only stewards of{' '}
                              {commName} can see your request while it awaits approval. Nothing is listed in the directory.
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busyActionKey === `leave-comm:${summary.communityId}`}
                            onClick={() => setLeaveConfirmTarget(summary)}
                            className="min-h-11 px-3.5 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 shrink-0 self-start sm:self-auto disabled:opacity-50"
                          >
                            Withdraw request
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Family Discussion Groups + Legacy private notes (if present) */}
                {familyGroups.length > 0 && (
                  <div className="pt-2 space-y-2">
                    <h5 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      Family Discussion Circles
                    </h5>
                    <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                      {familyGroups.map((group) => (
                        <li key={group.groupId} className="p-3.5 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {group.name} · {group.isOwner ? 'Organizer' : 'Member'}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              Shared discussion circle with {group.members.length}{' '}
                              {group.members.length === 1 ? 'member' : 'members'} (manage inside Family Circle)
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {communityConnections.length > 0 && (
                  <p className="text-xs text-slate-600 tabular-nums">
                    Your {communityConnections.length} private community{' '}
                    {communityConnections.length === 1 ? 'note' : 'notes'} remain visible only to you.
                  </p>
                )}
              </section>

              {/* E2. Hidden & Blocked Relatives (Silent Privacy Protection) */}
              <section className="space-y-3 border-t border-slate-200 pt-5">
                <div className="flex items-start gap-2.5">
                  <EyeOff className="w-4 h-4 text-[#05224C] shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Hide From &amp; Block Any Relative (Silent)
                    </h4>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Hiding from a relative ensures they cannot see your profile, stories, events, or branches, cannot search for you, cannot invite you, and cannot send suggestions about you. <strong>They are never notified.</strong>
                    </p>
                  </div>
                </div>

                <form
                  onSubmit={handleAddBlockedRelative}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3"
                >
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-200 bg-white p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setBlockMode('tree');
                        setBlockSubmitError(null);
                      }}
                      className={`min-h-10 rounded-md px-2 text-xs font-semibold transition ${
                        blockMode === 'tree'
                          ? 'bg-[#05224C] text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      From Family Tree
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBlockMode('email');
                        setBlockSubmitError(null);
                      }}
                      className={`min-h-10 rounded-md px-2 text-xs font-semibold transition ${
                        blockMode === 'email'
                          ? 'bg-[#05224C] text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      By Relative Email
                    </button>
                  </div>

                  {blockMode === 'tree' ? (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        value={selectedBlockMemberKey}
                        onChange={(e) => setSelectedBlockMemberKey(e.target.value)}
                        aria-label="Choose a relative to hide from silently"
                        className="flex-1 min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                      >
                        <option value="">Choose any relative in your tree…</option>
                        {familyMembers
                          .filter((m) => {
                            const uidHit =
                              m.linkedUid && blockedRelatives.some((b) => b.blockedUid === m.linkedUid);
                            const memHit =
                              m.memberDocId &&
                              blockedRelatives.some((b) => b.blockedMemberId === m.memberDocId);
                            return !uidHit && !memHit;
                          })
                          .map((m) => (
                            <option key={m.memberDocId || m.personId} value={m.memberDocId || ''}>
                              {m.firstName} {m.lastName} ({m.hasAccount ? 'Connected account' : 'Unjoined relative'})
                            </option>
                          ))}
                      </select>
                      <button
                        type="submit"
                        disabled={blockSubmitBusy || !selectedBlockMemberKey}
                        className="min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#05224C] hover:bg-[#07306b] px-4 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50 transition"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>{blockSubmitBusy ? 'Hiding…' : 'Hide silently'}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="email"
                        required
                        maxLength={254}
                        value={blockEmailInput}
                        onChange={(e) => setBlockEmailInput(e.target.value)}
                        placeholder="Relative's email address"
                        className="sm:col-span-2 min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                      />
                      <input
                        type="text"
                        maxLength={120}
                        value={blockEmailName}
                        onChange={(e) => setBlockEmailName(e.target.value)}
                        placeholder="Label / name (optional)"
                        className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900"
                      />
                      <button
                        type="submit"
                        disabled={blockSubmitBusy || !blockEmailInput.trim()}
                        className="sm:col-span-3 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#05224C] hover:bg-[#07306b] px-4 text-xs font-semibold text-white whitespace-nowrap disabled:opacity-50 transition"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        <span>{blockSubmitBusy ? 'Hiding…' : 'Hide from this email silently'}</span>
                      </button>
                    </div>
                  )}

                  {blockSubmitError && (
                    <p className="text-xs font-medium text-red-700">{blockSubmitError}</p>
                  )}
                </form>

                {blockedRelatives.length > 0 && (
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                    {blockedRelatives.map((rel) => {
                      const isUnblocking = busyActionKey === `unblock:${rel.id}`;
                      const targetKindLabel = rel.blockedUid
                        ? 'Account & Tree'
                        : rel.blockedMemberId
                          ? 'Tree Placeholder'
                          : 'Email';
                      return (
                        <li
                          key={rel.id}
                          className="p-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-xs font-semibold text-slate-900 truncate">
                                {rel.blockedName}
                              </p>
                              <span className="text-[11px] font-medium text-slate-600 border border-slate-200 bg-slate-50 rounded-md px-1.5 py-0.5">
                                {targetKindLabel}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              Hidden silently on {new Date(rel.createdAt).toLocaleDateString()}
                              {rel.blockedEmailLower ? ` · ${rel.blockedEmailLower}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isUnblocking}
                            onClick={() => void handleUnblockRelative(rel)}
                            className="min-h-11 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{isUnblocking ? 'Removing…' : 'Remove hide'}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* E3. Recorded Consents & Permissions */}
              {consentRecords.length > 0 && (
                <section className="space-y-3 border-t border-slate-200 pt-5">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Recorded Consents &amp; Permissions</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Consents recorded for community links or elder story dictation. Revoking consent immediately stops sharing or removes you from the community register while keeping your personal and family records intact.
                    </p>
                  </div>
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                    {consentRecords.map((consent) => {
                      const isRevoking = busyActionKey === `consent:${consent.id}`;
                      const methodLabel =
                        consent.method === 'in_app_opt_in'
                          ? 'In-app voluntary opt-in'
                          : consent.method === 'verbal_phone_video'
                            ? 'Verbal permission (phone or video)'
                            : consent.method === 'written_note'
                              ? 'Written permission note'
                              : 'Verbal permission (in person)';
                      const scopeLabel =
                        consent.scope === 'community_membership'
                          ? 'Community membership'
                          : 'Elder dictation';
                      return (
                        <li
                          key={consent.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-slate-900">
                              {consent.subjectName} · {scopeLabel} ·{' '}
                              {consent.status === 'revoked' ? 'Revoked' : 'Active permission'}
                            </p>
                            <p className="text-[11px] text-slate-600">{consent.purpose}</p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {methodLabel} · Recorded {new Date(consent.consentedAtIso || consent.createdAt).toLocaleDateString()}
                              {consent.note ? ` · ${consent.note}` : ''}
                              {consent.status === 'revoked' && consent.revokedAtIso
                                ? ` · Revoked ${new Date(consent.revokedAtIso).toLocaleDateString()}`
                                : ''}
                            </p>
                          </div>
                          {consent.status === 'active' && (
                            <button
                              type="button"
                              disabled={isRevoking}
                              onClick={() => void handleRevokeConsentRecord(consent)}
                              className="min-h-10 px-3 py-1.5 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
                            >
                              {isRevoking ? 'Revoking…' : 'Revoke permission'}
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {/* F. Unified Audit Trail of Sharing Changes */}
              <section className="space-y-3 border-t border-slate-200 pt-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Audit Trail of Sharing Changes</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Every sharing change, invitation, permission update, and revocation recorded on your account.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => currentUser?.uid && void refreshAuditOnly(currentUser.uid)}
                    className="inline-flex min-h-9 items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 self-start sm:self-auto whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                {/* Audit Filters */}
                <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2 text-xs font-medium">
                  {(
                    [
                      { key: 'all', label: 'All changes' },
                      { key: 'branches', label: 'Branches & invites' },
                      { key: 'memories', label: 'Stories & media' },
                      { key: 'communities', label: 'Communities' },
                      { key: 'profile_places', label: 'Profile & places' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setAuditFilter(tab.key)}
                      className={`min-h-9 px-3 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition ${
                        auditFilter === tab.key
                          ? 'bg-[#05224C] text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {privacyRecordsLoading ? (
                  <p className="text-xs text-slate-500 py-2">Loading sharing audit trail…</p>
                ) : filteredAuditEntries.length === 0 ? (
                  <p className="text-xs text-slate-500 py-2">
                    No sharing changes recorded in this category yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white max-h-72 overflow-y-auto">
                    {filteredAuditEntries.slice(0, 60).map((entry) => (
                      <li key={entry.id} className="p-3.5 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">
                            {entry.actionLabel}
                            <span className="font-normal text-slate-500">
                              {' '}
                              · {formatAuditCategoryLabel(entry.category)}
                            </span>
                          </span>
                          <time
                            className="text-[11px] text-slate-500 tabular-nums shrink-0"
                            dateTime={entry.createdAt}
                          >
                            {new Date(entry.createdAt).toLocaleString()}
                          </time>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">{entry.summary}</p>
                        {entry.actorName && entry.actorName !== 'You' && (
                          <p className="text-[11px] text-slate-500">Changed by: {entry.actorName}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* 2. Account Details */}
          {activeSection === 'account' && (
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Your Account Details</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Your private GeoSmart account details.
                </p>
              </div>

              <div className="bg-slate-50 rounded-xl border border-slate-200 p-4 space-y-3">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-medium">Full Name</span>
                  <span className="text-slate-900 font-bold">
                    {userOverview?.person?.firstName} {userOverview?.person?.lastName}
                  </span>
                </div>

                <div className="flex justify-between items-center text-xs border-t border-slate-200/70 pt-2">
                  <span className="text-slate-500 font-medium">Email Address</span>
                  <span className="text-slate-900 font-bold">{userOverview?.user.email}</span>
                </div>

                <div className="flex justify-between items-center text-xs border-t border-slate-200/70 pt-2">
                  <span className="text-slate-500 font-medium">Account Status</span>
                  <span className="text-xs font-bold text-emerald-700 capitalize">
                    {userOverview?.user.status || 'Active'}
                  </span>
                </div>

                <div className="flex justify-between items-center text-xs border-t border-slate-200/70 pt-2">
                  <span className="text-slate-500 font-medium">System Role</span>
                  <span className="text-slate-900 font-semibold capitalize">
                    {userOverview?.user.role || 'Member'}
                  </span>
                </div>

                <div className="flex justify-between items-center text-xs border-t border-slate-200/70 pt-2">
                  <span className="text-slate-500 font-medium">Privacy Default</span>
                  <span className="inline-flex items-center text-slate-600 font-medium space-x-1">
                    <Lock className="w-3 h-3 text-emerald-600" />
                    <span>Private by default</span>
                  </span>
                </div>
              </div>

              <div className="pt-2 flex justify-start">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenEditProfile();
                  }}
                  className="inline-flex min-h-10 items-center space-x-1.5 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition shadow-2xs"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>Edit Profile Details</span>
                </button>
              </div>
            </div>
          )}

          {/* 3. Preferences */}
          {activeSection === 'preferences' && (
            <div className="space-y-6">
              <LanguageSelector variant="full" />

              <div className="border-t border-slate-200 pt-5 space-y-4">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">Kinship &amp; Discovery Preferences</h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Configure proactive hints and automatic relative discovery notifications.
                  </p>
                </div>

              <div className="space-y-3">
                <div className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-4 bg-white">
                  <div>
                    <h5 className="text-xs font-bold text-slate-800">
                      Suggest me to people who may know me
                    </h5>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Off by default. When on, people who share a place or active community with you may see you in Discover. GeoSmart never reads your phone contacts.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={suggestMeToPeople}
                    aria-label="Suggest me to people who may know me"
                    disabled={savingSuggestMe}
                    onClick={async () => {
                      if (!currentUser?.uid) return;
                      const next = !suggestMeToPeople;
                      setSavingSuggestMe(true);
                      setSuggestMeError(null);
                      try {
                        await setSuggestMeToPeopleFs(currentUser.uid, next);
                        setSuggestMeToPeople(next);
                        showTemporarySuccess(
                          next
                            ? 'You can now be suggested to people who share a place or community with you.'
                            : 'You are now hidden from People you may know suggestions.',
                        );
                      } catch (err) {
                        setSuggestMeError(
                          formatFirestoreUiError(err, 'Could not update suggestion visibility.'),
                        );
                      } finally {
                        setSavingSuggestMe(false);
                      }
                    }}
                    className={`w-11 h-6 rounded-full transition-colors relative focus:outline-none disabled:opacity-60 shrink-0 ${
                      suggestMeToPeople ? 'bg-gs-green' : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white absolute top-1 transition-transform ${
                        suggestMeToPeople ? 'left-6' : 'left-1'
                      }`}
                    />
                  </button>
                </div>
                {suggestMeError && (
                  <p role="alert" className="text-xs text-red-600">
                    {suggestMeError}
                  </p>
                )}

                <div className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-4 bg-white">
                  <div>
                    <h5 className="text-xs font-bold text-slate-800">Family Suggestions</h5>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Suggest potential relatives matching your ancestral places and surnames.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={discoveryNotifications}
                    aria-label="Family suggestions"
                    onClick={() => setDiscoveryNotifications(!discoveryNotifications)}
                    className={`w-11 h-6 rounded-full transition-colors relative focus:outline-none shrink-0 ${
                      discoveryNotifications ? 'bg-[#05224C]' : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white absolute top-1 transition-transform ${
                        discoveryNotifications ? 'left-6' : 'left-1'
                      }`}
                    />
                  </button>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between gap-4 bg-white">
                  <div>
                    <h5 className="text-xs font-bold text-slate-800">Invitation &amp; Match Alerts</h5>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Show badges when a relative generates an invitation link or claims a link.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={alertsEnabled}
                    aria-label="Invitation and match alerts"
                    disabled={savingMatchAlerts}
                    onClick={handleToggleMatchAlerts}
                    className={`w-11 h-6 rounded-full transition-colors relative focus:outline-none disabled:opacity-60 shrink-0 ${
                      alertsEnabled ? 'bg-[#05224C]' : 'bg-slate-300'
                    }`}
                  >
                    <div
                      className={`w-4 h-4 rounded-full bg-white absolute top-1 transition-transform ${
                        alertsEnabled ? 'left-6' : 'left-1'
                      }`}
                    />
                  </button>
                </div>
                {matchAlertsError && (
                  <p role="alert" className="text-xs text-red-600">
                    {matchAlertsError}
                  </p>
                )}
              </div>
              </div>
            </div>
          )}

          {/* 4. Data Export & Account Deletion */}
          {activeSection === 'data' && (
            <div className="space-y-5">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Your Data Export &amp; Account Deletion</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Download a full portable copy of everything stored in your account, or permanently erase your account and data.
                </p>
              </div>

              {exportSuccess && (
                <div
                  role="status"
                  className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2"
                >
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{exportSuccess}</span>
                </div>
              )}

              {exportError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs"
                >
                  {exportError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Full Data Export */}
                <div className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center space-x-2 text-xs font-bold text-slate-900">
                      <Download className="w-4 h-4 text-sky-700" />
                      <span>Download Full Data Archive</span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Includes your profile, complete family tree, relative records, places, communities, stories, photos and voice note metadata, family groups, active shares, invitations, and sharing audit trail.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={handleExportData}
                    className="min-h-10 w-full py-2 px-3 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-xs font-semibold transition text-center disabled:opacity-50"
                  >
                    {exporting ? 'Preparing full archive…' : 'Export Full JSON Archive'}
                  </button>
                </div>

                {/* Delete Account & Data */}
                <div className="p-4 rounded-xl border border-red-200 bg-red-50/30 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center space-x-2 text-xs font-bold text-red-900">
                      <Trash2 className="w-4 h-4 text-red-600" />
                      <span>Delete Account &amp; All Data</span>
                    </div>
                    <p className="text-xs text-red-800 leading-relaxed">
                      Permanently erases your profile, photo, family tree, saved stories, uploaded voice notes/photos, places, communities, shared branches, invitations, and account login.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenDeleteAccount();
                    }}
                    className="min-h-10 w-full py-2 px-3 rounded-xl bg-white border border-red-300 hover:bg-red-50 text-xs font-semibold text-red-700 transition text-center"
                  >
                    Review &amp; Delete Account
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 bg-slate-50 px-4 sm:px-6 py-3 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-10 px-4 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition"
          >
            {t('settings.close')}
          </button>
        </div>
      </div>

      {/* Confirm Leave / Withdraw Community With Clear Effect Preview */}
      {leaveConfirmTarget && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="leave-community-effect-title"
        >
          <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="bg-red-700 px-5 py-4 text-white flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 id="leave-community-effect-title" className="font-bold text-base truncate">
                  {leaveConfirmTarget.membership.status === 'pending'
                    ? `Withdraw request for ${leaveConfirmTarget.discovery.name}?`
                    : `Leave ${leaveConfirmTarget.community?.name || leaveConfirmTarget.discovery.name}?`}
                </h3>
                <p className="text-xs text-red-100 mt-0.5">
                  Review the exact effect before you confirm
                </p>
              </div>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              {leaveConfirmTarget.membership.status === 'pending' ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 space-y-1.5">
                  <p className="font-bold text-amber-950">What happens when you withdraw:</p>
                  <ul className="list-disc pl-4 space-y-1 text-amber-950">
                    <li>Your pending join request is cancelled immediately.</li>
                    <li>Your community membership consent record is revoked and logged.</li>
                    <li>Nothing about you is added to any register, directory, or count.</li>
                  </ul>
                </div>
              ) : (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 space-y-1.5">
                  <p className="font-bold text-red-950">
                    What leaving {leaveConfirmTarget.community?.name || leaveConfirmTarget.discovery.name} removes:
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-red-950">
                    <li>
                      Removes you from the community&rsquo;s <strong>member register</strong> (your community access ends immediately).
                    </li>
                    <li>
                      Removes your <strong>directory listing</strong> (and all listed fields) from the community directory.
                    </li>
                    <li>
                      Subtracts 1 from the community&rsquo;s{' '}
                      <strong>
                        {leaveConfirmTarget.membership.memberType === 'extended'
                          ? 'extended member'
                          : 'resident'}{' '}
                        count
                      </strong>
                      .
                    </li>
                    {leaveConfirmTarget.mySteward?.status === 'active' && (
                      <li>
                        Removes your steward name from the community profile
                        {(leaveConfirmTarget.stewardRole === 'field_agent' ||
                          (leaveConfirmTarget.community &&
                            (leaveConfirmTarget.community.status === 'active'
                              ? leaveConfirmTarget.community.stewardCount >= 3
                              : leaveConfirmTarget.community.stewardCount >= 2))) &&
                          ' and steps you down from your steward role'}
                        .
                      </li>
                    )}
                    <li>
                      Revokes your community membership consent and logs the change in your sharing audit trail.
                    </li>
                  </ul>
                </div>
              )}

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-1">
                <p className="font-bold text-emerald-950">What stays safe and untouched:</p>
                <p className="text-emerald-950 leading-relaxed">
                  Your personal profile, primary home place, residence, family tree, relatives, and all stories, photos, and voice notes are <strong>not deleted</strong> and stay owned by you.
                </p>
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyActionKey === `leave-comm:${leaveConfirmTarget.communityId}`}
                  onClick={() => setLeaveConfirmTarget(null)}
                  className="flex-1 min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyActionKey === `leave-comm:${leaveConfirmTarget.communityId}`}
                  onClick={() => void handleConfirmLeaveCommunity(leaveConfirmTarget)}
                  className="flex-1 min-h-11 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold disabled:opacity-50 transition"
                >
                  {busyActionKey === `leave-comm:${leaveConfirmTarget.communityId}`
                    ? 'Updating…'
                    : leaveConfirmTarget.membership.status === 'pending'
                      ? 'Confirm & Withdraw'
                      : 'Confirm & Leave Community'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
