import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  BookOpen,
  Briefcase,
  Check,
  ChevronRight,
  Clock,
  Compass,
  Lock,
  MapPin,
  Search,
  Share2,
  ShieldCheck,
  UserPlus,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  dismissPersonSuggestionFs,
  getCommunityWorkspaceFs,
  getKinshipDiscoverySuggestionsFs,
  getSuggestMeToPeopleFs,
  getUserPlacesFs,
  listEnabledPublicProfilesFs,
  listMyCommunityMembershipsFs,
  listMyConnectionRequestsFs,
  listPeopleYouMayKnowFs,
  listPlaceFactsFs,
  listPublicOpportunitiesFs,
  listPublicPlacesFs,
  searchCommunityDiscoveriesFs,
  sendConnectionRequestFs,
  setSuggestMeToPeopleFs,
  submitOpportunityEnquiryFs,
  submitPlaceFactFs,
} from '../lib/firestore-repo.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import { searchCommunities } from '../lib/community-search.ts';
import type {
  CommunityDiscovery,
  CommunityHeritageLink,
  CommunityMembershipSummary,
  CommunityPoll,
  CommunityPublicProfile,
  CommunityResourceAskType,
  CommunityTrustLabel,
  ConnectionRequestRecord,
  KinshipDiscoveryMatch,
  OpportunityEnquiryPersona,
  PeopleSuggestionItem,
  PlaceFactCategory,
  PlaceFactRecord,
  PlaceTarget,
  PlaceWithConnection,
  PublicOpportunityRecord,
  PublicPlaceRecord,
} from '../types.ts';
import type { PersonProfileTarget } from './PersonProfileView.tsx';
import type { ConnectFlowTarget } from './HowDoYouKnowView.tsx';
import type { StewardRequestPrefill } from './StewardRequestFlow.tsx';

type DiscoverChip = 'for_you' | 'places' | 'people' | 'opportunities';
type OpportunityAskFilter =
  | 'all'
  | 'needs_support'
  | 'open_to_investment'
  | 'skills_wanted'
  | 'partnership';

interface DiscoverPlaceItem {
  id: string;
  publicPlaceId?: string;
  name: string;
  district: string;
  region: string;
  country: string;
  locationLine: string;
  factLine: string;
  summaryText: string;
  spotlightEligible: boolean;
  isUserPlace: boolean;
  isPrimaryHome: boolean;
  userPlace?: PlaceWithConnection;
  publicPlace?: PublicPlaceRecord;
  community?: CommunityDiscovery;
  publicProfile?: CommunityPublicProfile;
  membershipStatus?: 'confirmed' | 'pending' | null;
}

interface DiscoverOpportunityItem {
  id: string;
  resourceId: string;
  communityId: string;
  communityName: string;
  placeName: string;
  placeId: string;
  title: string;
  description: string;
  askType: CommunityResourceAskType;
  trustLabel: CommunityTrustLabel;
  contactName: string;
  contactDetails: string;
}

interface DiscoverLeadershipItem {
  poll: CommunityPoll;
  communityId: string;
  communityName: string;
}

interface DiscoverHistoryItem {
  id: string;
  placeName: string;
  communityId: string;
  communityName: string;
  eraOrPeriod: string;
  storyNote: string;
}

interface DiscoverViewProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  focusSearchNonce?: number;
  primaryHomePlaceId?: string | null;
  onOpenPlaces: () => void;
  onOpenPlace?: (target: PlaceTarget) => void;
  onOpenPerson?: (target: PersonProfileTarget) => void;
  onStartConnect?: (target: ConnectFlowTarget) => void;
  requestedPersonUids?: string[];
  openPeopleChipNonce?: number;
  refreshNonce?: number;
  onOpenCommunity: () => void;
  onSelectCommunity?: (communityId: string) => void;
  onJoinCommunity?: (community: CommunityDiscovery) => void;
  onOpenFamily?: () => void;
  onOpenConnections?: () => void;
  onConnectionsChanged?: () => void;
  stewardRequestsEnabled?: boolean;
  onOpenStewardRequest?: (prefill: StewardRequestPrefill) => void;
}

const DISCOVER_CHIPS: Array<{ id: DiscoverChip; label: string }> = [
  { id: 'for_you', label: 'For you' },
  { id: 'places', label: 'Places' },
  { id: 'people', label: 'People' },
  { id: 'opportunities', label: 'Opportunities' },
];

const ASK_FILTERS: Array<{ id: OpportunityAskFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'needs_support', label: 'Needs support' },
  { id: 'open_to_investment', label: 'Open to investment' },
  { id: 'skills_wanted', label: 'Skills wanted' },
  { id: 'partnership', label: 'Partnership' },
];

const ENQUIRY_PERSONAS: Array<{ id: OpportunityEnquiryPersona; label: string }> = [
  { id: 'member', label: 'Community member' },
  { id: 'diaspora', label: 'Diaspora member' },
  { id: 'partner', label: 'Investor or partner' },
];

const PLACE_FACT_CATEGORIES: Array<{ id: PlaceFactCategory; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'history', label: 'History' },
  { id: 'services', label: 'Services' },
  { id: 'needs', label: 'Community need' },
  { id: 'did_you_know', label: 'Did you know?' },
];

function formatAskTypeLabel(askType: CommunityResourceAskType): string {
  switch (askType) {
    case 'needs_support':
      return 'Needs support';
    case 'open_to_investment':
      return 'Open to investment';
    case 'skills_wanted':
      return 'Skills wanted';
    case 'partnership':
      return 'Partnership';
    default:
      return 'Opportunity';
  }
}

function askTagClasses(askType: CommunityResourceAskType): string {
  if (askType === 'needs_support') {
    return 'bg-gs-warning-bg text-gs-warning-fg';
  }
  if (askType === 'partnership') {
    return 'bg-gs-field text-gs-text';
  }
  return 'bg-gs-green-tint text-gs-green';
}

function formatTrustLabel(label: CommunityTrustLabel): string {
  switch (label) {
    case 'official_record':
      return 'Official record';
    case 'open_data':
      return 'Open data';
    case 'estimated':
      return 'Estimated';
    case 'community_verified':
    default:
      return 'Community verified';
  }
}

function formatConnectionType(type: PlaceWithConnection['connectionType']): string {
  switch (type) {
    case 'origin':
      return 'Place of origin';
    case 'family_ancestral':
      return 'Family heritage place';
    case 'birthplace':
      return 'Birthplace';
    case 'residence':
      return 'Place of residence';
    case 'work':
      return 'Workplace';
    case 'study':
      return 'Place of study';
    default:
      return 'Connected place';
  }
}

function normalizePlaceKey(name: string, country: string): string {
  return `${name.trim().toLowerCase()}::${country.trim().toLowerCase()}`;
}

