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
} from 'lucide-react';
import type {
  BlockedRelativeRecord,
  BranchPermissionLevel,
  BranchPermissionRecord,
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
  exportUserDataFs,
  getFamilyStoriesFs,
  getOwnerBranchPermissionsFs,
  getSentFamilyInvitationsFs,
  getSharingAuditTrailFs,
  getUserCommunitiesFs,
  getUserFamilyFs,
  getUserFamilyGroupsFs,
  getUserPlacesFs,
  listBlockedRelativesFs,
  listConsentRecordsFs,
  revokeBranchPermissionFs,
  revokeConsentRecordFs,
  revokeFamilyInvitationFs,
  unblockRelativeFs,
  updateBranchPermissionLevelFs,
  updateFamilyStorySharingFs,
  updatePlaceConnectionFs,
  updateProfileFieldVisibilityFs,
  updateUserProfileFs,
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
    default:
      return 'Profile & places';
  }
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
  const [branchPermissions, setBranchPermissions] = useState<BranchPermissionRecord[]>([]);
  const [sentInvitations, setSentInvitations] = useState<FamilyInvitationRecord[]>([]);
  const [stories, setStories] = useState<FamilyStorySummary[]>([]);
  const [familyMembers, setFamilyMembers] = useState<FamilyMemberWithPerson[]>([]);
  const [familyGroups, setFamilyGroups] = useState<FamilyGroup[]>([]);
  const [blockedRelatives, setBlockedRelatives] = useState<BlockedRelativeRecord[]>([]);
  const [consentRecords, setConsentRecords] = useState<ConsentRecord[]>([]);
  const [auditEntries, setAuditEntries] = useState<SharingAuditEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState<'all' | SharingAuditCategory>('all');

  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  // Preference toggles
  const [discoveryNotifications, setDiscoveryNotifications] = useState(true);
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
        getOwnerBranchPermissionsFs(uid).catch(() => [] as BranchPermissionRecord[]),
        getSentFamilyInvitationsFs(uid).catch(() => [] as FamilyInvitationRecord[]),
        getFamilyStoriesFs(uid).catch(() => [] as FamilyStorySummary[]),
        getUserFamilyFs(uid).catch(() => [] as FamilyMemberWithPerson[]),
        getUserFamilyGroupsFs(uid).catch(() => [] as FamilyGroup[]),
        listBlockedRelativesFs(uid).catch(() => [] as BlockedRelativeRecord[]),
        listConsentRecordsFs(uid).catch(() => [] as ConsentRecord[]),
        getSharingAuditTrailFs(uid).catch(() => [] as SharingAuditEntry[]),
      ]);
      setPlaceConnections(places);
      setCommunityConnections(communities);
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

  const audienceContext: AudienceContext = useMemo(
    () => ({
      connectedKinNames: connectedRelatives
        .map((m) => `${m.firstName} ${m.lastName}`.trim())
        .filter(Boolean),
      linkedCommunityNames: communityConnections.map((c) => c.name.trim()).filter(Boolean),
    }),
    [connectedRelatives, communityConnections],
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
    const key = `unblock:${rel.blockedUid}`;
    setBusyActionKey(key);
    setPrivacyRecordsError(null);
    try {
      await unblockRelativeFs(currentUser.uid, rel.blockedUid);
      setBlockedRelatives((curr) => curr.filter((b) => b.blockedUid !== rel.blockedUid));
      await refreshAuditOnly(currentUser.uid);
      showTemporarySuccess(`Unblocked ${rel.blockedName}.`);
    } catch (error: unknown) {
      setPrivacyRecordsError(formatFirestoreUiError(error, 'Could not unblock this relative.'));
    } finally {
      setBusyActionKey(null);
    }
  };

  const handleRevokeConsentRecord = async (consent: ConsentRecord) => {
    if (!currentUser?.uid || consent.status === 'revoked') return;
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
      await refreshAuditOnly(currentUser.uid);
      showTemporarySuccess(
        `Revoked elder dictation permission from ${consent.subjectName}. Any linked story is now private.`,
      );
    } catch (error: unknown) {
      setPrivacyRecordsError(
        formatFirestoreUiError(error, 'Could not revoke this elder permission record.'),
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
              <div className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/50">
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

              {/* E. Family Groups & Communities Summary */}
              {(familyGroups.length > 0 || communityConnections.length > 0) && (
                <section className="space-y-3 border-t border-slate-200 pt-5">
                  <h4 className="text-sm font-bold text-slate-900">Family Groups &amp; Communities</h4>
                  {familyGroups.length > 0 && (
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
                  )}
                  {communityConnections.length > 0 && (
                    <p className="text-xs text-slate-600 tabular-nums">
                      Your {communityConnections.length} community{' '}
                      {communityConnections.length === 1 ? 'connection' : 'connections'} remain completely private to your account.
                    </p>
                  )}
                </section>
              )}

              {/* E2. Blocked Relatives (Profile Suggestions) */}
              {blockedRelatives.length > 0 && (
                <section className="space-y-3 border-t border-slate-200 pt-5">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Blocked Relatives</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Blocked relatives cannot suggest traits or facts on your profile.
                    </p>
                  </div>
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                    {blockedRelatives.map((rel) => {
                      const isUnblocking = busyActionKey === `unblock:${rel.blockedUid}`;
                      return (
                        <li
                          key={rel.blockedUid}
                          className="p-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {rel.blockedName}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              Blocked on {new Date(rel.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isUnblocking}
                            onClick={() => void handleUnblockRelative(rel)}
                            className="min-h-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{isUnblocking ? 'Unblocking…' : 'Unblock'}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {/* E3. Recorded Elder Dictation Permissions */}
              {consentRecords.length > 0 && (
                <section className="space-y-3 border-t border-slate-200 pt-5">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Elder Dictation Permissions</h4>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Permissions recorded when capturing an answer dictated by an elder. Revoking permission automatically sets the story back to private.
                    </p>
                  </div>
                  <ul className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                    {consentRecords.map((consent) => {
                      const isRevoking = busyActionKey === `consent:${consent.id}`;
                      const methodLabel =
                        consent.method === 'verbal_phone_video'
                          ? 'Verbal permission (phone or video)'
                          : consent.method === 'written_note'
                            ? 'Written permission note'
                            : 'Verbal permission (in person)';
                      return (
                        <li
                          key={consent.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-slate-900">
                              {consent.subjectName} ·{' '}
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
                  Core identity record stored in Cloud Firestore.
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
                  <span className="text-slate-500 font-medium">Database Persistence</span>
                  <span className="inline-flex items-center text-slate-600 font-medium space-x-1">
                    <Database className="w-3 h-3 text-emerald-600" />
                    <span>Cloud Firestore</span>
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
    </div>
  );
};
