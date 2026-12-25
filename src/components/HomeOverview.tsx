import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronRight,
  Image as ImageIcon,
  MapPin,
  Maximize2,
  Mic,
  RefreshCw,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { ZoomablePhotoStage } from './ZoomablePhotoStage.tsx';
import {
  getAccessibleWallBranchesFs,
  getBranchWallPhotoFallbackFs,
  getCommunityWorkspaceFs,
  getFamilyStoriesFs,
  getStoryPhotoFallbackFs,
  getUserFamilyTreeFs,
  getUserPlacesFs,
  listBranchWallPostsFs,
  listFamilyEventsFs,
  listIncomingChildHandoversFs,
  listMyClaimedChildProfilesFs,
  listMyCommunityMembershipsFs,
  listPlaceFactsFs,
  listPublicOpportunitiesFs,
  listPublicPlacesFs,
  listSkippedPromptIdsFs,
  searchCommunityDiscoveriesFs,
  setFamilyEventRsvpFs,
  skipFamilyPromptFs,
} from '../lib/firestore-repo.ts';
import { formatFamilyEventTypeLabel } from '../lib/branch-sharing.ts';
import { getOfflineHomeSnapshot, saveOfflineHomeSnapshot } from '../lib/offline-vault.ts';
import { formatFriendlyDateYmd } from '../lib/profile-visibility.ts';
import {
  doesPrimaryHomePlaceMatchCommunity,
  resolvePrimaryHomePlace,
} from '../lib/community-search.ts';
import {
  FAMILY_PROMPT_CATEGORY_LABELS,
  getPromptOfTheWeek,
} from '../lib/family-prompts.ts';
import {
  buildFamilyTreeNudges,
  loadDismissedTreeNudgeIds,
  saveDismissedTreeNudgeId,
} from '../lib/family-tree-nudges.ts';
import type { FamilySubView, WorkspaceSection } from '../lib/workspace-routes.ts';
import type { CommunityPageTab } from './CommunityPage.tsx';
import type {
  AccessibleWallBranch,
  ChildHandoverSummary,
  ChildProfileRecord,
  CommunityDiscovery,
  CommunityMembershipSummary,
  CommunityTrustLabel,
  FamilyEventRecord,
  FamilyEventRsvpStatus,
  FamilyEventType,
  FamilyStorySummary,
  FamilyTreeGraph,
  PlaceFactRecord,
  PlaceTarget,
  PlaceWithConnection,
  PublicOpportunityRecord,
  PublicPlaceRecord,
  RelationshipType,
  WorkspaceTab,
} from '../types.ts';

export interface HomeAddFamilyRequest {
  anchorPersonId: number;
  relationshipType: RelationshipType;
  promptHint?: string;
}

interface HomeOverviewProps {
  isActive?: boolean;
  onNavigate: (tab: WorkspaceSection, familyView?: FamilySubView) => void;
  onOpenPlace?: (target: PlaceTarget) => void;
  onOpenCommunityWorkspace?: (
    communityId: string,
    tab?: WorkspaceTab | CommunityPageTab,
  ) => void;
  onJoinCommunity?: (community: CommunityDiscovery) => void;
  onOpenHandoverReview?: (profile: ChildProfileRecord) => void;
  onOpenAddFamilyMember?: (request: HomeAddFamilyRequest) => void;
  onOpenStoryPrompt?: (promptId: string) => void;
  onOpenFamilyStories?: () => void;
  onOpenFamilyEvents?: () => void;
}

interface HomeFeedMediaMeta {
  source: 'wall' | 'story';
  mediaType: 'photo' | 'audio' | 'video';
  storagePath: string;
  branchKey?: string;
  postId?: string;
  storyId?: string;
  ownerUid?: string;
}

interface HomeFeedItem {
  id: string;
  sourceKind: 'family' | 'family_story' | 'community' | 'place';
  badgeLabel: string;
  trustLabel?: string;
  sourceLabel: string;
  communityId?: string;
  communityTab?: WorkspaceTab | CommunityPageTab;
  placeTarget?: PlaceTarget;
  authorName: string;
  title?: string;
  body: string;
  media?: HomeFeedMediaMeta;
  createdAtIso: string;
  createdAtMs: number;
}

interface HomeOfflineSnapshot {
  places: PlaceWithConnection[];
  accessibleBranches: AccessibleWallBranch[];
  myMemberships: CommunityMembershipSummary[];
  discoveries: CommunityDiscovery[];
  familyTree: FamilyTreeGraph | null;
  familyStories: FamilyStorySummary[];
  upcomingEvents: FamilyEventRecord[];
  skippedPromptIds: string[];
  feedItems: HomeFeedItem[];
}

interface NextStepPrompt {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  ctaLabel: string;
  onAction: () => void;
  onSkip?: () => void;
  canCycle?: boolean;
}

const HOME_RSVP_STANDARD_OPTIONS: Array<{ status: FamilyEventRsvpStatus; label: string }> = [
  { status: 'going', label: 'Going' },
  { status: 'maybe', label: 'Maybe' },
  { status: 'no', label: 'No' },
];

const HOME_RSVP_MEMORIAL_OPTIONS: Array<{ status: FamilyEventRsvpStatus; label: string }> = [
  { status: 'going', label: 'Attending' },
  { status: 'maybe', label: 'May attend' },
  { status: 'no', label: 'Unable to attend' },
];

function getHomeRsvpStatusLabel(
  status: FamilyEventRsvpStatus,
  eventType: FamilyEventType,
): string {
  const list = eventType === 'memorial' ? HOME_RSVP_MEMORIAL_OPTIONS : HOME_RSVP_STANDARD_OPTIONS;
  return list.find((item) => item.status === status)?.label || status;
}

const COMING_UP_EVENT_WINDOW_DAYS = 30;
const COMING_UP_AUTO_REMINDER_WINDOW_DAYS = 14;

function getDaysUntilYmd(ymd?: string | null): number | null {
  if (!ymd) return null;
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const eventUtc = Date.UTC(parts[0], parts[1] - 1, parts[2]);
  if (!Number.isFinite(eventUtc)) return null;
  return Math.round((eventUtc - todayUtc) / 86_400_000);
}