function uniqueParts(parts: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const clean = (part || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out.join(', ');
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getSearchPlaceholder(chip: DiscoverChip): string {
  switch (chip) {
    case 'places':
      return 'Search places';
    case 'people':
      return 'Search people and families';
    case 'opportunities':
      return 'Search opportunities and resources';
    case 'for_you':
    default:
      return 'Search places, people and communities';
  }
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  searchQuery,
  onSearchChange,
  focusSearchNonce = 0,
  primaryHomePlaceId = null,
  onOpenPlaces,
  onOpenPlace,
  onOpenPerson,
  onStartConnect,
  requestedPersonUids = [],
  openPeopleChipNonce = 0,
  refreshNonce = 0,
  onOpenCommunity,
  onSelectCommunity,
  onJoinCommunity,
  onOpenFamily,
  onOpenConnections,
  onConnectionsChanged,
  stewardRequestsEnabled = false,
  onOpenStewardRequest,
}) => {
  const { currentUser } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);

  const [activeChip, setActiveChip] = useState<DiscoverChip>('for_you');
  const [selectedArea, setSelectedArea] = useState<string>('');
  const [askFilter, setAskFilter] = useState<OpportunityAskFilter>('all');

  const [userPlaces, setUserPlaces] = useState<PlaceWithConnection[]>([]);
  const [publicPlaces, setPublicPlaces] = useState<PublicPlaceRecord[]>([]);
  const [communities, setCommunities] = useState<CommunityDiscovery[]>([]);
  const [publicProfiles, setPublicProfiles] = useState<CommunityPublicProfile[]>([]);
  const [memberships, setMemberships] = useState<CommunityMembershipSummary[]>([]);
  const [opportunities, setOpportunities] = useState<DiscoverOpportunityItem[]>([]);
  const [openPolls, setOpenPolls] = useState<DiscoverLeadershipItem[]>([]);
  const [heritageStories, setHeritageStories] = useState<DiscoverHistoryItem[]>([]);
  const [kinMatches, setKinMatches] = useState<KinshipDiscoveryMatch[]>([]);
  const [peopleSuggestions, setPeopleSuggestions] = useState<PeopleSuggestionItem[]>([]);
  const [incomingConnectionRequests, setIncomingConnectionRequests] = useState<
    ConnectionRequestRecord[]
  >([]);
  const [suggestMeEnabled, setSuggestMeEnabled] = useState(false);
  const [savingSuggestMe, setSavingSuggestMe] = useState(false);
  const [loading, setLoading] = useState(true);

  const [selectedPlace, setSelectedPlace] = useState<DiscoverPlaceItem | null>(null);
  const [placeFacts, setPlaceFacts] = useState<PlaceFactRecord[]>([]);
  const [loadingPlaceFacts, setLoadingPlaceFacts] = useState(false);
  const [showSuggestFactForm, setShowSuggestFactForm] = useState(false);
  const [factCategory, setFactCategory] = useState<PlaceFactCategory>('overview');
  const [factSummary, setFactSummary] = useState('');
  const [factSource, setFactSource] = useState('');
  const [factSubmitting, setFactSubmitting] = useState(false);
  const [factFeedback, setFactFeedback] = useState<string | null>(null);

  const [enquiryTarget, setEnquiryTarget] = useState<DiscoverOpportunityItem | null>(null);
  const [enquiryPersona, setEnquiryPersona] = useState<OpportunityEnquiryPersona>('member');
  const [enquiryNote, setEnquiryNote] = useState('');
  const [enquirySubmitting, setEnquirySubmitting] = useState(false);
  const [enquiryError, setEnquiryError] = useState<string | null>(null);
  const [enquirySentNotice, setEnquirySentNotice] = useState<string | null>(null);

  const [peopleBusyUid, setPeopleBusyUid] = useState<string | null>(null);
  const [peopleNotice, setPeopleNotice] = useState<string | null>(null);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [inviteStatus, setInviteStatus] = useState<string | null>(null);

  const requestedSet = useMemo(() => new Set(requestedPersonUids), [requestedPersonUids]);

  useEffect(() => {
    if (focusSearchNonce > 0) {
      setActiveChip('for_you');
      const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [focusSearchNonce]);

  useEffect(() => {
    if (openPeopleChipNonce > 0) {
      setActiveChip('people');
    }
  }, [openPeopleChipNonce]);

  useEffect(() => {
    if (!currentUser?.uid) return;
    let cancelled = false;
    const uid = currentUser.uid;
    setLoading(true);

    Promise.all([
      getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]),
      listPublicPlacesFs().catch(() => [] as PublicPlaceRecord[]),
      searchCommunityDiscoveriesFs().catch(() => [] as CommunityDiscovery[]),
      listEnabledPublicProfilesFs().catch(() => [] as CommunityPublicProfile[]),
      listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]),
      listPublicOpportunitiesFs().catch(() => [] as PublicOpportunityRecord[]),
      getKinshipDiscoverySuggestionsFs(uid)
        .then((res) => res.suggestions)
        .catch(() => [] as KinshipDiscoveryMatch[]),
      listPeopleYouMayKnowFs(uid).catch(() => [] as PeopleSuggestionItem[]),
      listMyConnectionRequestsFs(uid).catch(() => ({
        incoming: [] as ConnectionRequestRecord[],
        outgoing: [] as ConnectionRequestRecord[],
      })),
      getSuggestMeToPeopleFs(uid).catch(() => false),
    ])
      .then(
        async ([
          loadedPlaces,
          loadedPublicPlaces,
          loadedCommunities,
          loadedProfiles,
          loadedMemberships,
          loadedPublicOpps,
          loadedKin,
          loadedPeopleSugs,
          loadedConnReqs,
          loadedSuggestMe,
        ]) => {
          if (cancelled) return;
          setUserPlaces(loadedPlaces);
          setPublicPlaces(loadedPublicPlaces.filter((p) => Boolean(p.approvedByUid)));
          setCommunities(loadedCommunities);
          setPublicProfiles(loadedProfiles);
          setMemberships(loadedMemberships);
          setKinMatches(loadedKin);
          setPeopleSuggestions(loadedPeopleSugs);
          setIncomingConnectionRequests(
            loadedConnReqs.incoming.filter((r) => r.status === 'pending'),
          );
          setSuggestMeEnabled(loadedSuggestMe);

          const confirmedMemberships = loadedMemberships.filter(
            (m) => m.membership.status === 'confirmed',
          );

          const workspaces = await Promise.all(
            confirmedMemberships.slice(0, 6).map((m) =>
              getCommunityWorkspaceFs(uid, m.communityId)
                .then((ws) => ({ summary: m, ws }))
                .catch(() => null),
            ),
          );

          if (cancelled) return;

          const oppByKey = new Map<string, DiscoverOpportunityItem>();
          for (const pubOpp of loadedPublicOpps) {
            const dedupeKey = `${pubOpp.communityId}__${pubOpp.resourceId}`;
            oppByKey.set(dedupeKey, {
              id: pubOpp.id,
              resourceId: pubOpp.resourceId,
              communityId: pubOpp.communityId,
              communityName: pubOpp.communityName,
              placeName: pubOpp.placeName,
              placeId: normalizePlaceKey(pubOpp.placeName, pubOpp.country),
              title: pubOpp.title,
              description: pubOpp.description,
              askType: pubOpp.askType,
              trustLabel: pubOpp.trustLabel,
              contactName: pubOpp.contactName,
              contactDetails: pubOpp.contactDetails,
            });
          }

          const nextPolls: DiscoverLeadershipItem[] = [];
          const nextStories: DiscoverHistoryItem[] = [];
          const seenStoryIds = new Set<string>();

          for (const item of workspaces) {
            if (!item) continue;
            const comm = item.ws.community;
            const placeName = comm.village || comm.district || comm.region || comm.name;
            const placeId = normalizePlaceKey(placeName, comm.country);

            for (const res of item.ws.resources) {
              if (res.resourceKind === 'opportunity' && res.status === 'published') {
                const dedupeKey = `${comm.id}__${res.id}`;
                if (!oppByKey.has(dedupeKey)) {
                  oppByKey.set(dedupeKey, {
                    id: res.id,
                    resourceId: res.id,
                    communityId: comm.id,
                    communityName: comm.name,
                    placeName,
                    placeId,
                    title: res.title,
                    description: res.description,
                    askType: res.askType,
                    trustLabel: res.trustLabel,
                    contactName: res.contactName,
                    contactDetails: res.contactDetails,
                  });
                }
              }
            }

            for (const poll of item.ws.polls) {
              if (poll.status === 'open') {
                nextPolls.push({
                  poll,
                  communityId: comm.id,
                  communityName: comm.name,
                });
              }
            }

            for (const link of item.ws.heritageLinks as CommunityHeritageLink[]) {
              if (link.storyNote.trim() && !seenStoryIds.has(link.id)) {
                seenStoryIds.add(link.id);
                nextStories.push({
                  id: link.id,
                  placeName: link.originPlaceName || placeName,
                  communityId: comm.id,
                  communityName: comm.name,
                  eraOrPeriod: link.eraOrPeriod,
                  storyNote: link.storyNote,
                });
              }
            }
          }

          for (const prof of loadedProfiles) {
            for (const link of prof.heritageLinks || []) {
              if (link.storyNote.trim() && !seenStoryIds.has(link.id)) {
                seenStoryIds.add(link.id);
                nextStories.push({
                  id: link.id,
                  placeName: link.originPlaceName || prof.village || prof.name,
                  communityId: prof.communityId,
                  communityName: prof.name,
                  eraOrPeriod: link.eraOrPeriod,
                  storyNote: link.storyNote,
                });
              }
            }
          }

          setOpportunities(Array.from(oppByKey.values()));
          setOpenPolls(nextPolls);
          setHeritageStories(nextStories);
        },
      )
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentUser?.uid, refreshNonce]);

  // Load approved place facts whenever a public place sheet is opened
  useEffect(() => {
    setPlaceFacts([]);
    setShowSuggestFactForm(false);
    setFactSummary('');
    setFactSource('');
    setFactFeedback(null);
    if (!selectedPlace?.publicPlaceId) return;
    let cancelled = false;
    setLoadingPlaceFacts(true);
    listPlaceFactsFs(selectedPlace.publicPlaceId)
      .then((facts) => {
        if (!cancelled) setPlaceFacts(facts);
      })
      .catch(() => {
        if (!cancelled) setPlaceFacts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingPlaceFacts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlace?.publicPlaceId]);

  const membershipByCommunityId = useMemo(() => {
    const map = new Map<string, CommunityMembershipSummary>();
    for (const m of memberships) map.set(m.communityId, m);
    return map;
  }, [memberships]);

  const publicProfileByCommunityId = useMemo(() => {
    const map = new Map<string, CommunityPublicProfile>();
    for (const prof of publicProfiles) map.set(prof.communityId, prof);
    return map;
  }, [publicProfiles]);

  const communityById = useMemo(() => {
    const map = new Map<string, CommunityDiscovery>();
    for (const c of communities) map.set(c.communityId, c);
    return map;
  }, [communities]);

  const discoverPlaces = useMemo<DiscoverPlaceItem[]>(() => {
    const byKey = new Map<string, DiscoverPlaceItem>();

    // 1. Approved public places catalog
    for (const pp of publicPlaces) {
      const key = normalizePlaceKey(pp.name, pp.country);
      const comm = pp.communityId ? communityById.get(pp.communityId) : undefined;
      const profile = pp.communityId ? publicProfileByCommunityId.get(pp.communityId) : undefined;
      const mem = pp.communityId ? membershipByCommunityId.get(pp.communityId) : undefined;
      const memStatus =
        mem?.membership.status === 'confirmed'
          ? 'confirmed'
          : mem?.membership.status === 'pending'
            ? 'pending'
            : null;
      const locationLine = uniqueParts([pp.district, pp.region, pp.country]) || pp.country;
      byKey.set(key, {
        id: key,
        publicPlaceId: pp.id,
        name: pp.name,
        district: pp.district,
        region: pp.region,
        country: pp.country,
        locationLine,
        factLine:
          pp.summary.trim() && pp.summary.trim().length <= 90
            ? pp.summary.trim()
            : comm
              ? `${comm.status === 'active' ? 'Active' : 'Forming'} community · ${comm.name}`
              : locationLine,
        summaryText: pp.summary.trim() || profile?.description?.trim() || '',
        spotlightEligible: pp.spotlightEligible,
        isUserPlace: false,
        isPrimaryHome: false,
        publicPlace: pp,
        community: comm,
        publicProfile: profile,
        membershipStatus: memStatus,
      });
    }

    // 2. User's own connected places
    for (const p of userPlaces) {
      const displayName = p.villageLocality || p.townCity || p.name;
      const key = normalizePlaceKey(displayName, p.country);
      const isPrimaryHome =
        (primaryHomePlaceId != null && p.docId === primaryHomePlaceId) ||
        p.connectionType === 'origin';
      const locationLine = uniqueParts([p.districtLga, p.stateRegion, p.country]);
      const baseFact = isPrimaryHome
        ? 'Your primary home place'
        : formatConnectionType(p.connectionType);

      const existing = byKey.get(key);
      if (existing) {
        existing.isUserPlace = true;
        existing.isPrimaryHome = existing.isPrimaryHome || isPrimaryHome;
        existing.userPlace = p;
        existing.district = existing.district || p.districtLga || '';
        existing.region = existing.region || p.stateRegion || '';
        existing.locationLine =
          uniqueParts([existing.district, existing.region, existing.country]) ||
          existing.locationLine;
      } else {
        byKey.set(key, {
          id: key,
          name: displayName,
          district: p.districtLga || '',
          region: p.stateRegion || '',
          country: p.country || '',
          locationLine: locationLine || p.country,
          factLine: baseFact,
          summaryText: p.notes?.trim() || '',
          spotlightEligible: isPrimaryHome,
          isUserPlace: true,
          isPrimaryHome,
          userPlace: p,
        });
      }
    }

    // 3. Places linked to discoverable communities
    for (const comm of communities) {
      const placeName = comm.village || comm.district || comm.region || comm.name;
      const key = normalizePlaceKey(placeName, comm.country);
      const profile = publicProfileByCommunityId.get(comm.communityId);
      const mem = membershipByCommunityId.get(comm.communityId);
      const memStatus =
        mem?.membership.status === 'confirmed'
          ? 'confirmed'
          : mem?.membership.status === 'pending'
            ? 'pending'
            : null;
      const statusFact =
        comm.status === 'active'
          ? `Active community · ${comm.name}`
          : `Forming community · ${comm.name}`;

      const existing = byKey.get(key);
      if (existing) {
        if (!existing.community) {
          existing.community = comm;
          existing.publicProfile = profile;
          existing.membershipStatus = memStatus;
          existing.district = existing.district || comm.district || '';
          existing.region = existing.region || comm.region || '';
          existing.locationLine =
            uniqueParts([existing.district, existing.region, existing.country]) ||
            existing.locationLine;
          if (!existing.summaryText && profile?.description?.trim()) {
            existing.summaryText = profile.description.trim();
          }
          if (existing.isUserPlace) {
            existing.factLine = `${existing.factLine} · ${comm.status === 'active' ? 'Active community' : 'Forming community'}`;
          }
        }
      } else {
        byKey.set(key, {
          id: key,
          name: placeName,
          district: comm.district || '',
          region: comm.region || '',
          country: comm.country || '',
          locationLine: uniqueParts([comm.district, comm.region, comm.country]) || comm.country,
          factLine:
            profile?.description?.trim() && profile.description.trim().length <= 80
              ? profile.description.trim()
              : statusFact,
          summaryText: profile?.description?.trim() || '',
          spotlightEligible: comm.status === 'active',
          isUserPlace: false,
          isPrimaryHome: false,
          community: comm,
          publicProfile: profile,
          membershipStatus: memStatus,
        });
      }
    }

    return Array.from(byKey.values()).sort((a, b) => {
      if (a.isPrimaryHome !== b.isPrimaryHome) return a.isPrimaryHome ? -1 : 1;
      if (a.isUserPlace !== b.isUserPlace) return a.isUserPlace ? -1 : 1;
      const aActive = a.community?.status === 'active' ? 1 : 0;
      const bActive = b.community?.status === 'active' ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;
      return a.name.localeCompare(b.name);
    });
  }, [
    publicPlaces,
    userPlaces,
    communities,
    primaryHomePlaceId,
    communityById,
    publicProfileByCommunityId,
    membershipByCommunityId,
  ]);

  const areaChips = useMemo(() => {
    const seen = new Set<string>();
    const chips: string[] = [];
    for (const place of discoverPlaces) {
      for (const candidate of [place.region, place.district]) {
        const clean = candidate.trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        chips.push(clean);
      }
    }
    return chips.slice(0, 12);
  }, [discoverPlaces]);

  const spotlightPlace = useMemo<DiscoverPlaceItem | null>(() => {
    if (discoverPlaces.length === 0) return null;
    const curated = discoverPlaces.find((p) => p.publicPlace && p.spotlightEligible);
    if (curated) return curated;
    const activeWithDesc = discoverPlaces.find(
      (p) => p.community?.status === 'active' && Boolean(p.summaryText),
    );
    if (activeWithDesc) return activeWithDesc;
    const primary = discoverPlaces.find((p) => p.isPrimaryHome);
    if (primary) return primary;
    return discoverPlaces[0];
  }, [discoverPlaces]);

  const trimmed = searchQuery.trim().toLowerCase();

  const searchedPlaces = useMemo(() => {
    let list = discoverPlaces;
    if (selectedArea) {
      const target = selectedArea.toLowerCase();
      list = list.filter(
        (p) => p.region.toLowerCase() === target || p.district.toLowerCase() === target,
      );
    }
    if (!trimmed) return list;
    return list.filter((p) =>
      [p.name, p.district, p.region, p.country, p.factLine, p.summaryText, p.community?.name]
        .filter(Boolean)
        .some((part) => String(part).toLowerCase().includes(trimmed)),
    );
  }, [discoverPlaces, selectedArea, trimmed]);

  const searchedCommunities = useMemo(
    () => searchCommunities(communities, searchQuery, 'all'),
    [communities, searchQuery],
  );

  const searchedOpportunities = useMemo(() => {
    return opportunities.filter((item) => {
      if (askFilter !== 'all' && item.askType !== askFilter) return false;
      if (!trimmed) return true;
      return [
        item.title,
        item.description,
        item.placeName,
        item.communityName,
        formatAskTypeLabel(item.askType),
      ]
        .filter(Boolean)
        .some((part) => part.toLowerCase().includes(trimmed));
    });
  }, [opportunities, askFilter, trimmed]);

  const searchedPeople = useMemo(() => {
    if (!trimmed) return peopleSuggestions;
    return peopleSuggestions.filter((p) =>
      [p.displayName, p.reason].some((part) => part.toLowerCase().includes(trimmed)),
    );
  }, [peopleSuggestions, trimmed]);

  const searchedKinMatches = useMemo(() => {
    if (!trimmed) return kinMatches;
    return kinMatches.filter((m) =>
      [m.discoveredByName, m.personName, m.suggestedRelationship, m.branchLabel]
        .filter(Boolean)
        .some((part) => String(part).toLowerCase().includes(trimmed)),
    );
  }, [kinMatches, trimmed]);

  const openDiscoverPlace = (place: DiscoverPlaceItem) => {
    if (onOpenPlace) {
      onOpenPlace({
        placeId: place.publicPlaceId,
        name: place.name,
        district: place.district || undefined,
        region: place.region || undefined,
        country: place.country || undefined,
        communityId: place.community?.communityId || undefined,
      });
      return;
    }
    setSelectedPlace(place);
  };

  const handleOpenPlaceById = (placeId: string, fallbackCommunityId?: string) => {
    const found = discoverPlaces.find((p) => p.id === placeId);
    if (found) {
      openDiscoverPlace(found);
      return;
    }
    if (fallbackCommunityId && onSelectCommunity) {
      onSelectCommunity(fallbackCommunityId);
      return;
    }
    onOpenPlaces();
  };

  const handleCommunityAction = (
    comm: CommunityDiscovery,
    status?: 'confirmed' | 'pending' | null,
  ) => {
    setSelectedPlace(null);
    if (status === 'confirmed') {
      if (onSelectCommunity) onSelectCommunity(comm.communityId);
      else onOpenCommunity();
      return;
    }
    if (onJoinCommunity) {
      onJoinCommunity(comm);
      return;
    }
    if (onSelectCommunity) onSelectCommunity(comm.communityId);
    else onOpenCommunity();
  };

  const handleConnectPerson = async (person: PeopleSuggestionItem) => {
    if (!currentUser?.uid) return;
    if (onStartConnect) {
      onStartConnect({
        uid: person.uid,
        displayName: person.displayName,
        avatarUrl: person.avatarUrl || undefined,
        reason: person.reason,
      });
      return;
    }
    setPeopleBusyUid(person.uid);
    setPeopleError(null);
    try {
      await sendConnectionRequestFs(
        currentUser.uid,
        person.uid,
        person.displayName,
        person.reason,
      );
      setPeopleSuggestions((prev) => prev.filter((p) => p.uid !== person.uid));
      setPeopleNotice(`Connection request sent to ${person.displayName}.`);
      onConnectionsChanged?.();
      window.setTimeout(() => setPeopleNotice(null), 4000);
    } catch (err) {
      setPeopleError(formatFirestoreUiError(err, 'Could not send connection request.'));
    } finally {
      setPeopleBusyUid(null);
    }
  };

  const handleDismissPerson = async (person: PeopleSuggestionItem) => {
    if (!currentUser?.uid) return;
    setPeopleBusyUid(person.uid);
    setPeopleError(null);
    try {
      await dismissPersonSuggestionFs(currentUser.uid, person.uid);
      setPeopleSuggestions((prev) => prev.filter((p) => p.uid !== person.uid));
    } catch (err) {
      setPeopleError(formatFirestoreUiError(err, 'Could not dismiss suggestion.'));
    } finally {
      setPeopleBusyUid(null);
    }
  };

  const handleToggleSuggestMe = async () => {
    if (!currentUser?.uid || savingSuggestMe) return;
    const next = !suggestMeEnabled;
    setSavingSuggestMe(true);
    setPeopleError(null);
    try {
      await setSuggestMeToPeopleFs(currentUser.uid, next);
      setSuggestMeEnabled(next);
      setPeopleNotice(
        next
          ? 'You can now be suggested to people who share a place or community with you.'
          : 'You are hidden from People you may know suggestions.',
      );
      window.setTimeout(() => setPeopleNotice(null), 4000);
    } catch (err) {
      setPeopleError(formatFirestoreUiError(err, 'Could not update suggestion setting.'));
    } finally {
      setSavingSuggestMe(false);
    }
  };

  const handleSubmitEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !enquiryTarget) return;
    setEnquirySubmitting(true);
    setEnquiryError(null);
    try {
      await submitOpportunityEnquiryFs(currentUser.uid, {
        communityId: enquiryTarget.communityId,
        opportunityId: enquiryTarget.id,
        opportunityTitle: enquiryTarget.title,
        persona: enquiryPersona,
        note: enquiryNote.trim(),
      });
      setEnquirySentNotice(
        `Enquiry sent to verified community contacts in ${enquiryTarget.communityName}.`,
      );
      setEnquiryTarget(null);
      window.setTimeout(() => setEnquirySentNotice(null), 5000);
    } catch (err) {
      setEnquiryError(formatFirestoreUiError(err, 'Could not send your enquiry.'));
    } finally {
      setEnquirySubmitting(false);
    }
  };

  const handleSubmitPlaceFact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !selectedPlace?.publicPlaceId) return;
    if (!factSummary.trim()) return;
    setFactSubmitting(true);
    setFactFeedback(null);
    try {
      await submitPlaceFactFs(currentUser.uid, selectedPlace.publicPlaceId, {
        category: factCategory,
        summary: factSummary.trim(),
        source: factSource.trim(),
        trustLabel: 'community_verified',
      });
      setFactSummary('');
      setFactSource('');
      setShowSuggestFactForm(false);
      setFactFeedback(
        'Thanks — your fact or correction was submitted and is waiting for approval.',
      );
    } catch (err) {
      setFactFeedback(formatFirestoreUiError(err, 'Could not submit fact right now.'));
    } finally {
      setFactSubmitting(false);
    }
  };

  const handleShareInvite = async () => {
    const inviteUrl = window.location.origin;
    const shareText = `Join me on GeoSmart to record our places and family history: ${inviteUrl}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: 'Join me on GeoSmart',
          text: 'Record your place of origin, family tree, and community heritage on GeoSmart.',
          url: inviteUrl,
        });
        setInviteStatus('Invite link shared.');
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareText);
        setInviteStatus('Invite link copied. Share it anywhere.');
        window.setTimeout(() => setInviteStatus(null), 4000);
        return;
      }
      setInviteStatus(`Share this link: ${inviteUrl}`);
    } catch {
      // User dismissed share sheet
    }
  };

  const waitingConnectionsCount = incomingConnectionRequests.length;
  const hasSearchQuery = trimmed.length > 0;
  const totalSearchHits =
    searchedPlaces.length +
    searchedCommunities.length +
    searchedOpportunities.length +
    searchedPeople.length +
    searchedKinMatches.length;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 px-4 pt-2 pb-6 sm:px-6 sm:py-6">
      <h1 className="text-[22px] font-bold tracking-tight text-gs-text">Discovery</h1>

      {/* Body search bar — searches places, communities, people and opportunities */}
      <label className="flex h-12 w-full items-center gap-2 rounded-[24px] bg-gs-field px-3.5 text-gs-muted focus-within:ring-2 focus-within:ring-gs-green">
        <Search className="h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={getSearchPlaceholder(activeChip)}
          aria-label={getSearchPlaceholder(activeChip)}
          className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-gs-text placeholder:text-gs-muted outline-none"
        />
        {searchQuery.length > 0 && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label="Clear search"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gs-muted hover:text-gs-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </label>

      {/* Four filter chips: For you, Places, People, Opportunities (no Communities chip, no sideways scroll) */}
      <div
        role="tablist"
        aria-label="Discover sections"
        className="flex flex-wrap items-center gap-1.5 sm:gap-2"
      >
        {DISCOVER_CHIPS.map((chip) => {
          const isSelected = activeChip === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveChip(chip.id)}
              className={`min-h-11 rounded-[22px] px-2.5 sm:px-4 text-[13px] whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                isSelected
                  ? 'border border-gs-green bg-gs-green font-bold text-white'
                  : 'border border-gs-border bg-gs-surface font-semibold text-gs-text hover:bg-gs-bg'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {enquirySentNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl bg-gs-success-bg px-3.5 py-2.5 text-[13px] font-semibold text-gs-success-fg"
        >
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{enquirySentNotice}</span>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center text-[14px] text-gs-muted">
          Loading discoveries…
        </div>
      ) : hasSearchQuery ? (
        /* Unified Search Results (includes Communities as required) */
        <div className="space-y-5">
          {totalSearchHits === 0 ? (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <Compass className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-[16px] font-bold text-gs-text">No matches found</p>
                <p className="text-[14px] text-gs-muted">
                  Try another place, community, or keyword — or add your place of origin.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text hover:bg-gs-bg"
                >
                  Clear search
                </button>
                <button
                  type="button"
                  onClick={onOpenPlaces}
                  className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white hover:opacity-95"
                >
                  Add your place
                </button>
              </div>
              {stewardRequestsEnabled && onOpenStewardRequest && (
                <div className="border-t border-gs-border pt-3 space-y-2">
                  <p className="text-[13px] text-gs-muted">
                    No community exists for &ldquo;{searchQuery.trim()}&rdquo; yet.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenStewardRequest({
                        requestKind: 'start_new',
                        communityName: searchQuery.trim(),
                        placeName: searchQuery.trim(),
                      })
                    }
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
                  >
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Start or steward a community</span>
                  </button>
                </div>
              )}
            </section>
          ) : (
            <>
              {searchedPlaces.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="text-[17px] font-bold text-gs-text">Places</h2>
                  <div className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
                    {searchedPlaces.map((place) => (
                      <button
                        key={place.id}
                        type="button"
                        onClick={() => openDiscoverPlace(place)}
                        className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gs-bg"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-[15px] font-bold text-gs-text">
                              {place.name}
                            </span>
                            {place.isUserPlace && (
                              <span className="rounded-full bg-gs-green-tint px-2 py-0.5 text-[11px] font-semibold text-gs-green">
                                Your place
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[13px] text-gs-muted">
                            {place.locationLine || place.factLine}
                          </p>
                        </div>
                        <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {searchedCommunities.length > 0 ? (
                <section className="space-y-2.5">
                  <h2 className="text-[17px] font-bold text-gs-text">Communities</h2>
                  <div className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
                    {searchedCommunities.slice(0, 10).map((hit) => {
                      const mem = membershipByCommunityId.get(hit.community.communityId);
                      const status =
                        mem?.membership.status === 'confirmed'
                          ? 'confirmed'
                          : mem?.membership.status === 'pending'
                            ? 'pending'
                            : null;
                      return (
                        <button
                          key={hit.community.communityId}
                          type="button"
                          onClick={() => handleCommunityAction(hit.community, status)}
                          className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-gs-bg"
                        >
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                            <Users className="h-5 w-5" aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[15px] font-bold text-gs-text">
                                {hit.community.name}
                              </span>
                              {hit.community.hasVettedSteward && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-gs-green-tint px-2 py-0.5 text-[11px] font-bold text-gs-green">
                                  <BadgeCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>Verified by GeoSmart</span>
                                </span>
                              )}
                              {hit.community.status !== 'active' && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-gs-warning-bg px-2 py-0.5 text-[11px] font-bold text-gs-warning-fg">
                                  <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>Pending</span>
                                </span>
                              )}
                              {status === 'confirmed' && (
                                <span className="rounded-full bg-gs-green-tint px-2 py-0.5 text-[11px] font-semibold text-gs-green">
                                  Joined
                                </span>
                              )}
                              {status === 'pending' && (
                                <span className="rounded-full bg-gs-warning-bg px-2 py-0.5 text-[11px] font-semibold text-gs-warning-fg">
                                  Waiting
                                </span>
                              )}
                            </span>
                            <span className="block truncate text-[13px] text-gs-muted">
                              {uniqueParts([
                                hit.community.village,
                                hit.community.district,
                                hit.community.region,
                                hit.community.country,
                              ])}
                            </span>
                          </span>
                          <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : stewardRequestsEnabled && onOpenStewardRequest ? (
                <section className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2.5">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                      <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <h2 className="text-[15px] font-bold text-gs-text">
                        No community found for &ldquo;{searchQuery.trim()}&rdquo;
                      </h2>
                      <p className="text-[13px] text-gs-muted">
                        Representing this place? Ask GeoSmart to start a community and vet you as a steward.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenStewardRequest({
                        requestKind: 'start_new',
                        communityName: searchQuery.trim(),
                        placeName: searchQuery.trim(),
                      })
                    }
                    className="min-h-11 w-full rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
                  >
                    Start or steward a community
                  </button>
                </section>
              ) : null}

              {searchedPeople.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="text-[17px] font-bold text-gs-text">People you may know</h2>
                  <div className="space-y-2.5">
                    {searchedPeople.map((person) => (
                      <div
                        key={person.uid}
                        className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenPerson?.({
                              uid: person.uid,
                              displayName: person.displayName,
                              avatarUrl: person.avatarUrl,
                              placeName: person.primaryPlaceName,
                              suggestionReasons: person.reason ? [person.reason] : undefined,
                            })
                          }
                          className="flex min-h-11 w-full items-center gap-3 rounded-xl text-left transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                        >
                          {person.avatarUrl ? (
                            <img
                              src={person.avatarUrl}
                              alt={person.displayName}
                              className="h-11 w-11 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[14px] font-bold text-gs-green">
                              {getInitials(person.displayName)}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[15px] font-bold text-gs-text">
                              {person.displayName}
                            </p>
                            <p className="truncate text-[13px] text-gs-muted">{person.reason}</p>
                          </div>
                        </button>
                        <div className="flex flex-wrap gap-2">
                          {requestedSet.has(person.uid) ? (
                            <button
                              type="button"
                              disabled
                              className="min-h-11 flex-1 rounded-[22px] bg-gs-field px-4 text-[14px] font-bold text-gs-muted"
                            >
                              Requested
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={peopleBusyUid === person.uid}
                              onClick={() => void handleConnectPerson(person)}
                              className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white hover:opacity-95 disabled:opacity-60"
                            >
                              Connect
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={peopleBusyUid === person.uid}
                            onClick={() => void handleDismissPerson(person)}
                            className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text hover:bg-gs-bg disabled:opacity-60"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {searchedOpportunities.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="text-[17px] font-bold text-gs-text">Opportunities</h2>
                  <div className="space-y-3">
                    {searchedOpportunities.map((item) => (
                      <article
                        key={item.id}
                        className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${askTagClasses(
                              item.askType,
                            )}`}
                          >
                            {formatAskTypeLabel(item.askType)}
                          </span>
                          <span className="text-[12px] text-gs-muted">
                            {formatTrustLabel(item.trustLabel)}
                          </span>
                        </div>
                        <h3 className="text-[16px] font-bold text-gs-text">{item.title}</h3>
                        {item.description && (
                          <p className="text-[14px] leading-relaxed text-gs-muted">
                            {item.description}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleOpenPlaceById(item.placeId, item.communityId)}
                            className="inline-flex min-h-11 items-center gap-1 text-[13px] font-bold text-gs-green hover:underline"
                          >
                            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{item.placeName}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEnquiryTarget(item);
                              setEnquiryPersona('member');
                              setEnquiryNote('');
                              setEnquiryError(null);
                            }}
                            className="min-h-11 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
                          >
                            I&rsquo;m interested
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              )}

              {searchedKinMatches.length > 0 && (
                <section className="space-y-2.5">
                  <h2 className="text-[17px] font-bold text-gs-text">Possible relatives</h2>
                  <div className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
                    {searchedKinMatches.map((match) => (
                      <button
                        key={match.invitationId}
                        type="button"
                        onClick={() => onOpenFamily?.()}
                        className="flex min-h-[60px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gs-bg"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-bold text-gs-text">
                            {match.discoveredByName}
                          </p>
                          <p className="truncate text-[13px] text-gs-muted">
                            Invited you to connect · {match.branchLabel || 'Family tree'}
                          </p>
                        </div>
                        <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      ) : activeChip === 'for_you' ? (
        /* ============================ FOR YOU VIEW ============================ */
        <div className="space-y-5">
          {/* 1. Spotlight card (only shown when real place/community content exists) */}
          {spotlightPlace && (
            <section className="rounded-2xl bg-gs-green p-4 sm:p-5 text-gs-surface space-y-2.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.06em] text-gs-on-green-label">
                {spotlightPlace.publicPlace
                  ? 'Spotlight · Place of the week'
                  : spotlightPlace.community?.status === 'active'
                    ? 'Spotlight · Active place'
                    : spotlightPlace.isPrimaryHome
                      ? 'Spotlight · Your place'
                      : 'Spotlight · Place'}
              </p>
              <h2 className="text-[20px] font-bold leading-snug text-gs-surface">
                {spotlightPlace.name}
                {spotlightPlace.region ? `, ${spotlightPlace.region}` : ''}
              </h2>
              <p className="text-[14px] leading-relaxed text-gs-on-green-body">
                {spotlightPlace.summaryText || spotlightPlace.factLine}
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => openDiscoverPlace(spotlightPlace)}
                  className="min-h-11 rounded-[22px] bg-gs-surface px-5 text-[14px] font-bold text-gs-green transition hover:opacity-95"
                >
                  Explore {spotlightPlace.name}
                </button>
              </div>
            </section>
          )}

          {/* 2. Places for you (2 cards side by side, or empty-row invitation) */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[17px] font-bold text-gs-text">Places for you</h2>
              <button
                type="button"
                onClick={() => setActiveChip('places')}
                className="min-h-11 inline-flex items-center px-1 text-[13px] font-semibold text-gs-green hover:underline"
              >
                See all
              </button>
            </div>

            {discoverPlaces.length > 0 ? (
              <div className="gs-two-col-cards gap-3">
                {discoverPlaces.slice(0, 2).map((place) => (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => openDiscoverPlace(place)}
                    className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface text-left transition hover:border-gs-green focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    {place.community?.photoUrl ? (
                      <img
                        src={place.community.photoUrl}
                        alt={place.name}
                        className="h-[72px] w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-[72px] w-full items-center justify-center bg-gs-green-tint text-gs-green">
                        <MapPin className="h-6 w-6" aria-hidden="true" />
                      </div>
                    )}
                    <div className="flex flex-1 flex-col justify-between gap-1 p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[14px] font-bold text-gs-text">
                          {place.name}
                        </span>
                        {place.isUserPlace && (
                          <span className="rounded-full bg-gs-green-tint px-2 py-0.5 text-[10px] font-bold text-gs-green">
                            Your place
                          </span>
                        )}
                      </div>
                      <span className="line-clamp-2 text-[12px] text-gs-muted">
                        {place.locationLine || place.factLine}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-5 space-y-2.5">
                <h3 className="text-[15px] font-bold text-gs-text">Help describe your place</h3>
                <p className="text-[14px] text-gs-muted">
                  Add your place of origin to see places connected to you and communities near home.
                </p>
                <button
                  type="button"
                  onClick={onOpenPlaces}
                  className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white transition hover:opacity-95"
                >
                  Add your place
                </button>
              </div>
            )}
          </section>

          {/* 3. Opportunities and resources (1 card when content exists, or calm invitation) */}
          <section className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-[17px] font-bold text-gs-text">
                Opportunities and resources
              </h2>
              <button
                type="button"
                onClick={() => setActiveChip('opportunities')}
                className="min-h-11 inline-flex items-center px-1 text-[13px] font-semibold text-gs-green hover:underline"
              >
                See all
              </button>
            </div>

            {opportunities.length > 0 ? (
              (() => {
                const featured = opportunities[0];
                return (
                  <article className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${askTagClasses(
                          featured.askType,
                        )}`}
                      >
                        {formatAskTypeLabel(featured.askType)}
                      </span>
                      <span className="text-[12px] text-gs-muted">
                        {formatTrustLabel(featured.trustLabel)}
                      </span>
                    </div>
                    <h3 className="text-[16px] font-bold text-gs-text">{featured.title}</h3>
                    {featured.description && (
                      <p className="text-[14px] leading-relaxed text-gs-muted">
                        {featured.description}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          handleOpenPlaceById(featured.placeId, featured.communityId)
                        }
                        className="inline-flex min-h-11 items-center gap-1 text-[13px] font-bold text-gs-green hover:underline"
                      >
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{featured.placeName}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEnquiryTarget(featured);
                          setEnquiryPersona('member');
                          setEnquiryNote('');
                          setEnquiryError(null);
                        }}
                        className="min-h-11 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green transition hover:bg-gs-green-tint"
                      >
                        I&rsquo;m interested
                      </button>
                    </div>
                  </article>
                );
              })()
            ) : (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2">
                <p className="text-[15px] font-bold text-gs-text">
                  Tell us what your community needs
                </p>
                <p className="text-[14px] text-gs-muted">
                  Published needs, skills wanted, and investment opportunities from communities appear here.
                </p>
                <button
                  type="button"
                  onClick={onOpenCommunity}
                  className="min-h-11 rounded-[22px] border border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green transition hover:bg-gs-green-tint"
                >
                  Open your communities
                </button>
              </div>
            )}
          </section>

          {/* 4. Optional fourth row (only when real content exists — capped at 4 rows total) */}
          {peopleSuggestions.length > 0 ? (
            <section className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[17px] font-bold text-gs-text">People you may know</h2>
                <button
                  type="button"
                  onClick={() => setActiveChip('people')}
                  className="min-h-11 inline-flex items-center px-1 text-[13px] font-semibold text-gs-green hover:underline"
                >
                  See all
                </button>
              </div>
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3">
                <div className="flex items-center gap-3">
                  {peopleSuggestions[0].avatarUrl ? (
                    <img
                      src={peopleSuggestions[0].avatarUrl}
                      alt={peopleSuggestions[0].displayName}
                      className="h-11 w-11 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[14px] font-bold text-gs-green">
                      {getInitials(peopleSuggestions[0].displayName)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold text-gs-text">
                      {peopleSuggestions[0].displayName}
                    </p>
                    <p className="truncate text-[13px] text-gs-muted">
                      {peopleSuggestions[0].reason}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={peopleBusyUid === peopleSuggestions[0].uid}
                    onClick={() => void handleConnectPerson(peopleSuggestions[0])}
                    className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white hover:opacity-95 disabled:opacity-60"
                  >
                    Connect
                  </button>
                  <button
                    type="button"
                    disabled={peopleBusyUid === peopleSuggestions[0].uid}
                    onClick={() => void handleDismissPerson(peopleSuggestions[0])}
                    className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text hover:bg-gs-bg disabled:opacity-60"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </section>
          ) : openPolls.length > 0 ? (
            <section className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[17px] font-bold text-gs-text">Leadership and decisions</h2>
                <button
                  type="button"
                  onClick={() => onSelectCommunity?.(openPolls[0].communityId)}
                  className="min-h-11 inline-flex items-center px-1 text-[13px] font-semibold text-gs-green hover:underline"
                >
                  See all
                </button>
              </div>
              <button
                type="button"
                onClick={() => onSelectCommunity?.(openPolls[0].communityId)}
                className="flex w-full items-start justify-between gap-3 rounded-2xl border border-gs-border bg-gs-surface p-4 text-left transition hover:bg-gs-bg"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                    <Vote className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[12px] font-semibold text-gs-green">
                      Open poll · {openPolls[0].communityName}
                    </p>
                    <p className="text-[15px] font-bold text-gs-text">
                      {openPolls[0].poll.question}
                    </p>
                    {openPolls[0].poll.closesNote && (
                      <p className="text-[13px] text-gs-muted">{openPolls[0].poll.closesNote}</p>
                    )}
                  </div>
                </div>
                <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            </section>
          ) : heritageStories.length > 0 ? (
            <section className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-[17px] font-bold text-gs-text">Did you know?</h2>
                <button
                  type="button"
                  onClick={() => onSelectCommunity?.(heritageStories[0].communityId)}
                  className="min-h-11 inline-flex items-center px-1 text-[13px] font-semibold text-gs-green hover:underline"
                >
                  See all
                </button>
              </div>
              <button
                type="button"
                onClick={() => onSelectCommunity?.(heritageStories[0].communityId)}
                className="flex w-full items-start justify-between gap-3 rounded-2xl border border-gs-border bg-gs-surface p-4 text-left transition hover:bg-gs-bg"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                    <BookOpen className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 space-y-1">
                    <p className="text-[12px] font-semibold text-gs-green">
                      {heritageStories[0].placeName}
                      {heritageStories[0].eraOrPeriod
                        ? ` · ${heritageStories[0].eraOrPeriod}`
                        : ''}
                    </p>
                    <p className="line-clamp-3 text-[14px] leading-relaxed text-gs-text">
                      {heritageStories[0].storyNote}
                    </p>
                  </div>
                </div>
                <ChevronRight className="mt-2 h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
              </button>
            </section>
          ) : null}
        </div>
      ) : activeChip === 'places' ? (
        /* ============================ PLACES VIEW ============================ */
        <div className="space-y-5">
          {/* Places for you list (map strip hidden until places have real coordinates) */}
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[17px] font-bold text-gs-text">Places for you</h2>
              {selectedArea && (
                <button
                  type="button"
                  onClick={() => setSelectedArea('')}
                  className="inline-flex min-h-11 items-center gap-1 rounded-[22px] bg-gs-green-tint px-3 text-[12px] font-bold text-gs-green"
                >
                  <span>Area: {selectedArea}</span>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {searchedPlaces.length > 0 ? (
              <div className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface">
                {searchedPlaces.map((place) => (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => openDiscoverPlace(place)}
                    className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gs-bg"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[15px] font-bold text-gs-text">
                          {place.name}
                        </span>
                        {place.isUserPlace && (
                          <span className="rounded-full bg-gs-green-tint px-2 py-0.5 text-[11px] font-semibold text-gs-green">
                            Your place
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[13px] text-gs-muted">{place.factLine}</p>
                    </div>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                  <MapPin className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <p className="text-[16px] font-bold text-gs-text">
                    {selectedArea ? `No places in ${selectedArea} yet` : 'No places to show yet'}
                  </p>
                  <p className="text-[14px] text-gs-muted">
                    Add your place of origin to see places connected to you and communities near home.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={selectedArea ? () => setSelectedArea('') : onOpenPlaces}
                  className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white transition hover:opacity-95"
                >
                  {selectedArea ? 'Show all places' : 'Add your place'}
                </button>
              </div>
            )}
          </section>

          {/* Explore by area — state and local government chips wrapping onto a second line */}
          {areaChips.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-[17px] font-bold text-gs-text">Explore by area</h2>
              <div className="flex flex-wrap gap-2">
                {areaChips.map((area) => {
                  const active = selectedArea.toLowerCase() === area.toLowerCase();
                  return (
                    <button
                      key={area}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedArea(active ? '' : area)}
                      className={`min-h-11 rounded-[22px] px-4 text-[13px] transition ${
                        active
                          ? 'border border-gs-green bg-gs-green font-bold text-white'
                          : 'border border-gs-border bg-gs-surface font-semibold text-gs-text hover:bg-gs-bg'
                      }`}
                    >
                      {area}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      ) : activeChip === 'people' ? (
        /* ============================ PEOPLE VIEW ============================ */
        <div className="space-y-4">
          {/* Your connections row with count of waiting requests */}
          <button
            type="button"
            onClick={() => (onOpenConnections ? onOpenConnections() : onOpenFamily?.())}
            className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-2xl border border-gs-border bg-gs-surface p-3.5 text-left transition hover:bg-gs-bg"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <Users className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-bold text-gs-text">Your connections</span>
                <span className="block truncate text-[13px] text-gs-muted">
                  {waitingConnectionsCount > 0
                    ? `${waitingConnectionsCount} waiting ${waitingConnectionsCount === 1 ? 'request' : 'requests'}`
                    : 'No waiting requests'}
                </span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {waitingConnectionsCount > 0 && (
                <span className="rounded-full bg-gs-ochre px-2.5 py-0.5 text-[12px] font-bold text-white tabular-nums">
                  {waitingConnectionsCount}
                </span>
              )}
              <ChevronRight className="h-5 w-5 text-gs-muted" aria-hidden="true" />
            </span>
          </button>

          {/* Privacy note + inline opt-in toggle for "Suggest me to people who may know me" */}
          <div className="rounded-2xl border border-gs-border bg-gs-field p-3.5 space-y-2.5">
            <div className="flex items-center gap-2.5 text-[13px] text-gs-muted">
              <Lock className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
              <span>Only people who chose to be visible appear. Phone contacts are never read.</span>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-gs-border pt-2.5">
              <span className="text-[13px] font-semibold text-gs-text">
                Suggest me to people who may know me
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={suggestMeEnabled}
                aria-label="Suggest me to people who may know me"
                disabled={savingSuggestMe}
                onClick={() => void handleToggleSuggestMe()}
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
                  suggestMeEnabled ? 'bg-gs-green' : 'bg-gs-border'
                }`}
              >
                <span
                  className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-transform ${
                    suggestMeEnabled ? 'left-6' : 'left-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {peopleNotice && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl bg-gs-success-bg px-3.5 py-2.5 text-[13px] font-semibold text-gs-success-fg"
            >
              <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{peopleNotice}</span>
            </div>
          )}

          {peopleError && (
            <div
              role="alert"
              className="rounded-xl bg-gs-error-bg px-3.5 py-2.5 text-[13px] font-semibold text-gs-error-fg"
            >
              {peopleError}
            </div>
          )}

          {/* People you may know */}
          <section className="space-y-2.5">
            <h2 className="text-[17px] font-bold text-gs-text">People you may know</h2>
            {peopleSuggestions.length > 0 ? (
              <div className="space-y-2.5">
                {peopleSuggestions.map((person) => {
                  const busy = peopleBusyUid === person.uid;
                  return (
                    <div
                      key={person.uid}
                      className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPerson?.({
                            uid: person.uid,
                            displayName: person.displayName,
                            avatarUrl: person.avatarUrl,
                            placeName: person.primaryPlaceName,
                            suggestionReasons: person.reason ? [person.reason] : undefined,
                          })
                        }
                        className="flex min-h-11 w-full items-center gap-3 rounded-xl text-left transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                      >
                        {person.avatarUrl ? (
                          <img
                            src={person.avatarUrl}
                            alt={person.displayName}
                            className="h-11 w-11 shrink-0 rounded-full object-cover"
                          />
                        ) : (
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[14px] font-bold text-gs-green">
                            {getInitials(person.displayName)}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[15px] font-bold text-gs-text">
                            {person.displayName}
                          </p>
                          <p className="truncate text-[13px] text-gs-muted">{person.reason}</p>
                        </div>
                      </button>
                      <div className="flex flex-wrap gap-2">
                        {requestedSet.has(person.uid) ? (
                          <button
                            type="button"
                            disabled
                            className="min-h-11 flex-1 rounded-[22px] bg-gs-field px-4 text-[14px] font-bold text-gs-muted"
                          >
                            Requested
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConnectPerson(person)}
                            className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white transition hover:opacity-95 disabled:opacity-60"
                          >
                            Connect
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDismissPerson(person)}
                          className="min-h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text transition hover:bg-gs-bg disabled:opacity-60"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-5 space-y-2">
                <p className="text-[15px] font-bold text-gs-text">No people suggestions yet</p>
                <p className="text-[14px] leading-relaxed text-gs-muted">
                  People who choose to be visible and share a place or active community with you will appear here. Add your place of origin or join a community to see matches.
                </p>
              </div>
            )}
          </section>

          {/* Possible relatives row */}
          <section className="space-y-2.5">
            <h2 className="text-[17px] font-bold text-gs-text">Possible relatives</h2>
            <button
              type="button"
              onClick={() => onOpenFamily?.()}
              className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-2xl border border-gs-border bg-gs-surface p-4 text-left transition hover:bg-gs-bg"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                  <UserPlus className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-bold text-gs-text">
                    {kinMatches.length > 0
                      ? `${kinMatches.length} possible ${kinMatches.length === 1 ? 'relative' : 'relatives'} to review`
                      : 'No possible relatives waiting'}
                  </span>
                  <span className="block truncate text-[13px] text-gs-muted">
                    {kinMatches.length > 0
                      ? `From ${kinMatches[0].discoveredByName} · review in Family`
                      : 'Relatives who invite you to their family tree appear here'}
                  </span>
                </span>
              </span>
              <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
            </button>
          </section>

          {/* Not on GeoSmart yet? Invite card */}
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gs-border bg-gs-surface p-4">
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2 className="text-[15px] font-bold text-gs-text">Not on GeoSmart yet?</h2>
              <p className="text-[13px] text-gs-muted">
                Share a link to invite friends, neighbours or relatives. Phone contacts are never read.
              </p>
              {inviteStatus && (
                <p role="status" className="pt-1 text-[13px] font-semibold text-gs-success-fg">
                  {inviteStatus}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleShareInvite()}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white transition hover:opacity-95"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>Invite</span>
            </button>
          </section>
        </div>
      ) : (
        /* ============================ OPPORTUNITIES VIEW ============================ */
        <div className="space-y-4">
          {/* Single "Type of ask" filter */}
          <div className="space-y-2">
            <p className="text-[12px] font-bold uppercase tracking-[0.04em] text-gs-muted">
              Type of ask
            </p>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {ASK_FILTERS.map((f) => {
                const active = askFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setAskFilter(f.id)}
                    className={`min-h-11 rounded-[22px] px-3.5 text-[13px] whitespace-nowrap transition ${
                      active
                        ? 'border border-gs-green bg-gs-green font-bold text-white'
                        : 'border border-gs-border bg-gs-surface font-semibold text-gs-text hover:bg-gs-bg'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          {searchedOpportunities.length > 0 ? (
            <div className="space-y-3">
              {searchedOpportunities.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${askTagClasses(
                        item.askType,
                      )}`}
                    >
                      {formatAskTypeLabel(item.askType)}
                    </span>
                    <span className="text-[12px] text-gs-muted">
                      {formatTrustLabel(item.trustLabel)}
                    </span>
                  </div>
                  <h3 className="text-[16px] font-bold text-gs-text">{item.title}</h3>
                  {item.description && (
                    <p className="text-[14px] leading-relaxed text-gs-muted">
                      {item.description}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenPlaceById(item.placeId, item.communityId)}
                      className="inline-flex min-h-11 items-center gap-1 text-[13px] font-bold text-gs-green hover:underline"
                    >
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{item.placeName}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEnquiryTarget(item);
                        setEnquiryPersona('member');
                        setEnquiryNote('');
                        setEnquiryError(null);
                      }}
                      className="min-h-11 rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[14px] font-bold text-gs-green transition hover:bg-gs-green-tint"
                    >
                      I&rsquo;m interested
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <Briefcase className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p className="text-[16px] font-bold text-gs-text">
                  {askFilter === 'all'
                    ? 'No opportunities listed yet'
                    : `No opportunities under "${ASK_FILTERS.find((f) => f.id === askFilter)?.label}"`}
                </p>
                <p className="text-[14px] text-gs-muted">
                  {askFilter === 'all'
                    ? 'Published needs, skills wanted, and partnership opportunities from communities appear here.'
                    : 'Try another filter or explore places and communities.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {askFilter !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => setAskFilter('all')}
                    className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white"
                  >
                    Show all opportunities
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setActiveChip('places')}
                    className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white"
                  >
                    Explore places
                  </button>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* MODAL: Place Summary Sheet (with verified facts + ONE community card) */}
      {selectedPlace && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="discover-place-sheet-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedPlace(null);
          }}
        >
          <div className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="discover-place-sheet-title"
                    className="text-[20px] font-bold text-gs-text"
                  >
                    {selectedPlace.name}
                  </h2>
                  {selectedPlace.isUserPlace && (
                    <span className="rounded-full bg-gs-green-tint px-2.5 py-0.5 text-[11px] font-semibold text-gs-green">
                      Your place
                    </span>
                  )}
                </div>
                {selectedPlace.locationLine && (
                  <p className="text-[13px] text-gs-muted">{selectedPlace.locationLine}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close place details"
                onClick={() => setSelectedPlace(null)}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {selectedPlace.summaryText ? (
              <div className="space-y-1">
                <p className="text-[12px] font-bold uppercase tracking-[0.04em] text-gs-muted">
                  About · Community verified
                </p>
                <p className="text-[14px] leading-relaxed text-gs-text">
                  {selectedPlace.summaryText}
                </p>
              </div>
            ) : (
              <p className="text-[14px] text-gs-muted">{selectedPlace.factLine}</p>
            )}

            {/* Verified Place Facts (when place exists in /places) */}
            {selectedPlace.publicPlaceId && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] font-bold uppercase tracking-[0.04em] text-gs-muted">
                    Verified place facts
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowSuggestFactForm((v) => !v)}
                    className="text-[12px] font-bold text-gs-green hover:underline"
                  >
                    {showSuggestFactForm ? 'Cancel' : 'Suggest a correction'}
                  </button>
                </div>

                {factFeedback && (
                  <p role="status" className="rounded-xl bg-gs-field px-3 py-2 text-[13px] text-gs-text">
                    {factFeedback}
                  </p>
                )}

                {showSuggestFactForm && (
                  <form
                    onSubmit={(e) => void handleSubmitPlaceFact(e)}
                    className="space-y-2.5 rounded-xl border border-gs-border bg-gs-bg p-3"
                  >
                    <select
                      aria-label="Fact category"
                      value={factCategory}
                      onChange={(e) => setFactCategory(e.target.value as PlaceFactCategory)}
                      className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                    >
                      {PLACE_FACT_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <textarea
                      rows={3}
                      required
                      value={factSummary}
                      onChange={(e) => setFactSummary(e.target.value)}
                      placeholder="Describe the fact or correction in plain words…"
                      className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text"
                    />
                    <input
                      type="text"
                      value={factSource}
                      onChange={(e) => setFactSource(e.target.value)}
                      placeholder="Source (optional, e.g. community record)"
                      className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text"
                    />
                    <button
                      type="submit"
                      disabled={factSubmitting || !factSummary.trim()}
                      className="min-h-11 w-full rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white disabled:opacity-60"
                    >
                      {factSubmitting ? 'Submitting…' : 'Submit for approval'}
                    </button>
                  </form>
                )}

                {loadingPlaceFacts ? (
                  <p className="text-[13px] text-gs-muted">Loading facts…</p>
                ) : placeFacts.length > 0 ? (
                  <div className="space-y-2">
                    {placeFacts.map((f) => (
                      <div
                        key={f.id}
                        className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-1"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-gs-muted">
                          <span className="capitalize">{f.category.replace('_', ' ')}</span>
                          <span>·</span>
                          <span>{formatTrustLabel(f.trustLabel)}</span>
                        </div>
                        <p className="text-[13px] leading-relaxed text-gs-text">{f.summary}</p>
                        {f.source && (
                          <p className="text-[12px] text-gs-muted">Source: {f.source}</p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-[13px] text-gs-muted">
                    No approved facts recorded yet. You can suggest a fact or correction for review.
                  </p>
                )}
              </div>
            )}

            {/* ONE Community Card (links to community; never repeats community feed) */}
            {selectedPlace.community && (
              <div className="rounded-2xl border border-gs-border bg-gs-bg p-3.5 space-y-2.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                    <Users className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold text-gs-text">
                      {selectedPlace.community.name}
                    </p>
                    <p className="text-[12px] text-gs-muted">
                      {selectedPlace.community.status === 'active'
                        ? 'Active community'
                        : 'Forming community'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleCommunityAction(
                      selectedPlace.community!,
                      selectedPlace.membershipStatus,
                    )
                  }
                  className="min-h-11 w-full rounded-[22px] bg-gs-green px-4 text-[14px] font-bold text-white transition hover:opacity-95"
                >
                  {selectedPlace.membershipStatus === 'confirmed'
                    ? `Open ${selectedPlace.community.name}`
                    : selectedPlace.membershipStatus === 'pending'
                      ? 'View join request'
                      : `Join ${selectedPlace.community.name}`}
                </button>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setSelectedPlace(null)}
                className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text hover:bg-gs-bg"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedPlace(null);
                  onOpenPlaces();
                }}
                className="min-h-11 flex-1 rounded-[22px] border border-gs-green bg-gs-surface px-5 text-[14px] font-bold text-gs-green hover:bg-gs-green-tint"
              >
                {selectedPlace.isUserPlace ? 'Manage in Places' : "I'm from here"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Opportunity Enquiry ("I'm interested") — persists to communities/{cid}/opportunityEnquiries */}
      {enquiryTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="discover-opportunity-enquiry-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !enquirySubmitting) setEnquiryTarget(null);
          }}
        >
          <form
            onSubmit={(e) => void handleSubmitEnquiry(e)}
            className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="discover-opportunity-enquiry-title"
                className="text-[17px] font-bold text-gs-text"
              >
                Enquire about this opportunity
              </h2>
              <button
                type="button"
                aria-label="Close"
                disabled={enquirySubmitting}
                onClick={() => setEnquiryTarget(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-0.5">
              <p className="text-[15px] font-bold text-gs-text">{enquiryTarget.title}</p>
              <p className="text-[13px] text-gs-muted">
                {enquiryTarget.placeName} · {enquiryTarget.communityName}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[13px] font-bold text-gs-text">Who are you enquiring as?</p>
              {ENQUIRY_PERSONAS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={enquiryPersona === p.id}
                  onClick={() => setEnquiryPersona(p.id)}
                  className={`flex min-h-11 w-full items-center justify-between rounded-xl px-3.5 text-left text-[14px] font-semibold ${
                    enquiryPersona === p.id
                      ? 'border-2 border-gs-green bg-gs-green-tint text-gs-text'
                      : 'border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-bg'
                  }`}
                >
                  <span>{p.label}</span>
                  {enquiryPersona === p.id && (
                    <Check className="h-4 w-4 text-gs-green" aria-hidden="true" />
                  )}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="discover-enquiry-note"
                className="block text-[13px] font-bold text-gs-text"
              >
                Short note (optional)
              </label>
              <textarea
                id="discover-enquiry-note"
                rows={3}
                maxLength={1000}
                value={enquiryNote}
                onChange={(e) => setEnquiryNote(e.target.value)}
                placeholder="Briefly explain how you would like to help or connect…"
                className="w-full rounded-xl border border-gs-border bg-gs-field px-3.5 py-2.5 text-[14px] text-gs-text placeholder:text-gs-muted outline-none focus:ring-2 focus:ring-gs-green"
              />
            </div>

            {(enquiryTarget.contactName || enquiryTarget.contactDetails) && (
              <div className="rounded-xl bg-gs-field px-3.5 py-2.5 text-[13px] space-y-0.5">
                <p className="font-bold text-gs-text">Verified community contact</p>
                {enquiryTarget.contactName && (
                  <p className="text-gs-text">{enquiryTarget.contactName}</p>
                )}
                {enquiryTarget.contactDetails && (
                  <p className="text-gs-muted break-words">{enquiryTarget.contactDetails}</p>
                )}
              </div>
            )}

            <p className="text-[12px] leading-relaxed text-gs-muted">
              Your enquiry is sent to verified community contacts in {enquiryTarget.communityName}. GeoSmart provides introductions only — there are no payments or deal-making inside the app.
            </p>

            {enquiryError && (
              <p
                role="alert"
                className="rounded-xl bg-gs-error-bg px-3 py-2 text-[13px] font-semibold text-gs-error-fg"
              >
                {enquiryError}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                disabled={enquirySubmitting}
                onClick={() => setEnquiryTarget(null)}
                className="min-h-11 rounded-[22px] border border-gs-border px-5 text-[14px] font-bold text-gs-text hover:bg-gs-bg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={enquirySubmitting}
                className="min-h-11 flex-1 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white transition hover:opacity-95 disabled:opacity-60"
              >
                {enquirySubmitting ? 'Sending…' : 'Send enquiry'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
