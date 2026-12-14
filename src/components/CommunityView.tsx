import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Compass,
  Eye,
  EyeOff,
  Landmark,
  Lock,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { OverflowMenu } from './OverflowMenu.tsx';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import type {
  CommunityConnectionType,
  CommunityDiscovery,
  CommunityMemberType,
  CommunityMembership,
  CommunityMembershipSummary,
  CommunityPublicProfile,
  CommunityStewardGroup,
  CommunityType,
  CommunityWithConnection,
  PlaceWithConnection,
  Release2CommunityKind,
} from '../types.ts';
import { CommunityWorkspace, type WorkspaceTab } from './CommunityWorkspace.tsx';
import { CommunityProfileView } from './CommunityProfileView.tsx';
import {
  addCommunityConnectionFs,
  doesPrimaryHomePlaceMatchCommunity,
  formatHomePlaceSummary,
  getUserCommunitiesFs,
  getUserPlacesFs,
  listEnabledPublicProfilesFs,
  listMyCommunityMembershipsFs,
  proposeCommunityFs,
  removeCommunityConnectionFs,
  requestJoinCommunityFs,
  resolvePrimaryHomePlace,
  searchCommunityDiscoveriesFs,
  updateCommunityConnectionFs,
  withdrawOrLeaveCommunityFs,
} from '../lib/firestore-repo.ts';
import { searchCommunities } from '../lib/community-search.ts';
import { OFFLINE_SYNC_COMPLETE_EVENT } from '../lib/offline-sync.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

interface CommunityViewProps {
  onNavigateToPlaces?: () => void;
}

const COMMUNITY_KIND_LABELS: Record<Release2CommunityKind, string> = {
  village: 'Village',
  clan: 'Clan',
  association: 'Association',
};

function formatLocationLine(c: {
  village?: string;
  district?: string;
  region?: string;
  country?: string;
}): string {
  return [c.village, c.district, c.region, c.country]
    .map((part) => (part || '').trim())
    .filter(Boolean)
    .join(', ');
}