function formatEventCountdown(ymd?: string | null): string {
  const days = getDaysUntilYmd(ymd);
  if (days === null || days < 0) return '';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

function selectComingUpEvents(events: FamilyEventRecord[] | null | undefined): FamilyEventRecord[] {
  if (!Array.isArray(events)) return [];
  return events
    .filter((ev) => {
      const days = getDaysUntilYmd(ev.date);
      if (days === null || days < 0) return false;
      const isAutoReminder = Boolean(ev.isAutoGenerated || ev.isDerivedKinDate);
      const maxDays = isAutoReminder
        ? COMING_UP_AUTO_REMINDER_WINDOW_DAYS
        : COMING_UP_EVENT_WINDOW_DAYS;
      return days <= maxDays;
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 2);
}

function getEventBadgeParts(ymd?: string | null): { month: string; day: string } | null {
  if (!ymd) return null;
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  if (Number.isNaN(dt.getTime())) return null;
  return {
    month: dt.toLocaleDateString(undefined, { month: 'short' }).toUpperCase(),
    day: String(dt.getDate()),
  };
}

function formatTrustLabel(label?: CommunityTrustLabel | null): string | undefined {
  if (label === 'official_record') return 'Official record';
  if (label === 'open_data') return 'Open data';
  if (label === 'estimated') return 'Estimated';
  if (label === 'community_verified') return 'Community verified';
  return undefined;
}

function normalizePlaceToken(value?: string | null): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function getTimeGreeting(firstName: string): string {
  const hour = new Date().getHours();
  const base = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return firstName ? `${base}, ${firstName}` : base;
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

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= 0) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const diffDays = Math.floor(diffSec / 86400);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

function formatPlaceHeadline(place: PlaceWithConnection): string {
  const main = (place.name || place.villageLocality || place.townCity || '').trim();
  const secondary = (
    (place.districtLga && place.districtLga !== main ? place.districtLga : '') ||
    (place.stateRegion && place.stateRegion !== main ? place.stateRegion : '') ||
    place.country ||
    ''
  ).trim();
  return [main, secondary].filter(Boolean).join(', ');
}

function formatDiscoveryLocation(community: CommunityDiscovery): string {
  return (
    community.village?.trim() ||
    community.district?.trim() ||
    community.region?.trim() ||
    community.country?.trim() ||
    ''
  );
}

export const HomeOverview: React.FC<HomeOverviewProps> = ({
  isActive = true,
  onNavigate,
  onOpenPlace,
  onOpenCommunityWorkspace,
  onJoinCommunity,
  onOpenHandoverReview,
  onOpenAddFamilyMember,
  onOpenStoryPrompt,
  onOpenFamilyStories,
  onOpenFamilyEvents,
}) => {
  const { currentUser, emailVerificationRequired, userOverview } = useAuth();

  const [places, setPlaces] = useState<PlaceWithConnection[]>([]);
  const [placesLoaded, setPlacesLoaded] = useState(false);

  const [pendingHandovers, setPendingHandovers] = useState<ChildHandoverSummary[]>([]);
  const [unreviewedProfiles, setUnreviewedProfiles] = useState<ChildProfileRecord[]>([]);

  const [familyTree, setFamilyTree] = useState<FamilyTreeGraph | null>(null);
  const [familyStories, setFamilyStories] = useState<FamilyStorySummary[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<FamilyEventRecord[]>([]);
  const [skippedPromptIds, setSkippedPromptIds] = useState<string[]>([]);
  const [dismissedTreeNudgeIds, setDismissedTreeNudgeIds] = useState<string[]>([]);
  const [engagementIndex, setEngagementIndex] = useState(0);
  const [skippingPrompt, setSkippingPrompt] = useState(false);
  const [nextStepError, setNextStepError] = useState<string | null>(null);

  const [accessibleBranches, setAccessibleBranches] = useState<AccessibleWallBranch[]>([]);
  const [myMemberships, setMyMemberships] = useState<CommunityMembershipSummary[]>([]);
  const [discoveries, setDiscoveries] = useState<CommunityDiscovery[]>([]);
  const [feedItems, setFeedItems] = useState<HomeFeedItem[]>([]);
  const [feedLoaded, setFeedLoaded] = useState(false);
  const [feedMediaMap, setFeedMediaMap] = useState<Record<string, string>>({});
  const [feedMediaLoading, setFeedMediaLoading] = useState<Record<string, boolean>>({});
  const feedMediaRef = useRef<Record<string, string>>({});
  const feedMediaRequestedRef = useRef<Set<string>>(new Set());

  const [composeModalOpen, setComposeModalOpen] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<FamilyEventRecord | null>(null);
  const [busyEventRsvpStatus, setBusyEventRsvpStatus] = useState<FamilyEventRsvpStatus | null>(null);
  const [eventRsvpError, setEventRsvpError] = useState<string | null>(null);
  const [selectedFeedItem, setSelectedFeedItem] = useState<HomeFeedItem | null>(null);
  const [photoZoomed, setPhotoZoomed] = useState(false);

  const uid = currentUser?.uid || '';

  useEffect(() => {
    feedMediaRef.current = feedMediaMap;
  }, [feedMediaMap]);

  useEffect(() => {
    feedMediaRequestedRef.current.clear();
  }, [uid]);

  useEffect(() => {
    return () => {
      (Object.values(feedMediaRef.current) as string[]).forEach((url) => {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      });
    };
  }, []);

  useEffect(() => {
    setDismissedTreeNudgeIds(loadDismissedTreeNudgeIds(uid));
    setEngagementIndex(0);
    setNextStepError(null);
  }, [uid]);

  useEffect(() => {
    if (!composeModalOpen && !selectedEvent && !selectedFeedItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedFeedItem) {
          setSelectedFeedItem(null);
          setPhotoZoomed(false);
        } else if (selectedEvent) {
          setSelectedEvent(null);
          setEventRsvpError(null);
        } else if (composeModalOpen) {
          setComposeModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [composeModalOpen, selectedEvent, selectedFeedItem]);

  useEffect(() => {
    if (!uid || emailVerificationRequired) {
      setPlacesLoaded(true);
      setFeedLoaded(true);
      return;
    }
    if (!isActive) return;

    let cancelled = false;

    void getOfflineHomeSnapshot<HomeOfflineSnapshot>(uid).then((cached) => {
      if (cancelled || !cached) return;
      setPlaces((prev) => (prev.length > 0 ? prev : cached.places || []));
      setPlacesLoaded(true);
      setAccessibleBranches((prev) => (prev.length > 0 ? prev : cached.accessibleBranches || []));
      setMyMemberships((prev) => (prev.length > 0 ? prev : cached.myMemberships || []));
      setDiscoveries((prev) => (prev.length > 0 ? prev : cached.discoveries || []));
      setFamilyTree((prev) => prev || cached.familyTree || null);
      setFamilyStories((prev) => (prev.length > 0 ? prev : cached.familyStories || []));
      setUpcomingEvents((prev) => (prev.length > 0 ? prev : cached.upcomingEvents || []));
      setSkippedPromptIds((prev) => (prev.length > 0 ? prev : cached.skippedPromptIds || []));
      setFeedItems((prev) => (prev.length > 0 ? prev : cached.feedItems || []));
      setFeedLoaded(true);
    });

    const loadHomeData = async () => {
      try {
        const [
          loadedPlaces,
          handovers,
          claimedProfiles,
          branches,
          memberships,
          allDiscoveries,
          loadedTree,
          loadedStories,
          loadedSkippedPrompts,
          loadedEvents,
          publicPlaces,
          publicOpportunities,
        ] = await Promise.all([
          getUserPlacesFs(uid).catch(() => [] as PlaceWithConnection[]),
          listIncomingChildHandoversFs(uid).catch(() => [] as ChildHandoverSummary[]),
          listMyClaimedChildProfilesFs(uid).catch(() => [] as ChildProfileRecord[]),
          getAccessibleWallBranchesFs(uid).catch(() => [] as AccessibleWallBranch[]),
          listMyCommunityMembershipsFs(uid).catch(() => [] as CommunityMembershipSummary[]),
          searchCommunityDiscoveriesFs().catch(() => [] as CommunityDiscovery[]),
          getUserFamilyTreeFs(uid).catch(() => null),
          getFamilyStoriesFs(uid).catch(() => [] as FamilyStorySummary[]),
          listSkippedPromptIdsFs(uid).catch(() => [] as string[]),
          listFamilyEventsFs(uid).catch(() => [] as FamilyEventRecord[]),
          listPublicPlacesFs().catch(() => [] as PublicPlaceRecord[]),
          listPublicOpportunitiesFs().catch(() => [] as PublicOpportunityRecord[]),
        ]);

        if (cancelled) return;

        setPlaces(loadedPlaces);
        setPlacesLoaded(true);
        setPendingHandovers(handovers);
        setUnreviewedProfiles(claimedProfiles.filter((p) => !p.reviewCompletedAt));
        setAccessibleBranches(branches);
        setMyMemberships(memberships);
        setDiscoveries(allDiscoveries);
        setFamilyTree(loadedTree);
        const safeStories = Array.isArray(loadedStories) ? loadedStories : [];
        setFamilyStories(safeStories);
        const safeSkippedPrompts = Array.isArray(loadedSkippedPrompts) ? loadedSkippedPrompts : [];
        setSkippedPromptIds(safeSkippedPrompts);

        const nextUpcomingEvents = selectComingUpEvents(loadedEvents);
        setUpcomingEvents(nextUpcomingEvents);

        // Compute Wave 2 targets and fetch branch posts, community workspaces, and place facts in parallel
        const activeConfirmed = memberships.filter(
          (m) => m.membership.status === 'confirmed' && m.community?.status === 'active',
        );

        const resolvedPrimary = resolvePrimaryHomePlace(
          loadedPlaces,
          userOverview?.user?.primaryHomePlaceId || null,
        );
        const primaryName = resolvedPrimary
          ? resolvedPrimary.villageLocality || resolvedPrimary.townCity || resolvedPrimary.name
          : '';
        const primaryNorm = normalizePlaceToken(primaryName);
        const matchedPublicPlace = primaryNorm
          ? publicPlaces.find(
              (p) =>
                normalizePlaceToken(p.name) === primaryNorm ||
                (p.alternateNames || []).some((alt) => normalizePlaceToken(alt) === primaryNorm),
            ) || null
          : null;

        const [branchPostsList, workspaces, approvedPlaceFacts] = await Promise.all([
          Promise.all(
            branches.slice(0, 8).map((b) =>
              listBranchWallPostsFs(uid, b.branchKey).catch(() => []),
            ),
          ),
          Promise.all(
            activeConfirmed.slice(0, 6).map((m) =>
              getCommunityWorkspaceFs(uid, m.communityId).catch(() => null),
            ),
          ),
          matchedPublicPlace
            ? listPlaceFactsFs(matchedPublicPlace.id).catch(() => [] as PlaceFactRecord[])
            : Promise.resolve([] as PlaceFactRecord[]),
        ]);

        if (cancelled) return;

        const itemsByKey = new Map<string, HomeFeedItem>();

        // 1. Family branch wall posts
        for (const postList of branchPostsList) {
          for (const post of postList) {
            const key = `family:${post.id}`;
            if (itemsByKey.has(key)) continue;
            const createdAtIso = post.createdAt || post.updatedAt || '';
            const createdAtMs = Date.parse(createdAtIso) || 0;
            const body =
              post.body?.trim() ||
              (post.mediaType === 'photo'
                ? 'Shared a family photo.'
                : post.mediaType === 'audio'
                  ? 'Shared a family voice note.'
                  : '');
            if (!body) continue;
            const badgeLabel =
              post.mediaType === 'photo'
                ? 'Family photo'
                : post.mediaType === 'audio'
                  ? 'Family voice note'
                  : 'Family update';
            itemsByKey.set(key, {
              id: key,
              sourceKind: 'family',
              badgeLabel,
              sourceLabel: 'Family',
              authorName: post.authorName || 'Family member',
              body,
              media:
                (post.mediaType === 'photo' || post.mediaType === 'audio') && post.storagePath
                  ? {
                      source: 'wall',
                      mediaType: post.mediaType,
                      storagePath: post.storagePath,
                      branchKey: post.branchKey,
                      postId: post.id,
                    }
                  : undefined,
              createdAtIso,
              createdAtMs,
            });
          }
        }

        // 2. Family stories & Prompt-of-the-week answers (owner private + explicitly shared family stories)
        const ownerFallbackName =
          `${userOverview?.person?.firstName || ''} ${userOverview?.person?.lastName || ''}`.trim() ||
          userOverview?.user?.displayName ||
          'You';
        for (const story of safeStories.slice(0, 8)) {
          const key = `story:${story.storyId || story.id}`;
          if (itemsByKey.has(key)) continue;
          const createdAtIso = story.createdAt || '';
          const createdAtMs = Date.parse(createdAtIso) || 0;
          const isPromptAnswer = Boolean(story.promptId || story.promptQuestion);
          const mediaFallback =
            story.mediaType === 'audio'
              ? 'Recorded a family voice story.'
              : story.mediaType === 'photo'
                ? 'Shared a family photo story.'
                : story.mediaType === 'video'
                  ? 'Shared a family video story.'
                  : '';
          const title = (isPromptAnswer ? story.promptQuestion || story.title : story.title)?.trim();
          const body = story.description?.trim() || mediaFallback || title || '';
          if (!body) continue;
          const badgeLabel = isPromptAnswer
            ? 'Prompt answer'
            : story.mediaType === 'audio'
              ? 'Voice story'
              : story.mediaType === 'photo'
                ? 'Photo story'
                : story.mediaType === 'video'
                  ? 'Video story'
                  : 'Family story';
          itemsByKey.set(key, {
            id: key,
            sourceKind: 'family_story',
            badgeLabel,
            sourceLabel: story.visibility === 'private' ? 'Only you' : 'Family',
            authorName: story.isOwner
              ? ownerFallbackName
              : story.ownerName || 'Family member',
            title: title || undefined,
            body,
            media:
              (story.mediaType === 'photo' ||
                story.mediaType === 'audio' ||
                story.mediaType === 'video') &&
              story.storagePath &&
              story.storyId
                ? {
                    source: 'story',
                    mediaType: story.mediaType,
                    storagePath: story.storagePath,
                    storyId: story.storyId,
                    ownerUid: story.ownerUid,
                  }
                : undefined,
            createdAtIso,
            createdAtMs,
          });
        }

        // 3. Active confirmed community notices, open polls, and published resources
        for (const ws of workspaces) {
          if (!ws) continue;
          const commName = ws.community.name || 'Community';

          for (const notice of ws.notices) {
            if (notice.status !== 'published' || notice.moderationState === 'removed') continue;
            const key = `community:notice:${ws.community.id}:${notice.id}`;
            const createdAtIso = notice.createdAt || notice.updatedAt || '';
            const createdAtMs = Date.parse(createdAtIso) || 0;
            const body = notice.text?.trim() || notice.title?.trim() || '';
            if (!body) continue;
            itemsByKey.set(key, {
              id: key,
              sourceKind: 'community',
              badgeLabel: notice.pinned ? 'Pinned notice' : 'Community update',
              sourceLabel: commName,
              communityId: ws.community.id,
              communityTab: 'updates',
              authorName: notice.authorName || commName,
              title: notice.title?.trim() || undefined,
              body,
              createdAtIso,
              createdAtMs,
            });
          }

          for (const poll of ws.polls || []) {
            if (poll.status !== 'open') continue;
            const key = `community:poll:${ws.community.id}:${poll.id}`;
            const createdAtIso = poll.createdAt || poll.updatedAt || '';
            const createdAtMs = Date.parse(createdAtIso) || 0;
            const choicesCount = poll.options?.length || 0;
            const body =
              poll.description?.trim() ||
              (poll.totalVotes > 0
                ? `${choicesCount} choices · ${poll.totalVotes} ${poll.totalVotes === 1 ? 'vote' : 'votes'}`
                : `${choicesCount} choices — tap to share your view`);
            itemsByKey.set(key, {
              id: key,
              sourceKind: 'community',
              badgeLabel: 'Open poll',
              sourceLabel: commName,
              communityId: ws.community.id,
              communityTab: 'about',
              authorName: poll.createdByName || commName,
              title: poll.question?.trim() || 'Community poll',
              body,
              createdAtIso,
              createdAtMs,
            });
          }

          for (const resource of (ws.resources || []).slice(0, 4)) {
            if (resource.status !== 'published') continue;
            const key = `community:resource:${ws.community.id}:${resource.id}`;
            const createdAtIso = resource.createdAt || resource.updatedAt || '';
            const createdAtMs = Date.parse(createdAtIso) || 0;
            const body = resource.description?.trim() || resource.title?.trim() || '';
            if (!body) continue;
            itemsByKey.set(key, {
              id: key,
              sourceKind: 'community',
              badgeLabel:
                resource.resourceKind === 'opportunity'
                  ? 'Opportunity'
                  : resource.resourceKind === 'contact'
                    ? 'Community contact'
                    : 'Resource',
              trustLabel: formatTrustLabel(resource.trustLabel),
              sourceLabel: commName,
              communityId: ws.community.id,
              communityTab: 'resources',
              authorName: resource.createdByName || commName,
              title: resource.title?.trim() || undefined,
              body,
              createdAtIso,
              createdAtMs,
            });
          }
        }

        // 4. Up to 2 approved highlights from the user's primary home place
        if (resolvedPrimary && primaryName) {
          const primaryTarget: PlaceTarget = {
            placeId: matchedPublicPlace?.id,
            name: primaryName,
            district: resolvedPrimary.districtLga || matchedPublicPlace?.district || undefined,
            region: resolvedPrimary.stateRegion || matchedPublicPlace?.region || undefined,
            country: resolvedPrimary.country || matchedPublicPlace?.country || undefined,
          };
          const placeHighlights: HomeFeedItem[] = [];

          const matchingOpps = publicOpportunities
            .filter(
              (opp) =>
                opp.status === 'published' &&
                (normalizePlaceToken(opp.placeName) === primaryNorm ||
                  (resolvedPrimary.districtLga &&
                    normalizePlaceToken(opp.district) ===
                      normalizePlaceToken(resolvedPrimary.districtLga))),
            )
            .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));

          for (const opp of matchingOpps.slice(0, 2)) {
            const createdAtIso = opp.createdAt || opp.updatedAt || '';
            const createdAtMs = Date.parse(createdAtIso) || 0;
            placeHighlights.push({
              id: `place:opp:${opp.id}`,
              sourceKind: 'place',
              badgeLabel: opp.askType === 'needs_support' ? 'Community need' : 'Place opportunity',
              trustLabel: formatTrustLabel(opp.trustLabel),
              sourceLabel: primaryName,
              placeTarget: primaryTarget,
              authorName: opp.communityName || primaryName,
              title: opp.title?.trim() || undefined,
              body: opp.description?.trim() || opp.title?.trim() || '',
              createdAtIso,
              createdAtMs,
            });
          }

          const sortedFacts = [...approvedPlaceFacts]
            .filter((f) => f.status === 'approved' && Boolean(f.summary?.trim() || f.title?.trim()))
            .sort((a, b) => (Date.parse(b.updatedAt || b.createdAt) || 0) - (Date.parse(a.updatedAt || a.createdAt) || 0));

          for (const fact of sortedFacts.slice(0, 2)) {
            if (placeHighlights.length >= 2) break;
            const createdAtIso = fact.updatedAt || fact.createdAt || '';
            const createdAtMs = Date.parse(createdAtIso) || 0;
            placeHighlights.push({
              id: `place:fact:${fact.id}`,
              sourceKind: 'place',
              badgeLabel: fact.category === 'needs' ? 'Community need' : 'Place highlight',
              trustLabel: formatTrustLabel(fact.trustLabel),
              sourceLabel: primaryName,
              placeTarget: primaryTarget,
              authorName: primaryName,
              title: fact.title?.trim() || undefined,
              body: fact.summary?.trim() || fact.title?.trim() || '',
              createdAtIso,
              createdAtMs,
            });
          }

          for (const ph of placeHighlights) {
            itemsByKey.set(ph.id, ph);
          }
        }

        const merged = Array.from(itemsByKey.values())
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
          .slice(0, 14);

        setFeedItems(merged);
        setFeedLoaded(true);
        void saveOfflineHomeSnapshot(uid, {
          places: loadedPlaces,
          accessibleBranches: branches,
          myMemberships: memberships,
          discoveries: allDiscoveries,
          familyTree: loadedTree,
          familyStories: safeStories,
          upcomingEvents: nextUpcomingEvents,
          skippedPromptIds: safeSkippedPrompts,
          feedItems: merged,
        } satisfies HomeOfflineSnapshot);
      } catch {
        if (!cancelled) {
          setPlacesLoaded(true);
          setFeedLoaded(true);
        }
      }
    };

    void loadHomeData();

    const handleRefresh = () => {
      void loadHomeData();
    };
    window.addEventListener('geosmart:community-privacy-changed', handleRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener('geosmart:community-privacy-changed', handleRefresh);
    };
  }, [
    uid,
    isActive,
    emailVerificationRequired,
    userOverview?.stats.familyCount,
    userOverview?.stats.placesCount,
    userOverview?.stats.communitiesCount,
  ]);

  const fetchFeedItemMedia = useCallback(
    async (item: HomeFeedItem, options?: { forceRetry?: boolean; isCancelled?: () => boolean }) => {
      const media = item.media;
      if (!uid || !media?.storagePath) return;
      if (feedMediaRef.current[item.id]) return;
      if (!options?.forceRetry && feedMediaRequestedRef.current.has(item.id)) return;

      const isCancelled = options?.isCancelled || (() => false);
      feedMediaRequestedRef.current.add(item.id);
      setFeedMediaLoading((prev) => ({ ...prev, [item.id]: true }));
      try {
        const getToken = () =>
          currentUser ? currentUser.getIdToken().catch(() => null) : Promise.resolve(null);

        if (media.source === 'wall' && media.branchKey && media.postId) {
          if (media.mediaType === 'photo' && media.storagePath.includes('/wmedia_')) {
            const directUrl = await getBranchWallPhotoFallbackFs(
              media.branchKey,
              media.storagePath,
            );
            if (!isCancelled() && directUrl) {
              setFeedMediaMap((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: directUrl }));
              return;
            }
          }

          const token = await getToken();
          if (token) {
            const res = await fetch(
              `/api/branch-wall/${encodeURIComponent(media.branchKey)}/posts/${encodeURIComponent(media.postId)}/media`,
              {
                redirect: 'manual',
                headers: { Authorization: `Bearer ${token}` },
              },
            ).catch(() => null);
            if (res && res.ok && res.type !== 'opaqueredirect') {
              const blob = await res.blob();
              if (!isCancelled() && blob.size > 0) {
                const objectUrl = URL.createObjectURL(blob);
                setFeedMediaMap((prev) => {
                  if (prev[item.id]) {
                    URL.revokeObjectURL(objectUrl);
                    return prev;
                  }
                  return { ...prev, [item.id]: objectUrl };
                });
                return;
              }
            }
          }

          if (media.mediaType === 'photo') {
            const fallbackUrl = await getBranchWallPhotoFallbackFs(
              media.branchKey,
              media.storagePath,
            );
            if (!isCancelled() && fallbackUrl) {
              setFeedMediaMap((prev) =>
                prev[item.id] ? prev : { ...prev, [item.id]: fallbackUrl },
              );
            }
          }
          return;
        }

        if (media.source === 'story' && media.storyId) {
          if (media.mediaType === 'photo' && media.storagePath.includes('/smedia_')) {
            const directUrl = await getStoryPhotoFallbackFs(uid, {
              storyId: media.storyId,
              ownerUid: media.ownerUid,
              storagePath: media.storagePath,
            });
            if (!isCancelled() && directUrl) {
              setFeedMediaMap((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: directUrl }));
              return;
            }
          }

          const token = await getToken();
          if (token) {
            const ownerQuery =
              media.ownerUid && media.ownerUid !== uid
                ? `?ownerUid=${encodeURIComponent(media.ownerUid)}`
                : '';
            const res = await fetch(
              `/api/family/stories/${encodeURIComponent(media.storyId)}/media${ownerQuery}`,
              {
                redirect: 'manual',
                headers: { Authorization: `Bearer ${token}` },
              },
            ).catch(() => null);
            if (res && res.ok && res.type !== 'opaqueredirect') {
              const blob = await res.blob();
              if (!isCancelled() && blob.size > 0) {
                const objectUrl = URL.createObjectURL(blob);
                setFeedMediaMap((prev) => {
                  if (prev[item.id]) {
                    URL.revokeObjectURL(objectUrl);
                    return prev;
                  }
                  return { ...prev, [item.id]: objectUrl };
                });
                return;
              }
            }
          }

          if (media.mediaType === 'photo') {
            const fallbackUrl = await getStoryPhotoFallbackFs(uid, {
              storyId: media.storyId,
              ownerUid: media.ownerUid,
              storagePath: media.storagePath,
            });
            if (!isCancelled() && fallbackUrl) {
              setFeedMediaMap((prev) =>
                prev[item.id] ? prev : { ...prev, [item.id]: fallbackUrl },
              );
            }
          }
        }
      } catch {
        // Non-fatal on slow or offline connections
      } finally {
        if (isCancelled() && !feedMediaRef.current[item.id]) {
          feedMediaRequestedRef.current.delete(item.id);
        }
        if (!isCancelled()) {
          setFeedMediaLoading((prev) => {
            if (!prev[item.id]) return prev;
            const next = { ...prev };
            delete next[item.id];
            return next;
          });
        }
      }
    },
    [uid, currentUser],
  );

  useEffect(() => {
    if (!uid || !isActive || feedItems.length === 0) return;
    let cancelled = false;

    const toFetch = feedItems.filter(
      (item) =>
        Boolean(item.media?.storagePath) &&
        !feedMediaRef.current[item.id] &&
        !feedMediaRequestedRef.current.has(item.id),
    );
    if (toFetch.length === 0) return;

    for (const item of toFetch) {
      void fetchFeedItemMedia(item, { isCancelled: () => cancelled });
    }

    return () => {
      cancelled = true;
    };
  }, [feedItems, uid, isActive, fetchFeedItemMedia]);

  const handleHomeEventRsvp = useCallback(
    async (ev: FamilyEventRecord, status: FamilyEventRsvpStatus) => {
      if (!uid || busyEventRsvpStatus) return;
      setBusyEventRsvpStatus(status);
      setEventRsvpError(null);
      try {
        await setFamilyEventRsvpFs(uid, ev.id, status);
        const refreshed = await listFamilyEventsFs(uid).catch(() => null);
        if (Array.isArray(refreshed)) {
          setUpcomingEvents(selectComingUpEvents(refreshed));
          const updatedSelected = refreshed.find((item) => item.id === ev.id) || null;
          if (updatedSelected) {
            setSelectedEvent(updatedSelected);
          }
        } else {
          // Fallback local state update if refresh fails transiently
          const prevStatus = ev.myRsvp;
          const nextCounts = { ...ev.counts };
          if (prevStatus && nextCounts[prevStatus] > 0) {
            nextCounts[prevStatus] -= 1;
          }
          nextCounts[status] = (nextCounts[status] || 0) + 1;
          const updatedEv: FamilyEventRecord = {
            ...ev,
            myRsvp: status,
            counts: nextCounts,
          };
          setSelectedEvent(updatedEv);
          setUpcomingEvents((prev) => prev.map((item) => (item.id === ev.id ? updatedEv : item)));
        }
      } catch {
        setEventRsvpError("We couldn't save your response right now. Please try again.");
      } finally {
        setBusyEventRsvpStatus(null);
      }
    },
    [uid, busyEventRsvpStatus],
  );

  const stats = userOverview?.stats || {
    countriesCount: 0,
    placesCount: 0,
    communitiesCount: 0,
    familyCount: 0,
  };

  const firstName = useMemo(() => {
    const personFirst = userOverview?.person?.firstName?.trim();
    if (personFirst) return personFirst;
    const displayFirst = userOverview?.user?.displayName?.trim().split(/\s+/)[0];
    return displayFirst || '';
  }, [userOverview?.person?.firstName, userOverview?.user?.displayName]);

  const fullName = useMemo(() => {
    if (userOverview?.person?.firstName) {
      return `${userOverview.person.firstName} ${userOverview.person.lastName || ''}`.trim();
    }
    return userOverview?.user?.displayName || '';
  }, [userOverview?.person?.firstName, userOverview?.person?.lastName, userOverview?.user?.displayName]);

  const primaryPlace = useMemo(
    () => resolvePrimaryHomePlace(places, userOverview?.user?.primaryHomePlaceId || null),
    [places, userOverview?.user?.primaryHomePlaceId],
  );

  const activeConfirmedCommunities = useMemo(
    () =>
      myMemberships.filter(
        (m) => m.membership.status === 'confirmed' && m.community?.status === 'active',
      ),
    [myMemberships],
  );

  const exploreCommunities = useMemo(() => {
    const joinedOrPendingIds = new Set(myMemberships.map((m) => m.communityId));
    const available = discoveries.filter((d) => !joinedOrPendingIds.has(d.communityId));
    if (available.length === 0) return [];

    const ranked = [...available].sort((a, b) => {
      const aMatch = primaryPlace
        ? doesPrimaryHomePlaceMatchCommunity(primaryPlace, a).matches
        : false;
      const bMatch = primaryPlace
        ? doesPrimaryHomePlaceMatchCommunity(primaryPlace, b).matches
        : false;
      if (aMatch !== bMatch) return aMatch ? -1 : 1;
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    return ranked.slice(0, 2);
  }, [discoveries, myMemberships, primaryPlace]);

  const handleDismissTreeNudge = useCallback(
    (nudgeId: string) => {
      if (!uid) return;
      setNextStepError(null);
      const updated = saveDismissedTreeNudgeId(uid, nudgeId);
      setDismissedTreeNudgeIds(updated);
      setEngagementIndex(0);
    },
    [uid],
  );

  const handleSkipWeeklyPrompt = useCallback(
    async (promptId: string) => {
      if (!uid || skippingPrompt) return;
      setSkippingPrompt(true);
      setNextStepError(null);
      try {
        await skipFamilyPromptFs(uid, promptId);
        setSkippedPromptIds((prev) => (prev.includes(promptId) ? prev : [...prev, promptId]));
      } catch {
        setNextStepError("We couldn't skip that right now. Check your connection and try again.");
      } finally {
        setSkippingPrompt(false);
      }
    },
    [uid, skippingPrompt],
  );

  const engagementSteps = useMemo<NextStepPrompt[]>(() => {
    const steps: NextStepPrompt[] = [];

    const activeTreeNudges = buildFamilyTreeNudges(familyTree).filter(
      (n) => !dismissedTreeNudgeIds.includes(n.id),
    );
    for (const nudge of activeTreeNudges) {
      steps.push({
        id: nudge.id,
        eyebrow: nudge.eyebrow,
        title: nudge.title,
        body: nudge.body,
        ctaLabel: nudge.ctaLabel,
        onAction: () => {
          if (onOpenAddFamilyMember) {
            onOpenAddFamilyMember({
              anchorPersonId: nudge.anchorPersonId,
              relationshipType: nudge.relationshipType,
              promptHint: nudge.promptHint,
            });
          } else {
            onNavigate('family', 'tree');
          }
        },
        onSkip: () => handleDismissTreeNudge(nudge.id),
      });
    }

    const answeredPromptIds = familyStories
      .filter((s) => s.isOwner && Boolean(s.promptId))
      .map((s) => String(s.promptId));
    const excludedPrompts = new Set<string>([...skippedPromptIds, ...answeredPromptIds]);
    const weeklyPrompt = getPromptOfTheWeek(excludedPrompts);
    if (weeklyPrompt) {
      const categoryLabel = FAMILY_PROMPT_CATEGORY_LABELS[weeklyPrompt.category] || 'Family story';
      steps.push({
        id: `weekly_prompt_${weeklyPrompt.id}`,
        eyebrow: `Prompt of the week · ${categoryLabel}`,
        title: weeklyPrompt.question,
        body: weeklyPrompt.helper,
        ctaLabel: 'Answer prompt',
        onAction: () => {
          if (onOpenStoryPrompt) {
            onOpenStoryPrompt(weeklyPrompt.id);
          } else {
            onNavigate('family', 'wall');
          }
        },
        onSkip: () => void handleSkipWeeklyPrompt(weeklyPrompt.id),
      });
    }

    return steps;
  }, [
    familyTree,
    dismissedTreeNudgeIds,
    familyStories,
    skippedPromptIds,
    onOpenAddFamilyMember,
    onOpenStoryPrompt,
    onNavigate,
    handleDismissTreeNudge,
    handleSkipWeeklyPrompt,
  ]);

  const nextStep: NextStepPrompt | null = useMemo(() => {
    if (unreviewedProfiles.length > 0 && onOpenHandoverReview) {
      return {
        id: 'handover_review',
        eyebrow: 'Next step',
        title: 'Review your childhood record',
        body: 'Inspect every field and decide who can keep viewing it.',
        ctaLabel: 'Review record',
        onAction: () => onOpenHandoverReview(unreviewedProfiles[0]),
      };
    }
    if (pendingHandovers.length > 0) {
      return {
        id: 'handover_claim',
        eyebrow: 'Next step',
        title: 'Claim your childhood record',
        body: `${pendingHandovers[0].guardianName} prepared custody handover for you.`,
        ctaLabel: 'Review handover',
        onAction: () => onNavigate('family', 'invitations'),
      };
    }
    if (!placesLoaded) {
      return null;
    }
    if (!primaryPlace) {
      return {
        id: 'setup_place',
        eyebrow: 'Next step',
        title: 'Add your place of origin',
        body: 'Find relatives and neighbours from your home town.',
        ctaLabel: 'Add place',
        onAction: () => onNavigate('place'),
      };
    }
    if (stats.familyCount === 0) {
      return {
        id: 'setup_family',
        eyebrow: 'Next step',
        title: 'Add your first family member',
        body: 'Start building your family tree with a parent, sibling or child.',
        ctaLabel: 'Add family member',
        onAction: () => onNavigate('family'),
      };
    }
    if (stats.communitiesCount === 0) {
      return {
        id: 'setup_community',
        eyebrow: 'Next step',
        title: 'Join a community',
        body: 'Connect with people from your home town or heritage group.',
        ctaLabel: 'Find a community',
        onAction: () => onNavigate('discover'),
      };
    }
    if (!userOverview?.profile?.bio?.trim()) {
      return {
        id: 'setup_bio',
        eyebrow: 'Next step',
        title: 'Tell your family about yourself',
        body: 'Add a short introduction so relatives and connections recognise you.',
        ctaLabel: 'Edit profile',
        onAction: () => onNavigate('profile'),
      };
    }
    if (engagementSteps.length > 0) {
      const active = engagementSteps[engagementIndex % engagementSteps.length];
      return {
        ...active,
        canCycle: engagementSteps.length > 1,
      };
    }
    return null;
  }, [
    unreviewedProfiles,
    pendingHandovers,
    placesLoaded,
    primaryPlace,
    stats.familyCount,
    stats.communitiesCount,
    userOverview?.profile?.bio,
    engagementSteps,
    engagementIndex,
    onOpenHandoverReview,
    onNavigate,
  ]);

  const handleComposePress = () => {
    if (activeConfirmedCommunities.length > 0 && onOpenCommunityWorkspace) {
      setComposeModalOpen(true);
      return;
    }
    if (accessibleBranches.length > 0) {
      onNavigate('family', 'wall');
      return;
    }
    setComposeModalOpen(true);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 pt-3 pb-4 sm:px-6 sm:pt-5">
      {/* 1. Greeting */}
      <h1 className="mt-1 text-[22px] font-bold leading-tight text-gs-text">
        {getTimeGreeting(firstName)}
      </h1>

      {/* 2. Next step card (one at a time: setup -> family-tree balance nudge -> prompt of the week) */}
      {nextStep && (
        <section
          aria-label={nextStep.eyebrow}
          className="flex flex-col gap-1.5 rounded-2xl bg-gs-green p-4 text-white"
        >
          <span className="text-[12px] font-bold uppercase tracking-[0.06em] text-gs-on-green-label">
            {nextStep.eyebrow}
          </span>
          <h2 className="text-[18px] font-bold leading-snug text-white">
            {nextStep.title}
          </h2>
          <p className="text-[14px] leading-[1.4] text-gs-on-green-body">
            {nextStep.body}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={nextStep.onAction}
              className="inline-flex min-h-11 items-center justify-center rounded-[22px] bg-gs-surface px-5 text-[15px] font-bold text-gs-green transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {nextStep.ctaLabel}
            </button>
            {nextStep.canCycle && (
              <button
                type="button"
                onClick={() => {
                  setNextStepError(null);
                  setEngagementIndex((i) => i + 1);
                }}
                className="inline-flex min-h-11 items-center justify-center rounded-[22px] px-3.5 text-[14px] font-semibold text-gs-on-green-body transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Another
              </button>
            )}
            {nextStep.onSkip && (
              <button
                type="button"
                disabled={skippingPrompt}
                onClick={nextStep.onSkip}
                className="inline-flex min-h-11 items-center justify-center rounded-[22px] px-3.5 text-[14px] font-semibold text-gs-on-green-body transition hover:bg-white/10 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                {skippingPrompt ? 'Skipping...' : 'Skip'}
              </button>
            )}
          </div>
          {nextStepError && (
            <p className="mt-1 text-[13px] font-medium text-gs-on-green-body" role="alert">
              {nextStepError}
            </p>
          )}
        </section>
      )}

      {/* 3. Your place card (hidden if no place of origin is set) */}
      {primaryPlace && (
        <button
          type="button"
          onClick={() => {
            if (onOpenPlace) {
              onOpenPlace({
                name: primaryPlace.villageLocality || primaryPlace.townCity || primaryPlace.name,
                district: primaryPlace.districtLga || undefined,
                region: primaryPlace.stateRegion || undefined,
                country: primaryPlace.country || undefined,
              });
            } else {
              onNavigate('place');
            }
          }}
          className="flex min-h-11 w-full items-center gap-3 rounded-2xl border border-gs-border bg-gs-surface p-3.5 text-left transition hover:bg-gs-field/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <MapPin className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] text-gs-muted">Your place</span>
            <span className="block truncate text-[16px] font-bold text-gs-text">
              {formatPlaceHeadline(primaryPlace)}
            </span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
        </button>
      )}

      {/* 4. Compose bar */}
      <button
        type="button"
        onClick={handleComposePress}
        className="flex min-h-[52px] w-full items-center gap-2.5 rounded-[26px] border border-gs-border bg-gs-surface px-2.5 py-1.5 text-left transition hover:bg-gs-field/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
      >
        <UserAvatar
          firstName={userOverview?.person?.firstName}
          lastName={userOverview?.person?.lastName}
          displayName={fullName}
          avatarUrl={userOverview?.profile?.avatarUrl}
          avatarStyle={userOverview?.profile?.avatarStyle}
          size="md"
          fallbackClassName="bg-gs-green text-white"
          className="!h-9 !w-9 text-[12px]"
          showFrame={false}
          showFlair={false}
        />
        <span className="min-w-0 flex-1 truncate text-[14px] text-gs-muted">
          Share an update with your family or community
        </span>
      </button>

      {/* 4b. Coming up (upcoming family events — hidden when there are none) */}
      {upcomingEvents.length > 0 && (
        <section
          aria-label="Coming up"
          className="rounded-2xl border border-gs-border bg-gs-surface p-3.5"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-2 min-w-0">
              <CalendarDays className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
              <h2 className="text-[14px] font-bold text-gs-text truncate">Coming up</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                if (onOpenFamilyEvents) {
                  onOpenFamilyEvents();
                } else {
                  onNavigate('family', 'wall');
                }
              }}
              className="inline-flex min-h-11 items-center rounded-full px-3 text-[13px] font-semibold text-gs-green hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green shrink-0"
            >
              All events
            </button>
          </div>
          <div className="flex flex-col gap-2">
            {upcomingEvents.map((ev) => {
              const badge = getEventBadgeParts(ev.date);
              const countdown = formatEventCountdown(ev.date);
              const metaParts = [
                countdown,
                ev.place?.trim() || '',
                ev.counts?.going > 0 ? `${ev.counts.going} going` : '',
                ev.myRsvp === 'going'
                  ? 'You’re going'
                  : ev.myRsvp === 'maybe'
                    ? 'You answered maybe'
                    : '',
              ].filter(Boolean);
              return (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => {
                    setEventRsvpError(null);
                    setSelectedEvent(ev);
                  }}
                  className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-gs-border bg-gs-bg p-2.5 text-left transition hover:bg-gs-field/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  {badge ? (
                    <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                      <span className="text-[10px] font-bold leading-none tracking-wide">
                        {badge.month}
                      </span>
                      <span className="mt-0.5 text-[15px] font-bold leading-none">
                        {badge.day}
                      </span>
                    </div>
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                      <CalendarDays className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-bold text-gs-text">
                      {ev.title}
                    </div>
                    <div className="truncate text-[12px] text-gs-muted">
                      {metaParts.length > 0 ? metaParts.join(' · ') : ev.branchLabel || 'Family event'}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-gs-muted" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Activity feed (family posts, stories, prompt answers, community updates/polls, and approved place highlights) */}
      {!feedLoaded ? (
        <div
          aria-label="Loading updates"
          className="flex flex-col gap-3 rounded-2xl border border-gs-border bg-gs-surface p-4"
        >
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-full bg-gs-field animate-pulse" />
            <div className="space-y-1.5 flex-1">
              <div className="h-3.5 w-32 rounded bg-gs-field animate-pulse" />
              <div className="h-3 w-24 rounded bg-gs-field animate-pulse" />
            </div>
          </div>
          <div className="h-3.5 w-full rounded bg-gs-field animate-pulse" />
          <div className="h-3.5 w-3/4 rounded bg-gs-field animate-pulse" />
        </div>
      ) : feedItems.length > 0 ? (
        <div className="flex flex-col gap-3">
          {feedItems.map((item) => {
            const openFeedItem = () => {
              setPhotoZoomed(false);
              setSelectedFeedItem(item);
              if (item.media?.storagePath && !feedMediaRef.current[item.id]) {
                void fetchFeedItemMedia(item, { forceRetry: true });
              }
            };
            const mediaUrl = item.media ? feedMediaMap[item.id] : undefined;
            const mediaLoading = Boolean(item.media && feedMediaLoading[item.id]);

            return (
              <article
                key={item.id}
                role="button"
                tabIndex={0}
                onClick={openFeedItem}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openFeedItem();
                  }
                }}
                className="w-full cursor-pointer rounded-2xl border border-gs-border bg-gs-surface p-3.5 text-left transition hover:bg-gs-field/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <div className="flex items-start gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[12px] font-bold text-gs-green">
                    {getInitials(item.authorName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="truncate text-[15px] font-bold text-gs-text">
                        {item.authorName}
                      </span>
                      <span className="inline-flex items-center rounded-full bg-gs-green-tint px-2 py-0.5 text-[11px] font-semibold text-gs-green">
                        {item.badgeLabel}
                      </span>
                      {item.trustLabel && (
                        <span className="inline-flex items-center rounded-full border border-gs-border bg-gs-bg px-2 py-0.5 text-[11px] font-medium text-gs-muted">
                          {item.trustLabel}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-gs-muted">
                      {item.sourceLabel} · {formatRelativeTime(item.createdAtIso)}
                    </div>
                  </div>
                </div>
                {item.title && item.title !== item.body && (
                  <div className="mt-2 text-[14px] font-bold text-gs-text break-words">
                    {item.title}
                  </div>
                )}
                <p className="mt-1.5 line-clamp-4 text-[14px] leading-[1.45] text-gs-text break-words">
                  {item.body}
                </p>

                {item.media && (
                  <div className="mt-2.5">
                    {item.media.mediaType === 'photo' && (
                      mediaUrl ? (
                        <div className="relative flex items-center justify-center overflow-hidden rounded-xl border border-gs-border bg-gs-bg">
                          <img
                            src={mediaUrl}
                            alt={item.title || `${item.authorName} shared a photo`}
                            loading="lazy"
                            className="block max-h-96 w-full h-auto object-contain"
                          />
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs"
                          >
                            <Maximize2 className="h-3 w-3" />
                            <span>View photo</span>
                          </span>
                        </div>
                      ) : mediaLoading ? (
                        <div className="flex h-44 w-full items-center justify-center rounded-xl border border-gs-border bg-gs-field/70 animate-pulse text-[12px] text-gs-muted">
                          <ImageIcon className="mr-1.5 h-4 w-4" aria-hidden="true" />
                          Loading photo preview…
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 rounded-xl border border-gs-border bg-gs-bg px-3 py-2.5 text-[12px] font-medium text-gs-muted">
                          <ImageIcon className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                          <span>Tap to open photo</span>
                        </div>
                      )
                    )}

                    {item.media.mediaType === 'audio' && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="rounded-xl border border-gs-border bg-gs-bg p-2.5"
                      >
                        <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-gs-muted">
                          <Mic className="h-3.5 w-3.5 text-gs-green" aria-hidden="true" />
                          <span>Voice note</span>
                        </div>
                        {mediaUrl ? (
                          <audio
                            controls
                            preload="metadata"
                            src={mediaUrl}
                            className="h-10 w-full"
                          />
                        ) : mediaLoading ? (
                          <div className="text-[12px] text-gs-muted">Loading voice note…</div>
                        ) : (
                          <div className="text-[12px] text-gs-muted">
                            Tap the card to open voice note
                          </div>
                        )}
                      </div>
                    )}

                    {item.media.mediaType === 'video' && (
                      <div className="space-y-1.5">
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          className="overflow-hidden rounded-xl border border-gs-border bg-gs-bg"
                        >
                          {mediaUrl ? (
                            <video
                              controls
                              playsInline
                              preload="metadata"
                              src={mediaUrl}
                              className="block max-h-96 w-full h-auto bg-black object-contain"
                            />
                          ) : mediaLoading ? (
                            <div className="flex h-40 w-full items-center justify-center gap-1.5 bg-gs-field/70 animate-pulse text-[12px] text-gs-muted">
                              <Video className="h-4 w-4" aria-hidden="true" />
                              <span>Loading video preview…</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={openFeedItem}
                              className="flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-[12px] font-medium text-gs-muted hover:bg-gs-field/60"
                            >
                              <Video className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                              <span>Tap to open video</span>
                            </button>
                          )}
                        </div>
                        {mediaUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openFeedItem();
                            }}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-bg px-3.5 text-[12px] font-semibold text-gs-green transition hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                          >
                            <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Expand video</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-2xl border border-gs-border bg-gs-surface p-4">
          <p className="text-[14px] leading-[1.45] text-gs-muted">
            Updates from your family and communities will appear here
          </p>
          <button
            type="button"
            onClick={() => onNavigate('discover')}
            className={`inline-flex min-h-11 items-center justify-center rounded-[22px] px-5 text-[15px] font-bold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
              nextStep
                ? 'border-[1.5px] border-gs-green bg-gs-surface text-gs-green hover:bg-gs-green-tint'
                : 'bg-gs-green text-white hover:opacity-95'
            }`}
          >
            Discover
          </button>
        </div>
      )}

      {/* 6. One row: "Communities to explore" with up to two real cards (hidden when empty) */}
      {exploreCommunities.length > 0 && (
        <section aria-label="Communities to explore" className="flex flex-col gap-2.5 pt-1">
          <h2 className="text-[15px] font-bold text-gs-text">Communities to explore</h2>
          <div className="gs-two-col-cards gap-2.5">
            {exploreCommunities.map((community) => {
              const location = formatDiscoveryLocation(community);
              return (
                <div
                  key={community.communityId}
                  className="flex min-w-0 flex-col justify-between rounded-2xl border border-gs-border bg-gs-surface p-3.5"
                >
                  <div className="min-w-0">
                    <div className="line-clamp-2 break-words text-[15px] font-bold leading-snug text-gs-text">
                      {community.name}
                    </div>
                    {location && (
                      <div className="mt-0.5 truncate text-[13px] text-gs-muted">
                        {location}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (onJoinCommunity) {
                        onJoinCommunity(community);
                      } else {
                        onNavigate('community');
                      }
                    }}
                    className="mt-2.5 inline-flex min-h-11 w-full items-center justify-center rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[15px] font-bold text-gs-green transition hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                  >
                    Join
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Compose destination chooser modal */}
      {composeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-compose-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setComposeModalOpen(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-gs-border bg-gs-surface p-5 shadow-lg">
            <div className="flex items-center justify-between gap-2">
              <h2 id="home-compose-modal-title" className="text-[18px] font-bold text-gs-text">
                Share an update
              </h2>
              <button
                type="button"
                onClick={() => setComposeModalOpen(false)}
                aria-label="Close"
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {accessibleBranches.length === 0 && activeConfirmedCommunities.length === 0 ? (
              <div className="mt-3 space-y-3">
                <p className="text-[14px] leading-relaxed text-gs-muted">
                  Updates can be shared once you have a family branch or belong to an active community.
                </p>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setComposeModalOpen(false);
                      onNavigate('family');
                    }}
                    className="min-h-11 w-full rounded-[22px] bg-gs-green px-4 text-[15px] font-bold text-white"
                  >
                    Go to Family
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setComposeModalOpen(false);
                      onNavigate('discover');
                    }}
                    className="min-h-11 w-full rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-4 text-[15px] font-bold text-gs-green"
                  >
                    Explore Discover
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-col gap-2">
                <p className="text-[14px] text-gs-muted">Choose where to post your update:</p>
                {accessibleBranches.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setComposeModalOpen(false);
                      onNavigate('family', 'wall');
                    }}
                    className="flex min-h-11 w-full items-center justify-between rounded-2xl border border-gs-border bg-gs-bg px-4 py-2.5 text-left hover:bg-gs-field"
                  >
                    <span>
                      <span className="block text-[15px] font-bold text-gs-text">Family updates</span>
                      <span className="block text-[12px] text-gs-muted">Share with a family branch</span>
                    </span>
                    <ChevronRight className="h-5 w-5 text-gs-muted" aria-hidden="true" />
                  </button>
                )}
                {activeConfirmedCommunities.map((m) => (
                  <button
                    key={m.communityId}
                    type="button"
                    onClick={() => {
                      setComposeModalOpen(false);
                      if (onOpenCommunityWorkspace) {
                        onOpenCommunityWorkspace(m.communityId, 'notices');
                      } else {
                        onNavigate('community');
                      }
                    }}
                    className="flex min-h-11 w-full items-center justify-between rounded-2xl border border-gs-border bg-gs-bg px-4 py-2.5 text-left hover:bg-gs-field"
                  >
                    <span className="min-w-0 pr-2">
                      <span className="block truncate text-[15px] font-bold text-gs-text">
                        {m.community?.name || m.discovery.name}
                      </span>
                      <span className="block text-[12px] text-gs-muted">Post a community notice</span>
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Event Details Sheet (direct RSVP + attendees right on Home) */}
      {selectedEvent && (() => {
        const badge = getEventBadgeParts(selectedEvent.date);
        const isMemorial = selectedEvent.eventType === 'memorial';
        const rsvpOptions = isMemorial ? HOME_RSVP_MEMORIAL_OPTIONS : HOME_RSVP_STANDARD_OPTIONS;
        const typeLabel = formatFamilyEventTypeLabel(selectedEvent.eventType);
        const formattedDate = formatFriendlyDateYmd(selectedEvent.date) || selectedEvent.date;
        const totalResponses = selectedEvent.rsvps?.length || 0;

        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="home-event-detail-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedEvent(null);
                setEventRsvpError(null);
              }
            }}
          >
            <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-gs-border bg-gs-surface shadow-2xl sm:rounded-2xl">
              {/* Header */}
              <div className="flex items-start justify-between gap-3 border-b border-gs-border p-4 sm:p-5">
                <div className="flex min-w-0 items-start gap-3">
                  {badge ? (
                    <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                      <span className="text-[10px] font-bold leading-none tracking-wide">
                        {badge.month}
                      </span>
                      <span className="mt-0.5 text-[16px] font-bold leading-none">
                        {badge.day}
                      </span>
                    </div>
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                      <CalendarDays className="h-5 w-5" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center rounded-full bg-gs-green-tint px-2.5 py-0.5 text-[11px] font-semibold text-gs-green">
                        {typeLabel}
                      </span>
                      {selectedEvent.recurrence === 'yearly' && (
                        <span className="inline-flex items-center rounded-full border border-gs-border bg-gs-bg px-2 py-0.5 text-[11px] font-medium text-gs-muted">
                          Every year
                        </span>
                      )}
                    </div>
                    <h2
                      id="home-event-detail-title"
                      className="mt-1 break-words text-[18px] font-bold leading-snug text-gs-text"
                    >
                      {selectedEvent.title}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEvent(null);
                    setEventRsvpError(null);
                  }}
                  aria-label="Close event details"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-field hover:text-gs-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {/* Scrollable content */}
              <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
                {/* Key metadata */}
                <div className="space-y-2 rounded-2xl border border-gs-border bg-gs-bg p-3.5 text-[14px]">
                  <div className="flex items-start gap-2.5">
                    <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                    <span className="font-semibold text-gs-text">{formattedDate}</span>
                  </div>
                  {selectedEvent.place?.trim() && (
                    <div className="flex items-start gap-2.5">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                      <span className="break-words text-gs-text">{selectedEvent.place.trim()}</span>
                    </div>
                  )}
                  <div className="flex items-start gap-2.5">
                    <Users className="mt-0.5 h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
                    <div className="min-w-0 text-[13px] text-gs-muted">
                      <span className="font-semibold text-gs-text">
                        {selectedEvent.branchLabel || 'Family branch'}
                      </span>
                      {selectedEvent.creatorName && (
                        <span> · Shared by {selectedEvent.creatorName}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Description */}
                {selectedEvent.description?.trim() && (
                  <div className="space-y-1">
                    <h3 className="text-[12px] font-bold uppercase tracking-wide text-gs-muted">
                      Details
                    </h3>
                    <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-gs-text">
                      {selectedEvent.description.trim()}
                    </p>
                  </div>
                )}

                {/* Direct RSVP */}
                {selectedEvent.canRsvp && !selectedEvent.isDerivedKinDate ? (
                  <div className="space-y-2.5 border-t border-gs-border pt-4">
                    <div className="text-[13px] font-bold text-gs-text">
                      {isMemorial ? 'Attendance response' : 'Your RSVP'}
                    </div>
                    <div
                      role="group"
                      aria-label={isMemorial ? 'Memorial attendance response' : 'Event RSVP'}
                      className="flex flex-wrap items-stretch gap-2"
                    >
                      {rsvpOptions.map((opt) => {
                        const isSelected = selectedEvent.myRsvp === opt.status;
                        const isBusy = busyEventRsvpStatus === opt.status;
                        const count = selectedEvent.counts?.[opt.status] ?? 0;
                        return (
                          <button
                            key={opt.status}
                            type="button"
                            aria-pressed={isSelected}
                            disabled={busyEventRsvpStatus !== null}
                            onClick={() => void handleHomeEventRsvp(selectedEvent, opt.status)}
                            className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-full border px-3.5 py-2 text-center text-[13px] font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60 ${
                              isSelected
                                ? 'border-gs-green bg-gs-green text-white'
                                : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                            }`}
                          >
                            <span>{isBusy ? 'Saving…' : opt.label}</span>
                            <span
                              className={`tabular-nums text-[12px] ${
                                isSelected ? 'text-gs-on-green-body' : 'text-gs-muted'
                              }`}
                            >
                              ({count})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {eventRsvpError && (
                      <p role="alert" className="text-[13px] font-medium text-gs-error-fg">
                        {eventRsvpError}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="border-t border-gs-border pt-3 text-[13px] text-gs-muted">
                    Automatic reminder from {selectedEvent.creatorName}&apos;s visible profile date.
                  </p>
                )}

                {/* Who's going / responses */}
                {!selectedEvent.isDerivedKinDate && (
                  <div className="space-y-2 border-t border-gs-border pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-[13px] font-bold text-gs-text">
                        Who&apos;s responding
                      </h3>
                      <span className="text-[12px] text-gs-muted tabular-nums">
                        {totalResponses} {totalResponses === 1 ? 'response' : 'responses'}
                      </span>
                    </div>
                    {totalResponses > 0 ? (
                      <ul className="divide-y divide-gs-border rounded-xl border border-gs-border bg-gs-bg">
                        {selectedEvent.rsvps.map((rsvp) => (
                          <li
                            key={rsvp.uid}
                            className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-[13px]"
                          >
                            <span className="min-w-0 truncate font-medium text-gs-text">
                              {rsvp.uid === uid ? `${rsvp.responderName} (You)` : rsvp.responderName}
                            </span>
                            <span className="shrink-0 rounded-full bg-gs-surface px-2.5 py-0.5 text-[12px] font-semibold text-gs-muted border border-gs-border">
                              {getHomeRsvpStatusLabel(rsvp.status, selectedEvent.eventType)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[13px] text-gs-muted">
                        No responses yet. Choose an option above to let your family know.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gs-border bg-gs-bg px-4 py-3 sm:px-5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEvent(null);
                    setEventRsvpError(null);
                    if (onOpenFamilyEvents) {
                      onOpenFamilyEvents();
                    } else {
                      onNavigate('family', 'wall');
                    }
                  }}
                  className="inline-flex min-h-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-green transition hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  All events
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEvent(null);
                    setEventRsvpError(null);
                  }}
                  className="inline-flex min-h-11 items-center justify-center rounded-full bg-gs-green px-5 text-[14px] font-bold text-white transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Full-size Media Viewer (Photos & Videos) OR Full Update/Story Detail Sheet */}
      {selectedFeedItem && (() => {
        const isPhotoOrVideo =
          selectedFeedItem.media?.mediaType === 'photo' ||
          selectedFeedItem.media?.mediaType === 'video';
        const activeMediaUrl = selectedFeedItem.media
          ? feedMediaMap[selectedFeedItem.id]
          : undefined;
        const activeMediaLoading = Boolean(
          selectedFeedItem.media && feedMediaLoading[selectedFeedItem.id],
        );
        const closeViewer = () => {
          setSelectedFeedItem(null);
          setPhotoZoomed(false);
        };

        if (isPhotoOrVideo && selectedFeedItem.media) {
          return (
            <div
              className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-xs"
              role="dialog"
              aria-modal="true"
              aria-labelledby="home-media-viewer-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) closeViewer();
              }}
            >
              {/* Top bar */}
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 text-white sm:px-6">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green text-[12px] font-bold text-white">
                    {getInitials(selectedFeedItem.authorName)}
                  </div>
                  <div className="min-w-0">
                    <div
                      id="home-media-viewer-title"
                      className="truncate text-[15px] font-bold text-white"
                    >
                      {selectedFeedItem.authorName}
                    </div>
                    <div className="truncate text-[12px] text-white/75">
                      {selectedFeedItem.badgeLabel} · {selectedFeedItem.sourceLabel} ·{' '}
                      {formatRelativeTime(selectedFeedItem.createdAtIso)}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {selectedFeedItem.media.mediaType === 'photo' && activeMediaUrl && (
                    <button
                      type="button"
                      onClick={() => setPhotoZoomed((z) => !z)}
                      className="inline-flex min-h-11 items-center rounded-full border border-white/25 bg-white/10 px-3.5 text-[13px] font-semibold text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      {photoZoomed ? 'Fit' : 'Zoom'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={closeViewer}
                    aria-label="Close media viewer"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Main media stage */}
              {selectedFeedItem.media.mediaType === 'photo' && activeMediaUrl ? (
                <ZoomablePhotoStage
                  src={activeMediaUrl}
                  alt={selectedFeedItem.title || `${selectedFeedItem.authorName} shared a photo`}
                  zoomed={photoZoomed}
                  onZoomChange={setPhotoZoomed}
                  onBackdropClick={closeViewer}
                  className="p-3 sm:p-6"
                />
              ) : (
                <div
                  className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-6"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) closeViewer();
                  }}
                >
                  {selectedFeedItem.media.mediaType === 'photo' ? (
                    activeMediaLoading ? (
                    <div className="flex flex-col items-center gap-2 text-white/80">
                      <ImageIcon className="h-8 w-8 animate-pulse" aria-hidden="true" />
                      <span className="text-[14px]">Loading photo…</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/15 bg-white/10 p-6 text-center text-white">
                      <ImageIcon className="h-8 w-8 text-white/80" aria-hidden="true" />
                      <p className="text-[14px] text-white/90">
                        We couldn&apos;t load this photo right now.
                      </p>
                      <button
                        type="button"
                        onClick={() => void fetchFeedItemMedia(selectedFeedItem, { forceRetry: true })}
                        className="inline-flex min-h-11 items-center gap-2 rounded-full bg-gs-green px-4 text-[14px] font-bold text-white transition hover:opacity-95"
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        <span>Try again</span>
                      </button>
                    </div>
                  )
                ) : activeMediaUrl ? (
                  <video
                    controls
                    autoPlay
                    playsInline
                    src={activeMediaUrl}
                    className="max-h-full max-w-full h-auto w-auto rounded-xl bg-black object-contain shadow-2xl"
                  />
                ) : activeMediaLoading ? (
                  <div className="flex flex-col items-center gap-2 text-white/80">
                    <Video className="h-8 w-8 animate-pulse" aria-hidden="true" />
                    <span className="text-[14px]">Loading video…</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/15 bg-white/10 p-6 text-center text-white">
                    <Video className="h-8 w-8 text-white/80" aria-hidden="true" />
                    <p className="text-[14px] text-white/90">
                      We couldn&apos;t load this video right now.
                    </p>
                    <button
                      type="button"
                      onClick={() => void fetchFeedItemMedia(selectedFeedItem, { forceRetry: true })}
                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-gs-green px-4 text-[14px] font-bold text-white transition hover:opacity-95"
                    >
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      <span>Try again</span>
                    </button>
                  </div>
                )}
                </div>
              )}

              {/* Caption & full details panel */}
              <div className="max-h-[30vh] overflow-y-auto border-t border-white/10 bg-gs-surface px-4 py-3.5 text-gs-text sm:px-6">
                <div className="mx-auto max-w-3xl space-y-1.5">
                  {selectedFeedItem.title && selectedFeedItem.title !== selectedFeedItem.body && (
                    <h3 className="break-words text-[16px] font-bold text-gs-text">
                      {selectedFeedItem.title}
                    </h3>
                  )}
                  <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-gs-text">
                    {selectedFeedItem.body}
                  </p>
                </div>
              </div>
            </div>
          );
        }

        // Full Update / Story / Voice Note Detail Sheet (right over Home)
        return (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="home-update-detail-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeViewer();
            }}
          >
            <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-gs-border bg-gs-surface shadow-2xl sm:rounded-2xl">
              {/* Header */}
              <div className="flex items-start justify-between gap-3 border-b border-gs-border p-4 sm:p-5">
                <div className="flex min-w-0 items-start gap-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[13px] font-bold text-gs-green">
                    {getInitials(selectedFeedItem.authorName)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2
                        id="home-update-detail-title"
                        className="truncate text-[16px] font-bold text-gs-text"
                      >
                        {selectedFeedItem.authorName}
                      </h2>
                      <span className="inline-flex items-center rounded-full bg-gs-green-tint px-2 py-0.5 text-[11px] font-semibold text-gs-green">
                        {selectedFeedItem.badgeLabel}
                      </span>
                      {selectedFeedItem.trustLabel && (
                        <span className="inline-flex items-center rounded-full border border-gs-border bg-gs-bg px-2 py-0.5 text-[11px] font-medium text-gs-muted">
                          {selectedFeedItem.trustLabel}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[12px] text-gs-muted">
                      {selectedFeedItem.sourceLabel} ·{' '}
                      {formatRelativeTime(selectedFeedItem.createdAtIso)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeViewer}
                  aria-label="Close update"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-field hover:text-gs-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
                {selectedFeedItem.title && selectedFeedItem.title !== selectedFeedItem.body && (
                  <h3 className="break-words text-[18px] font-bold leading-snug text-gs-text">
                    {selectedFeedItem.title}
                  </h3>
                )}
                <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-gs-text">
                  {selectedFeedItem.body}
                </p>

                {selectedFeedItem.media?.mediaType === 'audio' && (
                  <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
                    <div className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-gs-muted">
                      <Mic className="h-4 w-4 text-gs-green" aria-hidden="true" />
                      <span>Voice note</span>
                    </div>
                    {activeMediaUrl ? (
                      <audio controls preload="metadata" src={activeMediaUrl} className="h-10 w-full" />
                    ) : activeMediaLoading ? (
                      <div className="text-[13px] text-gs-muted">Loading voice note…</div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void fetchFeedItemMedia(selectedFeedItem, { forceRetry: true })}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface px-4 text-[13px] font-semibold text-gs-green hover:bg-gs-green-tint"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Load voice note</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gs-border bg-gs-bg px-4 py-3 sm:px-5">
                <div>
                  {selectedFeedItem.sourceKind === 'community' &&
                    selectedFeedItem.communityId &&
                    onOpenCommunityWorkspace && (
                      <button
                        type="button"
                        onClick={() => {
                          const cid = selectedFeedItem.communityId!;
                          const tab = selectedFeedItem.communityTab || 'updates';
                          closeViewer();
                          onOpenCommunityWorkspace(cid, tab);
                        }}
                        className="inline-flex min-h-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-green transition hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                      >
                        Open {selectedFeedItem.sourceLabel}
                      </button>
                    )}
                  {selectedFeedItem.sourceKind === 'place' &&
                    selectedFeedItem.placeTarget &&
                    onOpenPlace && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = selectedFeedItem.placeTarget!;
                          closeViewer();
                          onOpenPlace(target);
                        }}
                        className="inline-flex min-h-11 items-center justify-center rounded-full border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-green transition hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                      >
                        View {selectedFeedItem.sourceLabel}
                      </button>
                    )}
                </div>

                <button
                  type="button"
                  onClick={closeViewer}
                  className="ml-auto inline-flex min-h-11 items-center justify-center rounded-full bg-gs-green px-5 text-[14px] font-bold text-white transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