function formatLegacyType(t: string): string {
  return t.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatMembershipVerificationText(membership: CommunityMembership): string {
  const vouches = Array.isArray(membership.vouchers) ? membership.vouchers.length : 0;
  if (membership.verificationTier === 'verified') {
    const roleLabel =
      membership.verifiedByRole === 'field_agent' ? 'approved field agent' : 'steward';
    return `Verified (confirmed by ${roleLabel} with evidence note)`;
  }
  if (membership.verificationTier === 'community-confirmed') {
    return `Community-confirmed (${vouches} member vouches)`;
  }
  return `Self-reported (${vouches} of 2 member vouches needed)`;
}

export const CommunityView: React.FC<CommunityViewProps> = ({ onNavigateToPlaces }) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();
  const { t } = useTranslation();

  // Release 2 data state
  const [discoveries, setDiscoveries] = useState<CommunityDiscovery[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<CommunityPublicProfile[]>([]);
  const [myMemberships, setMyMemberships] = useState<CommunityMembershipSummary[]>([]);
  const [places, setPlaces] = useState<PlaceWithConnection[]>([]);
  const [legacyCommunities, setLegacyCommunities] = useState<CommunityWithConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [actionErrorMsg, setActionErrorMsg] = useState<string | null>(null);

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<Release2CommunityKind | 'all'>('all');

  // Join Request Modal state
  const [joinTarget, setJoinTarget] = useState<CommunityDiscovery | null>(null);
  const [joinMemberType, setJoinMemberType] = useState<CommunityMemberType>('resident');
  const [joinSubmitting, setJoinSubmitting] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Propose New Community Modal state
  const [showProposeModal, setShowProposeModal] = useState(false);
  const [propName, setPropName] = useState('');
  const [propKind, setPropKind] = useState<Release2CommunityKind>('village');
  const [propMemberType, setPropMemberType] = useState<CommunityMemberType>('resident');
  const [propCountry, setPropCountry] = useState('');
  const [propRegion, setPropRegion] = useState('');
  const [propDistrict, setPropDistrict] = useState('');
  const [propVillage, setPropVillage] = useState('');
  const [propDescription, setPropDescription] = useState('');
  const [propStewardGroup, setPropStewardGroup] = useState<CommunityStewardGroup>('general');
  const [propSubmitting, setPropSubmitting] = useState(false);
  const [propError, setPropError] = useState<string | null>(null);

  // Active Community Workspace view
  const [openCommunityId, setOpenCommunityId] = useState<string | null>(null);
  const [openWorkspaceTab, setOpenWorkspaceTab] = useState<WorkspaceTab>('overview');
  const [viewingPublicProfile, setViewingPublicProfile] = useState<{
    profile: CommunityPublicProfile;
    discovery?: CommunityDiscovery;
  } | null>(null);

  // Withdraw / Leave confirmation modal
  const [leaveTarget, setLeaveTarget] = useState<CommunityMembershipSummary | null>(null);
  const [busyLeaveCid, setBusyLeaveCid] = useState<string | null>(null);

  // Legacy R1 personal community note modal (kept only when user interacts with existing private notes)
  const [showLegacyModal, setShowLegacyModal] = useState(false);
  const [editingLegacy, setEditingLegacy] = useState<CommunityWithConnection | null>(null);
  const [legacyName, setLegacyName] = useState('');
  const [legacyType, setLegacyType] = useState<CommunityType>('hometown');
  const [legacyConnType, setLegacyConnType] = useState<CommunityConnectionType>('member');
  const [legacyLabel, setLegacyLabel] = useState('');
  const [legacyDesc, setLegacyDesc] = useState('');
  const [legacyNotes, setLegacyNotes] = useState('');
  const [legacySaving, setLegacySaving] = useState(false);
  const [legacyErr, setLegacyErr] = useState<string | null>(null);

  const primaryHomePlace = useMemo(
    () => resolvePrimaryHomePlace(places, userOverview?.user?.primaryHomePlaceId || null),
    [places, userOverview?.user?.primaryHomePlaceId],
  );

  const membershipByCommunityId = useMemo(() => {
    const map = new Map<string, CommunityMembershipSummary>();
    for (const item of myMemberships) {
      map.set(item.communityId, item);
    }
    return map;
  }, [myMemberships]);

  const pendingMemberships = useMemo(
    () => myMemberships.filter((m) => m.membership.status === 'pending'),
    [myMemberships],
  );

  const confirmedMemberships = useMemo(
    () => myMemberships.filter((m) => m.membership.status === 'confirmed'),
    [myMemberships],
  );

  const searchHits = useMemo(
    () => searchCommunities(discoveries, searchQuery, kindFilter),
    [discoveries, searchQuery, kindFilter],
  );

  const publicProfileByCommunityId = useMemo(() => {
    const map = new Map<string, CommunityPublicProfile>();
    for (const p of publicProfiles) {
      if (p.enabled && p.visibility?.visibleToNonMembers) {
        map.set(p.communityId, p);
      }
    }
    return map;
  }, [publicProfiles]);

  const fetchAllCommunityData = async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [discList, pubList, memList, placeList, legacyList] = await Promise.all([
        searchCommunityDiscoveriesFs(),
        listEnabledPublicProfilesFs(),
        listMyCommunityMembershipsFs(currentUser.uid),
        getUserPlacesFs(currentUser.uid),
        getUserCommunitiesFs(currentUser.uid).catch(() => [] as CommunityWithConnection[]),
      ]);
      setDiscoveries(discList);
      setPublicProfiles(pubList);
      setMyMemberships(memList);
      setPlaces(placeList);
      setLegacyCommunities(legacyList);
    } catch (err) {
      console.error('Failed to load communities:', err);
      setLoadError(formatFirestoreUiError(err, 'Could not load communities right now.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAllCommunityData();
  }, [currentUser?.uid]);

  useEffect(() => {
    const onSync = () => {
      void fetchAllCommunityData();
      void refreshOverview();
    };
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSync);
    window.addEventListener('geosmart:community-privacy-changed', onSync);
    return () => {
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSync);
      window.removeEventListener('geosmart:community-privacy-changed', onSync);
    };
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!loading && openCommunityId) {
      const stillConfirmed = myMemberships.some(
        (m) => m.communityId === openCommunityId && m.membership.status === 'confirmed',
      );
      if (!stillConfirmed) {
        setOpenCommunityId(null);
      }
    }
  }, [loading, openCommunityId, myMemberships]);

  const showTempSuccess = (msg: string) => {
    setActionErrorMsg(null);
    setFeedbackMsg(msg);
    window.setTimeout(() => setFeedbackMsg(null), 5000);
  };

  const openJoinModal = (community: CommunityDiscovery) => {
    setJoinTarget(community);
    setJoinMemberType('resident');
    setJoinError(null);
  };

  const openProposeModal = (prefillName?: string) => {
    setPropName((prefillName || '').trim());
    setPropKind('village');
    setPropMemberType('resident');
    setPropCountry(primaryHomePlace?.country || '');
    setPropRegion(primaryHomePlace?.stateRegion || '');
    setPropDistrict(primaryHomePlace?.districtLga || '');
    setPropVillage(primaryHomePlace?.villageLocality || primaryHomePlace?.townCity || primaryHomePlace?.name || '');
    setPropDescription('');
    setPropStewardGroup('general');
    setPropError(null);
    setShowProposeModal(true);
  };

  const proposeHomeMatchPreview = useMemo(() => {
    if (!showProposeModal) return null;
    if (!propCountry.trim()) return null;
    return doesPrimaryHomePlaceMatchCommunity(primaryHomePlace, {
      name: propName.trim() || propVillage.trim() || propDistrict.trim() || propRegion.trim(),
      communityKind: propKind,
      country: propCountry.trim(),
      region: propRegion.trim(),
      district: propDistrict.trim(),
      village: propVillage.trim(),
    });
  }, [showProposeModal, primaryHomePlace, propName, propKind, propCountry, propRegion, propDistrict, propVillage]);

  const handleSubmitJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !joinTarget) return;
    setJoinSubmitting(true);
    setJoinError(null);
    try {
      await requestJoinCommunityFs(currentUser.uid, joinTarget.communityId, joinMemberType);
      await fetchAllCommunityData();
      await refreshOverview();
      const joinedName = joinTarget.name;
      setJoinTarget(null);
      showTempSuccess(`Request sent to join ${joinedName}. Waiting for steward approval.`);
    } catch (err) {
      setJoinError(formatFirestoreUiError(err, 'Could not send your join request.'));
    } finally {
      setJoinSubmitting(false);
    }
  };

  const handleSubmitPropose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setPropSubmitting(true);
    setPropError(null);
    try {
      await proposeCommunityFs(currentUser.uid, {
        name: propName.trim(),
        communityKind: propKind,
        country: propCountry.trim(),
        region: propRegion.trim(),
        district: propDistrict.trim(),
        village: propVillage.trim(),
        description: propDescription.trim(),
        memberType: propMemberType,
        stewardGroup: propStewardGroup,
      });
      const createdName = propName.trim();
      setShowProposeModal(false);
      await fetchAllCommunityData();
      await refreshOverview();
      showTempSuccess(
        `"${createdName}" proposed in Forming status. Directory, notice board, and counts stay locked until 20 confirmed members join.`,
      );
    } catch (err) {
      setPropError(formatFirestoreUiError(err, 'Could not propose this community.'));
    } finally {
      setPropSubmitting(false);
    }
  };

  const handleConfirmWithdrawOrLeave = async (summary: CommunityMembershipSummary) => {
    if (!currentUser?.uid) return;
    setBusyLeaveCid(summary.communityId);
    setActionErrorMsg(null);
    try {
      await withdrawOrLeaveCommunityFs(currentUser.uid, summary.communityId);
      await fetchAllCommunityData();
      await refreshOverview();
      const wasPending = summary.membership.status === 'pending';
      setLeaveTarget(null);
      showTempSuccess(
        wasPending
          ? `Withdrew your request to join ${summary.discovery.name}.`
          : `You left ${summary.discovery.name}. Your personal and family records stay safe and untouched.`,
      );
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not complete your request.'));
    } finally {
      setBusyLeaveCid(null);
    }
  };

  const handleSaveLegacyNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !editingLegacy) return;
    setLegacySaving(true);
    setLegacyErr(null);
    try {
      await updateCommunityConnectionFs(currentUser.uid, editingLegacy.connectionId, {
        name: legacyName.trim(),
        communityType: legacyType,
        connectionType: legacyConnType,
        humanLabel: legacyLabel.trim() || undefined,
        description: legacyDesc.trim() || undefined,
        notes: legacyNotes.trim() || undefined,
      });
      await fetchAllCommunityData();
      await refreshOverview();
      setShowLegacyModal(false);
      setEditingLegacy(null);
      showTempSuccess('Private community note updated.');
    } catch (err) {
      setLegacyErr(formatFirestoreUiError(err, 'Could not update note.'));
    } finally {
      setLegacySaving(false);
    }
  };

  const handleDeleteLegacyNote = async (item: CommunityWithConnection) => {
    if (!currentUser?.uid) return;
    try {
      await removeCommunityConnectionFs(currentUser.uid, item.connectionId);
      await fetchAllCommunityData();
      await refreshOverview();
      showTempSuccess(`Removed private note "${item.name}".`);
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not remove private note.'));
    }
  };

  if (openCommunityId && currentUser?.uid) {
    return (
      <CommunityWorkspace
        uid={currentUser.uid}
        communityId={openCommunityId}
        initialTab={openWorkspaceTab}
        onBack={() => setOpenCommunityId(null)}
        onChanged={async () => {
          await fetchAllCommunityData();
          await refreshOverview();
        }}
      />
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold text-[#05224C] tracking-tight">
            {t('community.title')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">
            Search for your home village, clan, or association, or propose a new one. Linking is always voluntary.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openProposeModal(searchQuery)}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold transition shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>Propose a community</span>
        </button>
      </div>

      {/* Feedback Banners */}
      {feedbackMsg && (
        <div role="status" className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {actionErrorMsg && (
        <div role="alert" className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs sm:text-sm flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <span>{actionErrorMsg}</span>
        </div>
      )}

      {/* Primary Home Place Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-sky-50 text-[#05224C] shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Your Primary Home Place
            </p>
            {primaryHomePlace ? (
              <>
                <p className="text-sm sm:text-base font-bold text-slate-900 mt-0.5">
                  {formatHomePlaceSummary(primaryHomePlace)}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Must match the community you join or propose. Where you currently live (residence) stays separate.
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-amber-900 mt-0.5">
                  No primary home place added yet
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Add your village, origin, or family home place in Places before requesting to join or proposing a community.
                </p>
              </>
            )}
          </div>
        </div>

        {onNavigateToPlaces && (
          <button
            type="button"
            onClick={onNavigateToPlaces}
            className="min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#05224C] shrink-0 transition"
          >
            {primaryHomePlace ? 'Manage in Places' : 'Add home place'}
          </button>
        )}
      </section>

      {loadError ? (
        <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center space-y-3">
          <AlertCircle className="w-7 h-7 text-red-600 mx-auto" />
          <p className="text-sm font-semibold text-red-900">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchAllCommunityData()}
            className="min-h-11 rounded-xl bg-[#05224C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#07306b]"
          >
            {t('common.tryAgain')}
          </button>
        </div>
      ) : loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          {t('community.loading')}
        </div>
      ) : (
        <>
          {/* Section 1: Search & Find a Community */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">Find a Community</h2>
              <p className="text-xs sm:text-sm text-slate-600">
                Search by community name, village, district, region, or country. Close spelling variants also match.
              </p>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, village, district, region, or country..."
                aria-label="Search communities by name, village, district, region, or country"
                className="w-full min-h-11 pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Kind Filter */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Filter by community kind">
              {([
                { id: 'all', label: 'All types' },
                { id: 'village', label: 'Villages' },
                { id: 'clan', label: 'Clans' },
                { id: 'association', label: 'Associations' },
              ] as const).map((opt) => {
                const active = kindFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setKindFilter(opt.id)}
                    className={`min-h-11 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold border transition ${
                      active
                        ? 'bg-[#05224C] text-white border-[#05224C]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Search Results */}
            {searchHits.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center space-y-3">
                <div className="w-11 h-11 rounded-full bg-white border border-slate-200 text-slate-500 flex items-center justify-center mx-auto">
                  <Compass className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-900">
                    {searchQuery.trim()
                      ? `No community matched "${searchQuery.trim()}"`
                      : 'No communities listed yet'}
                  </p>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    If your community does not exist here yet, you can propose it. New communities start in Forming status.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openProposeModal(searchQuery)}
                  className="inline-flex min-h-11 items-center gap-2 px-4 py-2.5 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold transition"
                >
                  <Plus className="w-4 h-4" />
                  <span>
                    {searchQuery.trim()
                      ? `Propose "${searchQuery.trim()}"`
                      : 'Propose a new community'}
                  </span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>
                    Showing {searchHits.length} {searchHits.length === 1 ? 'community' : 'communities'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {searchHits.map((hit) => {
                    const comm = hit.community;
                    const existingSummary = membershipByCommunityId.get(comm.communityId);
                    const status = existingSummary?.membership.status;
                    const homeMatch = doesPrimaryHomePlaceMatchCommunity(primaryHomePlace, comm);
                    const locationText = formatLocationLine(comm);
                    const publicProfile = publicProfileByCommunityId.get(comm.communityId);

                    return (
                      <div
                        key={comm.communityId}
                        className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col justify-between gap-4 shadow-2xs"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="text-base font-bold text-slate-900 leading-snug">
                                {comm.name}
                              </h3>
                              <p className="text-xs font-medium text-slate-500 mt-0.5">
                                {COMMUNITY_KIND_LABELS[comm.communityKind]} ·{' '}
                                {comm.status === 'active' ? 'Active community' : 'Forming'}
                              </p>
                            </div>
                          </div>

                          {locationText && (
                            <p className="text-xs text-slate-700 flex items-start gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                              <span>{locationText}</span>
                            </p>
                          )}

                          {searchQuery.trim() && hit.matchKind === 'variant' && (
                            <p className="text-[11px] font-medium text-sky-800">
                              Matched similar spelling variant
                            </p>
                          )}

                          {status === 'confirmed' && existingSummary ? (
                            <div className="space-y-0.5">
                              <p className="text-xs font-semibold text-emerald-800">
                                Confirmed member (
                                {existingSummary.membership.memberType === 'extended'
                                  ? 'Extended member'
                                  : 'Resident'}
                                )
                              </p>
                              <p className="text-[11px] text-slate-600">
                                Tier: {formatMembershipVerificationText(existingSummary.membership)}
                              </p>
                            </div>
                          ) : status === 'pending' && existingSummary ? (
                            <div className="space-y-0.5">
                              <p className="text-xs font-semibold text-amber-800">
                                Waiting for steward approval (
                                {existingSummary.membership.memberType === 'extended'
                                  ? 'Extended member'
                                  : 'Resident'}
                                )
                              </p>
                              <p className="text-[11px] text-slate-600">
                                Tier: {formatMembershipVerificationText(existingSummary.membership)}
                              </p>
                            </div>
                          ) : !homeMatch.matches ? (
                            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-2.5">
                              {homeMatch.reason}
                            </p>
                          ) : (
                            <p className="text-xs text-emerald-800">
                              {homeMatch.reason}
                            </p>
                          )}

                          {!publicProfile && (
                            <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                              <EyeOff className="w-3.5 h-3.5 shrink-0" />
                              <span>Community-only visibility (profile hidden from non-members)</span>
                            </p>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex flex-col gap-2">
                          {publicProfile && (
                            <button
                              type="button"
                              onClick={() =>
                                setViewingPublicProfile({ profile: publicProfile, discovery: comm })
                              }
                              className="w-full min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#05224C] inline-flex items-center justify-center gap-1.5 transition"
                            >
                              <Eye className="w-4 h-4 shrink-0" />
                              <span>View community profile</span>
                            </button>
                          )}
                          {status === 'confirmed' && existingSummary ? (
                            <button
                              type="button"
                              onClick={() => {
                                setOpenWorkspaceTab(
                                  existingSummary.isSteward || existingSummary.stewardRole === 'field_agent'
                                    ? 'steward_tools'
                                    : 'overview',
                                );
                                setOpenCommunityId(comm.communityId);
                              }}
                              className="w-full min-h-11 px-4 py-2 rounded-xl border border-[#05224C] bg-white hover:bg-sky-50 text-xs sm:text-sm font-semibold text-[#05224C] transition"
                            >
                              {existingSummary.isSteward
                                ? 'Open Steward Tools'
                                : existingSummary.stewardRole === 'field_agent'
                                  ? 'Open Verification Queue'
                                  : 'Open community'}
                            </button>
                          ) : status === 'pending' && existingSummary ? (
                            <button
                              type="button"
                              disabled={busyLeaveCid === comm.communityId}
                              onClick={() => void handleConfirmWithdrawOrLeave(existingSummary)}
                              className="w-full min-h-11 px-4 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs sm:text-sm font-semibold text-red-700 transition disabled:opacity-50"
                            >
                              {busyLeaveCid === comm.communityId ? 'Withdrawing…' : 'Withdraw join request'}
                            </button>
                          ) : homeMatch.matches ? (
                            <button
                              type="button"
                              onClick={() => openJoinModal(comm)}
                              className="w-full min-h-11 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold transition"
                            >
                              Request to join
                            </button>
                          ) : onNavigateToPlaces ? (
                            <button
                              type="button"
                              onClick={onNavigateToPlaces}
                              className="w-full min-h-11 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#05224C] transition"
                            >
                              Check primary home place
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Section 2: Pending Join Requests */}
          {pendingMemberships.length > 0 && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900">
                    Requests Waiting for Steward Approval
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                    Community details stay locked until a steward confirms your request. You can withdraw anytime.
                  </p>
                </div>
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  {pendingMemberships.length}
                </span>
              </div>

              <div className="space-y-3">
                {pendingMemberships.map((item) => (
                  <div
                    key={item.communityId}
                    className="p-4 rounded-xl border border-amber-200 bg-amber-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                        <h3 className="text-sm sm:text-base font-bold text-slate-900">
                          {item.discovery.name}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-700">
                        {formatLocationLine(item.discovery)} ·{' '}
                        Requested as{' '}
                        <span className="font-semibold">
                          {item.membership.memberType === 'extended' ? 'Extended member' : 'Resident'}
                        </span>
                      </p>
                      <p className="text-xs text-amber-900">
                        Waiting for steward approval · Status: {item.discovery.status === 'active' ? 'Active' : 'Forming'}
                      </p>
                      <p className="text-xs text-slate-700">
                        Verification tier:{' '}
                        <span className="font-semibold">
                          {formatMembershipVerificationText(item.membership)}
                        </span>
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={busyLeaveCid === item.communityId}
                      onClick={() => void handleConfirmWithdrawOrLeave(item)}
                      className="min-h-11 px-4 py-2 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs sm:text-sm font-semibold text-red-700 shrink-0 transition disabled:opacity-50"
                    >
                      {busyLeaveCid === item.communityId ? 'Withdrawing…' : 'Withdraw request'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Section 3: My Confirmed Communities */}
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">My Communities</h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  Communities you belong to. Your personal and family records always remain yours.
                </p>
              </div>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {confirmedMemberships.length}
              </span>
            </div>

            {confirmedMemberships.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Users className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  You have not joined a community yet
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Use the search box above to find your community or propose a new one in Forming status.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {confirmedMemberships.map((item) => {
                  const comm = item.community;
                  const status = comm?.status || item.discovery.status;
                  const threshold = comm?.activationThreshold ?? 20;
                  const minGroup = comm?.minGroupSize ?? 5;
                  const progressPct = Math.max(
                    0,
                    Math.min(100, comm?.activationProgressPercent ?? (status === 'active' ? 100 : 0)),
                  );
                  const locationText = formatLocationLine(comm || item.discovery);

                  return (
                    <div
                      key={item.communityId}
                      className="p-4 sm:p-5 rounded-xl border border-slate-200 bg-white flex flex-col justify-between gap-4 shadow-2xs"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-base font-bold text-slate-900 leading-snug">
                              {comm?.name || item.discovery.name}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {COMMUNITY_KIND_LABELS[comm?.communityKind || item.discovery.communityKind]} ·{' '}
                              {status === 'active' ? 'Active community' : 'Forming'}
                              {item.isSteward
                                ? ` · ${
                                    item.stewardRole === 'founding_steward'
                                      ? 'Founding steward'
                                      : item.stewardRole === 'elder_advisor'
                                        ? 'Elder advisor'
                                        : 'Steward'
                                  }`
                                : item.stewardRole === 'field_agent'
                                  ? ' · Approved field agent'
                                  : ''}
                            </p>
                            {locationText && (
                              <p className="text-xs text-slate-700 mt-1 flex items-start gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                <span>{locationText}</span>
                              </p>
                            )}
                          </div>
                          <OverflowMenu
                            label={`Options for ${comm?.name || item.discovery.name}`}
                            items={[
                              {
                                id: 'open-overview',
                                label: 'Overview & stewards',
                                onClick: () => {
                                  setOpenWorkspaceTab('overview');
                                  setOpenCommunityId(item.communityId);
                                },
                              },
                              {
                                id: 'open-profile',
                                label: 'Community profile',
                                onClick: () => {
                                  setOpenWorkspaceTab('profile');
                                  setOpenCommunityId(item.communityId);
                                },
                              },
                              {
                                id: 'open-heritage-map',
                                label: 'Heritage map',
                                onClick: () => {
                                  setOpenWorkspaceTab('heritage_map');
                                  setOpenCommunityId(item.communityId);
                                },
                              },
                              {
                                id: 'open-directory',
                                label: status === 'active' ? 'Directory' : 'Directory (locked)',
                                onClick: () => {
                                  setOpenWorkspaceTab('directory');
                                  setOpenCommunityId(item.communityId);
                                },
                              },
                              {
                                id: 'open-notices',
                                label: status === 'active' ? 'Notice board' : 'Notice board (locked)',
                                onClick: () => {
                                  setOpenWorkspaceTab('notices');
                                  setOpenCommunityId(item.communityId);
                                },
                              },
                              {
                                id: 'open-rules',
                                label: 'Published rules',
                                onClick: () => {
                                  setOpenWorkspaceTab('rules');
                                  setOpenCommunityId(item.communityId);
                                },
                              },
                              {
                                id: 'leave-comm',
                                label: 'Leave community',
                                icon: <LogOut className="w-4 h-4" />,
                                destructive: true,
                                dividerBefore: true,
                                onClick: () => setLeaveTarget(item),
                              },
                            ]}
                          />
                        </div>

                        <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                          <p>
                            <span className="font-semibold text-slate-900">Your link:</span>{' '}
                            {item.membership.memberType === 'extended' ? 'Extended member' : 'Resident'}
                          </p>
                          <p>
                            <span className="font-semibold text-slate-900">Verification tier:</span>{' '}
                            <span
                              className={`font-semibold ${
                                item.membership.verificationTier === 'verified'
                                  ? 'text-emerald-800'
                                  : item.membership.verificationTier === 'community-confirmed'
                                    ? 'text-sky-800'
                                    : 'text-slate-700'
                              }`}
                            >
                              {formatMembershipVerificationText(item.membership)}
                            </span>
                          </p>
                          {item.membership.verificationTier === 'verified' &&
                            item.membership.verificationEvidenceNote && (
                              <p className="text-[11px] text-slate-600">
                                Evidence note: {item.membership.verificationEvidenceNote}
                              </p>
                            )}

                          {status === 'forming' ? (
                            <div className="pt-1 space-y-1.5">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-slate-800">
                                  Activation progress
                                </span>
                                <span className="font-bold text-[#05224C] tabular-nums">
                                  {progressPct}%
                                </span>
                              </div>
                              <div
                                role="progressbar"
                                aria-label="Community activation progress"
                                aria-valuenow={progressPct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                className="h-2 w-full rounded-sm bg-slate-200 overflow-hidden"
                              >
                                <div
                                  className="h-full bg-[#05224C] transition-all"
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                              <p className="text-slate-600 flex items-start gap-1.5">
                                <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                                <span>
                                  Directory, notice board, and member counts stay locked until {threshold} confirmed members join. Names and small counts stay hidden below {minGroup} per group.
                                </span>
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-1.5 pt-1">
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <span className="text-[11px] text-slate-500 block">Residents</span>
                                  <span className="text-xs font-bold text-slate-900 tabular-nums">
                                    {comm?.residentDisplayCount !== null &&
                                    comm?.residentDisplayCount !== undefined &&
                                    comm?.extendedDisplayCount !== null &&
                                    comm?.extendedDisplayCount !== undefined
                                      ? comm.residentDisplayCount
                                      : `Hidden (< ${minGroup})`}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[11px] text-slate-500 block">Extended members</span>
                                  <span className="text-xs font-bold text-slate-900 tabular-nums">
                                    {comm?.residentDisplayCount !== null &&
                                    comm?.residentDisplayCount !== undefined &&
                                    comm?.extendedDisplayCount !== null &&
                                    comm?.extendedDisplayCount !== undefined
                                      ? comm.extendedDisplayCount
                                      : `Hidden (< ${minGroup})`}
                                  </span>
                                </div>
                              </div>
                              {(comm?.residentDisplayCount === null ||
                                comm?.residentDisplayCount === undefined ||
                                comm?.extendedDisplayCount === null ||
                                comm?.extendedDisplayCount === undefined) && (
                                <p className="text-[11px] text-slate-500">
                                  Counts appear once both resident and extended groups reach {minGroup} members.
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        {comm?.description && (
                          <p className="text-xs text-slate-600 leading-relaxed">{comm.description}</p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenWorkspaceTab(
                              item.isSteward || item.stewardRole === 'field_agent'
                                ? 'steward_tools'
                                : 'overview',
                            );
                            setOpenCommunityId(item.communityId);
                          }}
                          className="w-full min-h-11 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-xs sm:text-sm font-semibold text-white transition"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            {item.isSteward
                              ? 'Open Steward Tools'
                              : item.stewardRole === 'field_agent'
                                ? 'Open Verification Queue'
                                : 'Open community'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Optional Existing Private Community Notes (Legacy R1 notes) */}
          {legacyCommunities.length > 0 && (
            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-4">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Private Community Notes
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Personal notes visible only to you.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {legacyCommunities.map((c) => (
                  <div
                    key={c.connectionId}
                    className="p-4 rounded-xl border border-slate-200 bg-white flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900">{c.name}</h3>
                        <p className="text-xs text-slate-500">{formatLegacyType(c.communityType)}</p>
                        {c.description && <p className="text-xs text-slate-600 mt-1.5">{c.description}</p>}
                        {c.notes && (
                          <p className="text-xs text-slate-500 italic mt-1.5 border-l-2 border-slate-200 pl-2">
                            &ldquo;{c.notes}&rdquo;
                          </p>
                        )}
                      </div>
                      <OverflowMenu
                        label={`Options for ${c.name}`}
                        items={[
                          {
                            id: 'edit-note',
                            label: 'Edit note',
                            icon: <Pencil className="w-4 h-4" />,
                            onClick: () => {
                              setEditingLegacy(c);
                              setLegacyName(c.name || '');
                              setLegacyType(c.communityType || 'hometown');
                              setLegacyConnType(c.connectionType || 'member');
                              setLegacyLabel(c.humanLabel || '');
                              setLegacyDesc(c.description || '');
                              setLegacyNotes(c.notes || '');
                              setLegacyErr(null);
                              setShowLegacyModal(true);
                            },
                          },
                          {
                            id: 'delete-note',
                            label: 'Delete note',
                            icon: <Trash2 className="w-4 h-4" />,
                            destructive: true,
                            dividerBefore: true,
                            onClick: () => void handleDeleteLegacyNote(c),
                          },
                        ]}
                      />
                    </div>
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 capitalize font-medium text-[#05224C]">
                        <Tag className="w-3 h-3 text-slate-400" />
                        {c.humanLabel || formatLegacyType(c.connectionType)}
                      </span>
                      <span>Private</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* Modal: Request to Join Community */}
      {joinTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-base truncate">Request to join {joinTarget.name}</h3>
                <p className="text-xs text-slate-200 mt-0.5">{formatLocationLine(joinTarget)}</p>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => setJoinTarget(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white hover:bg-white/10 font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitJoin} className="p-5 space-y-4 overflow-y-auto">
              {joinError && (
                <div role="alert" className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-900 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{joinError}</span>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                  How are you connected?
                </p>
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setJoinMemberType('resident')}
                    className={`w-full min-h-11 p-3.5 rounded-xl border text-left transition ${
                      joinMemberType === 'resident'
                        ? 'border-[#05224C] bg-sky-50/70 ring-1 ring-[#05224C]'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-900">Resident member</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      I live in this community or home area.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setJoinMemberType('extended')}
                    className={`w-full min-h-11 p-3.5 rounded-xl border text-left transition ${
                      joinMemberType === 'extended'
                        ? 'border-[#05224C] bg-sky-50/70 ring-1 ring-[#05224C]'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-900">Extended member</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      My home place is here by origin or family ties, and I live elsewhere.
                    </p>
                  </button>
                </div>
              </div>

              {primaryHomePlace && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-950 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Primary home place verified</span>
                  </p>
                  <p className="text-emerald-900">{formatHomePlaceSummary(primaryHomePlace)}</p>
                </div>
              )}

              <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 leading-relaxed">
                Your request waits for steward approval. Joining is voluntary: your personal and family records stay private and owned by you, and you can withdraw or leave at any time.
              </p>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  disabled={joinSubmitting}
                  onClick={() => setJoinTarget(null)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={joinSubmitting}
                  className="w-full sm:flex-1 min-h-11 px-5 py-2.5 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold transition disabled:opacity-60"
                >
                  {joinSubmitting ? 'Sending request…' : 'Send join request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Propose New Community */}
      {showProposeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-lg w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">Propose a new community</h3>
                <p className="text-xs text-slate-200 mt-0.5">
                  Starts in Forming status until members join
                </p>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => setShowProposeModal(false)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white hover:bg-white/10 font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitPropose} className="p-5 space-y-4 overflow-y-auto">
              {propError && (
                <div role="alert" className="p-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-900 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{propError}</span>
                </div>
              )}

              {!primaryHomePlace && (
                <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-950 space-y-2">
                  <p className="font-semibold">
                    You need a primary home place before proposing a community.
                  </p>
                  {onNavigateToPlaces && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowProposeModal(false);
                        onNavigateToPlaces();
                      }}
                      className="min-h-10 px-3 py-1.5 rounded-lg bg-[#05224C] text-white font-semibold"
                    >
                      Go to Places to add home place
                    </button>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Community Name
                </label>
                <input
                  type="text"
                  required
                  value={propName}
                  onChange={(e) => setPropName(e.target.value)}
                  placeholder="e.g. Umuahia Heritage Union"
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Community Kind
                  </label>
                  <select
                    value={propKind}
                    onChange={(e) => setPropKind(e.target.value as Release2CommunityKind)}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                  >
                    <option value="village">Village</option>
                    <option value="clan">Clan</option>
                    <option value="association">Association</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Your Member Type
                  </label>
                  <select
                    value={propMemberType}
                    onChange={(e) => setPropMemberType(e.target.value as CommunityMemberType)}
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                  >
                    <option value="resident">Resident</option>
                    <option value="extended">Extended member</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Country
                  </label>
                  <input
                    type="text"
                    required
                    value={propCountry}
                    onChange={(e) => setPropCountry(e.target.value)}
                    placeholder="e.g. Nigeria"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    State / Region
                  </label>
                  <input
                    type="text"
                    value={propRegion}
                    onChange={(e) => setPropRegion(e.target.value)}
                    placeholder="e.g. Abia"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    District / LGA
                  </label>
                  <input
                    type="text"
                    value={propDistrict}
                    onChange={(e) => setPropDistrict(e.target.value)}
                    placeholder="e.g. Umuahia North"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                    Village / Town
                  </label>
                  <input
                    type="text"
                    value={propVillage}
                    onChange={(e) => setPropVillage(e.target.value)}
                    placeholder="e.g. Umuahia"
                    className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                  />
                </div>
              </div>

              {proposeHomeMatchPreview && (
                <div
                  className={`rounded-xl border p-3 text-xs ${
                    proposeHomeMatchPreview.matches
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : 'border-amber-200 bg-amber-50 text-amber-950'
                  }`}
                >
                  {proposeHomeMatchPreview.reason}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Description (Optional)
                </label>
                <textarea
                  rows={2}
                  value={propDescription}
                  onChange={(e) => setPropDescription(e.target.value)}
                  maxLength={1500}
                  placeholder="Share who this community brings together."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">
                  Your Steward Group Perspective
                </label>
                <select
                  value={propStewardGroup}
                  onChange={(e) => setPropStewardGroup(e.target.value as CommunityStewardGroup)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-[#05224C] focus:outline-none"
                >
                  <option value="general">General community</option>
                  <option value="elders">Elders</option>
                  <option value="women">Women</option>
                  <option value="youth">Youth</option>
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  Communities are encouraged to appoint additional stewards from elders, women, and youth.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 space-y-1">
                <p className="font-bold text-slate-900">
                  Activation threshold: 20 confirmed members (default placeholder)
                </p>
                <p className="leading-relaxed">
                  New communities start in Forming status. The directory, notice board, and member counts stay locked until 20 confirmed members join. Only a platform admin can adjust this threshold, and never below the minimum group size of 5.
                </p>
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  disabled={propSubmitting}
                  onClick={() => setShowProposeModal(false)}
                  className="w-full sm:w-auto min-h-11 px-4 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={propSubmitting || !primaryHomePlace}
                  className="w-full sm:flex-1 min-h-11 px-5 py-2.5 rounded-xl bg-[#05224C] hover:bg-[#07306b] text-white text-sm font-semibold transition disabled:opacity-50"
                >
                  {propSubmitting ? 'Creating…' : 'Propose community'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirm Leave Community */}
      {leaveTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white rounded-2xl p-6 shadow-xl border border-slate-200 space-y-4">
            <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
              <LogOut className="w-6 h-6" />
            </div>
            <div className="space-y-2.5">
              <h3 className="font-bold text-slate-900 text-base text-center">
                Leave {leaveTarget.discovery.name}?
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed text-center">
                Before you confirm, here is what happens:
              </p>
              <ul className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5 list-disc pl-6">
                <li>Your membership status changes to Left and you are removed from the member register.</li>
                <li>Your community directory entry is removed right away.</li>
                <li>
                  Your count is removed from the{' '}
                  <span className="font-semibold">
                    {leaveTarget.membership.memberType === 'resident' ? 'resident' : 'extended member'}
                  </span>{' '}
                  total.
                </li>
                <li className="text-emerald-800 font-medium">
                  Your personal profile, family tree, places, and stories stay completely untouched.
                </li>
              </ul>
            </div>
            <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
              <button
                type="button"
                disabled={busyLeaveCid === leaveTarget.communityId}
                onClick={() => setLeaveTarget(null)}
                className="flex-1 min-h-11 px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={busyLeaveCid === leaveTarget.communityId}
                onClick={() => void handleConfirmWithdrawOrLeave(leaveTarget)}
                className="flex-1 min-h-11 px-4 py-2 text-sm font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition disabled:opacity-50"
              >
                {busyLeaveCid === leaveTarget.communityId ? 'Leaving…' : 'Leave community'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit existing legacy private note (if present) */}
      {showLegacyModal && editingLegacy && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between">
              <h3 className="font-bold text-base">Edit Private Community Note</h3>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => {
                  setShowLegacyModal(false);
                  setEditingLegacy(null);
                }}
                className="min-h-10 min-w-10 rounded-lg text-slate-200 hover:text-white font-bold"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleSaveLegacyNote} className="p-5 space-y-3.5 overflow-y-auto">
              {legacyErr && (
                <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {legacyErr}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Name</label>
                <input
                  type="text"
                  required
                  value={legacyName}
                  onChange={(e) => setLegacyName(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Custom Label</label>
                <input
                  type="text"
                  value={legacyLabel}
                  onChange={(e) => setLegacyLabel(e.target.value)}
                  className="w-full min-h-11 px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Description</label>
                <textarea
                  rows={2}
                  value={legacyDesc}
                  onChange={(e) => setLegacyDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase mb-1">Private Notes</label>
                <textarea
                  rows={2}
                  value={legacyNotes}
                  onChange={(e) => setLegacyNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowLegacyModal(false);
                    setEditingLegacy(null);
                  }}
                  className="min-h-11 px-4 py-2 text-sm text-slate-600"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={legacySaving}
                  className="min-h-11 px-5 py-2 rounded-xl bg-[#05224C] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {legacySaving ? t('common.saving') : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Public Non-Member Community Profile */}
      {viewingPublicProfile && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="max-w-4xl w-full bg-slate-50 rounded-2xl shadow-xl border border-slate-200 overflow-hidden flex flex-col max-h-[92dvh]">
            <div className="bg-[#05224C] px-5 py-4 text-white flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-base truncate">
                  {viewingPublicProfile.profile.visibility.showName
                    ? viewingPublicProfile.profile.name ||
                      viewingPublicProfile.discovery?.name ||
                      'Community Profile'
                    : 'Community Profile'}
                </h3>
                <p className="text-xs text-slate-200 mt-0.5">
                  Shared non-member view (approved by community stewards)
                </p>
              </div>
              <button
                type="button"
                aria-label={t('common.close')}
                onClick={() => setViewingPublicProfile(null)}
                className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white hover:bg-white/10 font-bold"
              >
                ✕
              </button>
            </div>
            <div className="p-4 sm:p-6 overflow-y-auto">
              <CommunityProfileView
                mode="public"
                publicProfile={viewingPublicProfile.profile}
                fallbackDiscovery={viewingPublicProfile.discovery}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
