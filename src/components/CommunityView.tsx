import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Compass,
  Plus,
  Search,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import type {
  CommunityDiscovery,
  CommunityMemberType,
  CommunityMembershipSummary,
  CommunityNotice,
  CommunityNoticeCategory,
  CommunityStewardGroup,
  PlaceTarget,
  PlaceWithConnection,
  Release2CommunityKind,
} from '../types.ts';
import {
  CommunityPage,
  type CommunityPageSubscreen,
  type CommunityPageTab,
} from './CommunityPage.tsx';
import {
  CommunityManagement,
  type CommunityManagementSection,
} from './CommunityManagement.tsx';
import type { WorkspaceTab } from './CommunityWorkspace.tsx';
import {
  createCommunityNoticeFs,
  getCommunityWorkspaceFs,
  getUserPlacesFs,
  listMyCommunityMembershipsFs,
  proposeCommunityFs,
  resolvePrimaryHomePlace,
  withdrawOrLeaveCommunityFs,
} from '../lib/firestore-repo.ts';
import { OFFLINE_SYNC_COMPLETE_EVENT } from '../lib/offline-sync.ts';

export interface RequestedOpenCommunity {
  communityId: string;
  tab?: WorkspaceTab | CommunityPageTab;
  managementSection?: CommunityManagementSection;
  inviteId?: string;
  openJoin?: boolean;
  nonce: number;
}

interface CommunityViewProps {
  onNavigateToPlaces?: () => void;
  onOpenPlace?: (target: PlaceTarget) => void;
  onOpenMessages?: (target?: import('../types.ts').OpenChatTarget) => void;
  externalSearchQuery?: string;
  onExternalSearchChange?: (q: string) => void;
  onSearchEverywhere?: (q: string) => void;
  requestedOpenCommunity?: RequestedOpenCommunity | null;
  requestedJoinCommunity?: { community: CommunityDiscovery; nonce: number } | null;
  closeWorkspaceSignal?: number;
  onWorkspaceOpenChange?: (isOpen: boolean, communityName?: string, subtitle?: string) => void;
}

interface CombinedNoticeItem {
  communityId: string;
  communityName: string;
  notice: CommunityNotice;
  createdAtMs: number;
}

type OpenCommunityState = {
  communityId: string;
  initialTab?: CommunityPageTab;
  initialSubscreen?: CommunityPageSubscreen;
  managementSection?: CommunityManagementSection;
  openJoin?: boolean;
  inviteId?: string;
  manage: boolean;
  openedManageDirectly?: boolean;
  title?: string;
  nonce: number;
};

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

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const diffDays = Math.floor(diffSec / 86400);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function mapRequestedTab(tab?: WorkspaceTab | CommunityPageTab): {
  manage: boolean;
  pageTab?: CommunityPageTab;
  subscreen?: CommunityPageSubscreen;
} {
  if (tab === 'steward_tools') {
    return { manage: true };
  }
  if (tab === 'heritage_map') {
    return { manage: false, pageTab: 'about', subscreen: 'heritage_map' };
  }
  if (tab === 'disputes') {
    return { manage: false, pageTab: 'about', subscreen: 'disputes' };
  }
  if (tab === 'updates' || tab === 'notices') {
    return { manage: false, pageTab: 'updates' };
  }
  if (tab === 'people' || tab === 'directory') {
    return { manage: false, pageTab: 'people' };
  }
  if (tab === 'resources') {
    return { manage: false, pageTab: 'resources' };
  }
  if (tab === 'about' || tab === 'profile' || tab === 'rules' || tab === 'overview') {
    return { manage: false, pageTab: 'about' };
  }
  return { manage: false };
}

export const CommunityView: React.FC<CommunityViewProps> = ({
  onNavigateToPlaces,
  onOpenPlace,
  onOpenMessages,
  externalSearchQuery,
  onExternalSearchChange,
  onSearchEverywhere,
  requestedOpenCommunity,
  requestedJoinCommunity,
  closeWorkspaceSignal = 0,
  onWorkspaceOpenChange,
}) => {
  const { currentUser, userOverview, refreshOverview } = useAuth();

  const [myMemberships, setMyMemberships] = useState<CommunityMembershipSummary[]>([]);
  const [places, setPlaces] = useState<PlaceWithConnection[]>([]);
  const [noticesByCommunity, setNoticesByCommunity] = useState<Record<string, CommunityNotice[]>>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [actionErrorMsg, setActionErrorMsg] = useState<string | null>(null);
  const [busyWithdrawCid, setBusyWithdrawCid] = useState<string | null>(null);

  // Search state (falls back to internal state if header search isn't wired)
  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery;
  const setSearchQuery = (q: string) => {
    if (onExternalSearchChange) {
      onExternalSearchChange(q);
    } else {
      setInternalSearchQuery(q);
    }
  };

  // Deeper Community Page / Manage Tools state
  const [openCommunity, setOpenCommunity] = useState<OpenCommunityState | null>(null);
  const [mgmtHeader, setMgmtHeader] = useState<{ title: string; subtitle?: string } | null>(null);
  const [mgmtBackSignal, setMgmtBackSignal] = useState(0);
  const [pageSubHeader, setPageSubHeader] = useState<{ title: string; subtitle?: string } | null>(
    null,
  );
  const [pageBackSignal, setPageBackSignal] = useState(0);

  // Floating "+ Share an update" compose modal
  const [showComposeModal, setShowComposeModal] = useState(false);
  const [composeCommunityId, setComposeCommunityId] = useState('');
  const [composeCategory, setComposeCategory] = useState<CommunityNoticeCategory>('announcement');
  const [composeTitle, setComposeTitle] = useState('');
  const [composeText, setComposeText] = useState('');
  const [composeEventDate, setComposeEventDate] = useState('');
  const [composeEventLocation, setComposeEventLocation] = useState('');
  const [composeBusy, setComposeBusy] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);

  // Start a new community modal
  const [showStartModal, setShowStartModal] = useState(false);
  const [startName, setStartName] = useState('');
  const [startKind, setStartKind] = useState<Release2CommunityKind>('village');
  const [startCountry, setStartCountry] = useState('');
  const [startRegion, setStartRegion] = useState('');
  const [startDistrict, setStartDistrict] = useState('');
  const [startVillage, setStartVillage] = useState('');
  const [startMemberType, setStartMemberType] = useState<CommunityMemberType>('resident');
  const [startStewardGroup, setStartStewardGroup] = useState<CommunityStewardGroup>('general');
  const [startDescription, setStartDescription] = useState('');
  const [startRulesText, setStartRulesText] = useState('');
  const [startBusy, setStartBusy] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const primaryHomePlace = useMemo(
    () => resolvePrimaryHomePlace(places, userOverview?.user?.primaryHomePlaceId || null),
    [places, userOverview?.user?.primaryHomePlaceId],
  );

  const confirmedMemberships = useMemo(
    () => myMemberships.filter((m) => m.membership.status === 'confirmed'),
    [myMemberships],
  );

  const pendingMemberships = useMemo(
    () => myMemberships.filter((m) => m.membership.status === 'pending'),
    [myMemberships],
  );

  const activeConfirmedMemberships = useMemo(
    () =>
      confirmedMemberships.filter(
        (m) => (m.community?.status || m.discovery.status) === 'active',
      ),
    [confirmedMemberships],
  );

  const fetchCommunityTabData = async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [memList, placeList] = await Promise.all([
        listMyCommunityMembershipsFs(currentUser.uid),
        getUserPlacesFs(currentUser.uid).catch(() => [] as PlaceWithConnection[]),
      ]);
      setMyMemberships(memList);
      setPlaces(placeList);

      const confirmedActive = memList.filter(
        (m) =>
          m.membership.status === 'confirmed' &&
          (m.community?.status || m.discovery.status) === 'active',
      );

      if (confirmedActive.length > 0) {
        const noticeEntries = await Promise.all(
          confirmedActive.slice(0, 10).map(async (m) => {
            try {
              const ws = await getCommunityWorkspaceFs(currentUser.uid, m.communityId);
              const published = ws.notices.filter(
                (n) => n.status === 'published' && n.moderationState === 'approved',
              );
              return [m.communityId, published] as const;
            } catch {
              return [m.communityId, [] as CommunityNotice[]] as const;
            }
          }),
        );
        const map: Record<string, CommunityNotice[]> = {};
        for (const [cid, list] of noticeEntries) {
          map[cid] = list;
        }
        setNoticesByCommunity(map);
      } else {
        setNoticesByCommunity({});
      }
    } catch (err) {
      setLoadError(formatFirestoreUiError(err, 'Could not load your communities right now.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchCommunityTabData();
  }, [currentUser?.uid]);

  useEffect(() => {
    const onSync = () => {
      void fetchCommunityTabData();
      void refreshOverview();
    };
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSync);
    window.addEventListener('geosmart:community-privacy-changed', onSync);
    return () => {
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSync);
      window.removeEventListener('geosmart:community-privacy-changed', onSync);
    };
  }, [currentUser?.uid]);

  // Handle requestedOpenCommunity (Home, Discover, ShellSearchPanel, Profile Menu, Invite links)
  useEffect(() => {
    if (!requestedOpenCommunity?.communityId) return;
    const mapped = mapRequestedTab(requestedOpenCommunity.tab);
    setMgmtHeader(null);
    setPageSubHeader(null);
    setOpenCommunity({
      communityId: requestedOpenCommunity.communityId,
      initialTab: mapped.pageTab,
      initialSubscreen: mapped.subscreen,
      managementSection: requestedOpenCommunity.managementSection,
      openJoin: requestedOpenCommunity.openJoin,
      inviteId: requestedOpenCommunity.inviteId,
      manage: mapped.manage || Boolean(requestedOpenCommunity.managementSection),
      openedManageDirectly: mapped.manage || Boolean(requestedOpenCommunity.managementSection),
      nonce: requestedOpenCommunity.nonce,
    });
  }, [
    requestedOpenCommunity?.nonce,
    requestedOpenCommunity?.communityId,
    requestedOpenCommunity?.tab,
    requestedOpenCommunity?.managementSection,
    requestedOpenCommunity?.inviteId,
    requestedOpenCommunity?.openJoin,
  ]);

  // Handle requestedJoinCommunity (Home "Join" prompt) -> opens CommunityPage with join sheet
  useEffect(() => {
    if (!requestedJoinCommunity?.community?.communityId) return;
    setMgmtHeader(null);
    setPageSubHeader(null);
    setOpenCommunity({
      communityId: requestedJoinCommunity.community.communityId,
      initialTab: 'about',
      openJoin: true,
      manage: false,
      title: requestedJoinCommunity.community.name,
      nonce: requestedJoinCommunity.nonce,
    });
  }, [requestedJoinCommunity?.nonce, requestedJoinCommunity?.community]);

  // Handle Back button in shell header
  useEffect(() => {
    if (closeWorkspaceSignal <= 0) return;
    if (openCommunity?.manage) {
      setMgmtBackSignal((n) => n + 1);
      return;
    }
    if (pageSubHeader) {
      setPageBackSignal((n) => n + 1);
      return;
    }
    setOpenCommunity(null);
  }, [closeWorkspaceSignal]);

  // Keep shell header title, subtitle, and bottom bar visibility synchronized
  useEffect(() => {
    if (!onWorkspaceOpenChange) return;
    if (!openCommunity) {
      onWorkspaceOpenChange(false, undefined, undefined);
      return;
    }
    const matched = myMemberships.find((m) => m.communityId === openCommunity.communityId);
    const resolvedName =
      openCommunity.title ||
      matched?.community?.name ||
      matched?.discovery?.name ||
      'Community';
    if (openCommunity.manage) {
      onWorkspaceOpenChange(
        true,
        mgmtHeader?.title || 'Manage community',
        mgmtHeader?.subtitle || resolvedName,
      );
      return;
    }
    if (pageSubHeader) {
      onWorkspaceOpenChange(
        true,
        pageSubHeader.title,
        pageSubHeader.subtitle || resolvedName,
      );
      return;
    }
    onWorkspaceOpenChange(true, resolvedName, undefined);
  }, [openCommunity, mgmtHeader, pageSubHeader, myMemberships, onWorkspaceOpenChange]);

  const showTempSuccess = (msg: string) => {
    setActionErrorMsg(null);
    setFeedbackMsg(msg);
    window.setTimeout(() => setFeedbackMsg(null), 5000);
  };

  const handleWithdrawPending = async (summary: CommunityMembershipSummary) => {
    if (!currentUser?.uid) return;
    setBusyWithdrawCid(summary.communityId);
    setActionErrorMsg(null);
    try {
      await withdrawOrLeaveCommunityFs(currentUser.uid, summary.communityId);
      await fetchCommunityTabData();
      await refreshOverview();
      showTempSuccess(`Withdrew your request to join ${summary.discovery.name}.`);
    } catch (err) {
      setActionErrorMsg(formatFirestoreUiError(err, 'Could not withdraw your request.'));
    } finally {
      setBusyWithdrawCid(null);
    }
  };

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const filteredJoinedCommunities = useMemo(() => {
    if (!trimmedQuery) return confirmedMemberships;
    return confirmedMemberships.filter((item) => {
      const source = item.community || item.discovery;
      const notices = noticesByCommunity[item.communityId] || [];
      const textParts = [
        source.name,
        source.village,
        source.district,
        source.region,
        source.country,
        ...notices.slice(0, 5).map((n) => `${n.title} ${n.text}`),
      ];
      return textParts.join(' ').toLowerCase().includes(trimmedQuery);
    });
  }, [confirmedMemberships, noticesByCommunity, trimmedQuery]);

  const combinedActivity = useMemo<CombinedNoticeItem[]>(() => {
    const items: CombinedNoticeItem[] = [];
    for (const item of confirmedMemberships) {
      const commName = item.community?.name || item.discovery.name;
      const notices = noticesByCommunity[item.communityId] || [];
      for (const notice of notices) {
        const ms = Date.parse(notice.createdAt || notice.updatedAt) || 0;
        items.push({
          communityId: item.communityId,
          communityName: commName,
          notice,
          createdAtMs: ms,
        });
      }
    }
    items.sort((a, b) => b.createdAtMs - a.createdAtMs);
    const filtered = !trimmedQuery
      ? items
      : items.filter((entry) =>
          `${entry.communityName} ${entry.notice.title} ${entry.notice.text} ${entry.notice.authorName}`
            .toLowerCase()
            .includes(trimmedQuery),
        );
    return filtered.slice(0, 15);
  }, [confirmedMemberships, noticesByCommunity, trimmedQuery]);

  const openCommunityPage = (
    communityId: string,
    initialTab?: CommunityPageTab,
    title?: string,
  ) => {
    setOpenCommunity({
      communityId,
      initialTab,
      manage: false,
      title,
      nonce: Date.now(),
    });
  };

  const openComposeModal = () => {
    const firstActive = activeConfirmedMemberships[0]?.communityId || '';
    setComposeCommunityId(firstActive);
    setComposeCategory('announcement');
    setComposeTitle('');
    setComposeText('');
    setComposeEventDate('');
    setComposeEventLocation('');
    setComposeError(null);
    setShowComposeModal(true);
  };

  const openStartModal = () => {
    const place = primaryHomePlace?.place;
    setStartName(
      place?.villageOrTown?.trim()
        ? `${place.villageOrTown.trim()} Community`
        : '',
    );
    setStartKind('village');
    setStartCountry(place?.country?.trim() || '');
    setStartRegion(place?.region?.trim() || '');
    setStartDistrict(place?.district?.trim() || '');
    setStartVillage(place?.villageOrTown?.trim() || '');
    setStartMemberType('resident');
    setStartStewardGroup('general');
    setStartDescription('');
    setStartRulesText(
      'All members keep ownership of their own family and personal records. Residents and extended members are counted separately. Leaders act fairly under published community rules.',
    );
    setStartError(null);
    setShowStartModal(true);
  };

  const handleSubmitStartCommunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    setStartBusy(true);
    setStartError(null);
    try {
      const created = await proposeCommunityFs(currentUser.uid, {
        name: startName.trim(),
        communityKind: startKind,
        country: startCountry.trim(),
        region: startRegion.trim(),
        district: startDistrict.trim(),
        village: startVillage.trim(),
        memberType: startMemberType,
        stewardGroup: startStewardGroup,
        description: startDescription.trim(),
        rulesText: startRulesText.trim(),
      });
      setShowStartModal(false);
      await fetchCommunityTabData();
      await refreshOverview();
      setPageSubHeader(null);
      setOpenCommunity({
        communityId: created.communityId,
        initialTab: 'about',
        manage: false,
        title: startName.trim(),
        nonce: Date.now(),
      });
    } catch (err) {
      setStartError(formatFirestoreUiError(err, 'Could not start this community right now.'));
    } finally {
      setStartBusy(false);
    }
  };

  const handleSubmitCompose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid || !composeCommunityId) return;
    setComposeBusy(true);
    setComposeError(null);
    try {
      const cleanText = composeText.trim();
      const derivedTitle = composeTitle.trim() || cleanText.slice(0, 80);
      await createCommunityNoticeFs(currentUser.uid, composeCommunityId, {
        category: composeCategory,
        title: derivedTitle,
        text: cleanText,
        eventDate: composeCategory === 'event' ? composeEventDate.trim() : '',
        eventLocation: composeCategory === 'event' ? composeEventLocation.trim() : '',
        status: 'published',
      });
      setShowComposeModal(false);
      await fetchCommunityTabData();
      showTempSuccess('Update shared with your community.');
    } catch (err) {
      setComposeError(formatFirestoreUiError(err, 'Could not share your update.'));
    } finally {
      setComposeBusy(false);
    }
  };

  // Deeper screens: Community Management tools OR the Community Page
  if (openCommunity && currentUser?.uid) {
    if (openCommunity.manage) {
      return (
        <CommunityManagement
          key={`mgmt:${openCommunity.communityId}:${openCommunity.nonce}`}
          communityId={openCommunity.communityId}
          initialSection={openCommunity.managementSection}
          backSignal={mgmtBackSignal}
          onHeaderChange={(title, subtitle) =>
            setMgmtHeader((prev) =>
              prev && prev.title === title && prev.subtitle === subtitle
                ? prev
                : { title, subtitle },
            )
          }
          onBack={() => {
            setMgmtHeader(null);
            if (openCommunity.openedManageDirectly) {
              setOpenCommunity(null);
            } else {
              setOpenCommunity((prev) => (prev ? { ...prev, manage: false } : null));
            }
          }}
          onChanged={async () => {
            await fetchCommunityTabData();
            await refreshOverview();
          }}
        />
      );
    }

    return (
      <CommunityPage
        key={`${openCommunity.communityId}:${openCommunity.nonce}`}
        uid={currentUser.uid}
        communityId={openCommunity.communityId}
        initialTab={openCommunity.initialTab}
        initialSubscreen={openCommunity.initialSubscreen}
        initialOpenJoin={openCommunity.openJoin}
        initialInviteId={openCommunity.inviteId}
        backSignal={pageBackSignal}
        onSubHeaderChange={(header) =>
          setPageSubHeader((prev) =>
            prev?.title === header?.title && prev?.subtitle === header?.subtitle ? prev : header,
          )
        }
        onBack={() => {
          setPageSubHeader(null);
          setOpenCommunity(null);
        }}
        onNavigateToPlaces={onNavigateToPlaces}
        onOpenPlace={onOpenPlace}
        onOpenMessages={onOpenMessages}
        onOpenManageCommunity={(cid) => {
          setMgmtHeader(null);
          setPageSubHeader(null);
          setOpenCommunity((prev) =>
            prev
              ? { ...prev, communityId: cid, manage: true }
              : { communityId: cid, manage: true, nonce: Date.now() },
          );
        }}
        onChanged={async () => {
          await fetchCommunityTabData();
          await refreshOverview();
        }}
        onTitleResolved={(name) =>
          setOpenCommunity((prev) =>
            prev && prev.communityId === openCommunity.communityId && prev.title !== name
              ? { ...prev, title: name }
              : prev,
          )
        }
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 pt-3 pb-24 sm:px-6 sm:pt-5 lg:pb-20">
      {/* Inline search fallback when header search isn't passed */}
      {externalSearchQuery === undefined && (
        <label className="flex h-11 w-full items-center gap-2 rounded-[22px] bg-gs-field px-3.5 text-gs-muted focus-within:ring-2 focus-within:ring-gs-green">
          <Search className="h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search communities"
            aria-label="Search communities"
            className="min-w-0 flex-1 border-0 bg-transparent text-[15px] text-gs-text outline-none"
          />
          {searchQuery.length > 0 && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gs-muted hover:text-gs-text"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </label>
      )}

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

      {loadError ? (
        <div
          role="alert"
          className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3"
        >
          <AlertCircle className="mx-auto h-7 w-7 text-gs-error-fg" aria-hidden="true" />
          <p className="text-[15px] font-semibold text-gs-text">{loadError}</p>
          <button
            type="button"
            onClick={() => void fetchCommunityTabData()}
            className="inline-flex h-11 items-center justify-center rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white"
          >
            Try again
          </button>
        </div>
      ) : loading ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-8 text-center text-[14px] text-gs-muted">
          Loading communities…
        </div>
      ) : confirmedMemberships.length === 0 ? (
        /* Empty State: 0 joined communities */
        <div className="flex min-h-[calc(100dvh-230px)] flex-col items-center justify-center gap-4 px-2 py-6 text-center">
          <div className="flex h-28 w-28 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Users className="h-14 w-14" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="m-0 text-[20px] font-bold text-gs-text">
              You haven&apos;t joined a community yet
            </h1>
            <p className="m-0 text-[15px] leading-[1.45] text-gs-muted">
              Explore communities near your place of origin.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSearchEverywhere?.('')}
            className="mt-1 inline-flex h-11 items-center justify-center rounded-[22px] bg-gs-green px-7 text-[15px] font-bold text-white transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
          >
            Find a community
          </button>

          {!primaryHomePlace && onNavigateToPlaces && (
            <button
              type="button"
              onClick={onNavigateToPlaces}
              className="inline-flex min-h-11 items-center px-3 text-[14px] font-bold text-gs-green hover:underline"
            >
              Add your place of origin
            </button>
          )}

          <button
            type="button"
            onClick={openStartModal}
            className="inline-flex min-h-11 items-center px-3 text-[14px] font-bold text-gs-green hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
          >
            Start a new community
          </button>

          {pendingMemberships.length > 0 && (
            <section className="mt-4 w-full max-w-md rounded-2xl border border-gs-border bg-gs-surface p-3.5 text-left space-y-2.5">
              <h2 className="text-[14px] font-bold text-gs-text">
                Requests waiting for approval
              </h2>
              <div className="divide-y divide-gs-border">
                {pendingMemberships.map((item) => (
                  <div
                    key={item.communityId}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        openCommunityPage(item.communityId, 'about', item.discovery.name)
                      }
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-gs-warning-fg" aria-hidden="true" />
                        <span className="truncate text-[14px] font-semibold text-gs-text">
                          {item.discovery.name}
                        </span>
                      </div>
                      <span className="block truncate text-[12px] text-gs-muted">
                        Waiting for steward approval
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={busyWithdrawCid === item.communityId}
                      onClick={() => void handleWithdrawPending(item)}
                      className="min-h-11 shrink-0 rounded-[22px] border border-gs-border bg-gs-surface px-3.5 text-[13px] font-bold text-gs-text hover:bg-gs-field disabled:opacity-50"
                    >
                      {busyWithdrawCid === item.communityId ? 'Withdrawing…' : 'Withdraw'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* Populated Community Tab: Joined communities + Combined Activity */
        <>
          <h1 className="m-0 pt-1 text-[22px] font-bold text-gs-text">Community</h1>

          {trimmedQuery &&
          filteredJoinedCommunities.length === 0 &&
          combinedActivity.length === 0 ? (
            <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                <Compass className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-[15px] font-semibold text-gs-text">
                No joined communities matched &ldquo;{searchQuery.trim()}&rdquo;
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {onSearchEverywhere && (
                  <button
                    type="button"
                    onClick={() => onSearchEverywhere(searchQuery.trim())}
                    className="inline-flex h-11 items-center justify-center rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-white"
                  >
                    Search everywhere
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="inline-flex h-11 items-center justify-center rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-bold text-gs-text hover:bg-gs-field"
                >
                  Clear search
                </button>
              </div>
            </section>
          ) : (
            <>
              {/* Your communities */}
              {filteredJoinedCommunities.length > 0 && (
                <section className="space-y-2">
                  <h2 className="m-0 text-[15px] font-bold text-gs-text">Your communities</h2>
                  <div className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border">
                    {filteredJoinedCommunities.map((item, idx) => {
                      const source = item.community || item.discovery;
                      const commName = source.name;
                      const placeShort = formatPlaceShort(source);
                      const status = item.community?.status || item.discovery.status;
                      const notices = noticesByCommunity[item.communityId] || [];
                      const latestNotice = notices[0] || null;
                      const latestIso = latestNotice
                        ? latestNotice.createdAt || latestNotice.updatedAt
                        : '';
                      const latestLabel = latestNotice
                        ? latestNotice.title || latestNotice.text
                        : status === 'forming'
                          ? 'Forming community'
                          : 'Active community';
                      const subtitle = placeShort
                        ? `${placeShort} · ${latestLabel}`
                        : latestLabel;
                      const timeText = latestIso ? formatRelativeTime(latestIso) : '';
                      const highlightAvatar = idx === 0 || item.isSteward;

                      return (
                        <button
                          key={item.communityId}
                          type="button"
                          onClick={() => openCommunityPage(item.communityId, 'updates', commName)}
                          className="flex min-h-[72px] w-full items-center gap-3 py-3 text-left transition hover:bg-gs-bg/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                        >
                          {source.photoUrl ? (
                            <img
                              src={source.photoUrl}
                              alt=""
                              aria-hidden="true"
                              className="h-12 w-12 shrink-0 rounded-[14px] border border-gs-border object-cover"
                            />
                          ) : (
                            <span
                              aria-hidden="true"
                              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] text-[16px] font-bold ${
                                highlightAvatar
                                  ? 'bg-gs-green text-white'
                                  : 'bg-gs-green-tint text-gs-green'
                              }`}
                            >
                              {getInitials(commName)}
                            </span>
                          )}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[16px] font-semibold text-gs-text">
                              {commName}
                            </span>
                            <span className="block truncate text-[13px] text-gs-muted">
                              {subtitle}
                            </span>
                          </span>
                          {timeText && (
                            <span className="shrink-0 self-start pt-1 text-[12px] text-gs-muted">
                              {timeText}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Pending join requests (if user also has pending ones) */}
              {!trimmedQuery && pendingMemberships.length > 0 && (
                <section className="space-y-2">
                  <h2 className="m-0 text-[15px] font-bold text-gs-text">Pending requests</h2>
                  <div className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 divide-y divide-gs-border">
                    {pendingMemberships.map((item) => (
                      <div
                        key={item.communityId}
                        className="flex min-h-[64px] items-center justify-between gap-3 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            openCommunityPage(item.communityId, 'about', item.discovery.name)
                          }
                          className="min-w-0 flex-1 text-left"
                        >
                          <span className="block truncate text-[15px] font-semibold text-gs-text">
                            {item.discovery.name}
                          </span>
                          <span className="block truncate text-[12px] text-gs-warning-fg font-semibold">
                            Waiting for steward approval
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={busyWithdrawCid === item.communityId}
                          onClick={() => void handleWithdrawPending(item)}
                          className="min-h-11 shrink-0 rounded-[22px] border border-gs-border bg-gs-surface px-3.5 text-[13px] font-bold text-gs-text hover:bg-gs-field disabled:opacity-50"
                        >
                          {busyWithdrawCid === item.communityId ? 'Withdrawing…' : 'Withdraw'}
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Combined Activity feed */}
              <section className="space-y-2">
                <h2 className="m-0 text-[15px] font-bold text-gs-text">Activity</h2>
                {combinedActivity.length === 0 ? (
                  <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 text-[14px] text-gs-muted">
                    Updates from your communities will appear here.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {combinedActivity.map((item) => {
                      const timeLabel = formatRelativeTime(
                        item.notice.createdAt || item.notice.updatedAt,
                      );
                      const bodyText =
                        item.notice.title && item.notice.title !== item.notice.text
                          ? `${item.notice.title} — ${item.notice.text}`
                          : item.notice.text;
                      return (
                        <button
                          key={`${item.communityId}:${item.notice.id}`}
                          type="button"
                          onClick={() =>
                            openCommunityPage(item.communityId, 'updates', item.communityName)
                          }
                          className="w-full rounded-2xl border border-gs-border bg-gs-surface p-3.5 text-left transition hover:bg-gs-bg/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                        >
                          <div className="text-[12px] text-gs-muted">
                            {item.communityName}
                            {timeLabel ? ` · ${timeLabel}` : ''}
                          </div>
                          <div className="mt-1 line-clamp-3 break-words text-[14px] leading-[1.4] text-gs-text">
                            {bodyText}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {/* Find more communities + Start a new community */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            {onSearchEverywhere && (
              <button
                type="button"
                onClick={() => onSearchEverywhere('')}
                className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-bold text-gs-green hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <span>Find more communities</span>
                <ChevronRight className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={openStartModal}
              className="inline-flex min-h-11 items-center gap-1 text-[14px] font-bold text-gs-green hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <span>Start a new community</span>
            </button>
          </div>

          {/* Floating "+ Share an update" pill button */}
          <button
            type="button"
            onClick={openComposeModal}
            className="fixed right-4 bottom-[88px] z-20 inline-flex h-[52px] items-center gap-2 rounded-[26px] bg-gs-green px-5 text-[15px] font-bold text-white shadow-md transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green lg:right-6 lg:bottom-6"
          >
            <Plus className="h-5 w-5" strokeWidth={2.2} aria-hidden="true" />
            <span>Share an update</span>
          </button>
        </>
      )}

      {/* MODAL: Share an update */}
      {showComposeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="compose-community-update-title"
        >
          <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4">
              <h3 id="compose-community-update-title" className="text-[18px] font-bold text-gs-text">
                Share an update
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowComposeModal(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {activeConfirmedMemberships.length === 0 ? (
              <div className="p-5 space-y-4">
                <p className="text-[14px] leading-relaxed text-gs-muted">
                  Your joined communities are still forming. Updates open once a community reaches its activation size.
                </p>
                <button
                  type="button"
                  onClick={() => setShowComposeModal(false)}
                  className="h-11 w-full rounded-[22px] bg-gs-green text-[14px] font-bold text-white"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitCompose} className="space-y-3.5 overflow-y-auto p-5">
                {composeError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-gs-error-bg px-3 py-2 text-[13px] font-semibold text-gs-error-fg"
                  >
                    {composeError}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="compose-community-select"
                    className="mb-1 block text-[12px] font-bold uppercase text-gs-muted"
                  >
                    Community
                  </label>
                  <select
                    id="compose-community-select"
                    value={composeCommunityId}
                    onChange={(e) => setComposeCommunityId(e.target.value)}
                    className="h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text focus:outline-2 focus:outline-gs-green"
                  >
                    {activeConfirmedMemberships.map((m) => (
                      <option key={m.communityId} value={m.communityId}>
                        {m.community?.name || m.discovery.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-[12px] font-bold uppercase text-gs-muted">
                    Type
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'announcement', label: 'Announcement' },
                        { id: 'event', label: 'Event' },
                        { id: 'request', label: 'Request' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setComposeCategory(opt.id)}
                        className={`min-h-11 rounded-[22px] px-4 text-[13px] font-bold transition ${
                          composeCategory === opt.id
                            ? 'bg-gs-green text-white'
                            : 'border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="compose-title-input"
                    className="mb-1 block text-[12px] font-bold uppercase text-gs-muted"
                  >
                    Heading (optional)
                  </label>
                  <input
                    id="compose-title-input"
                    type="text"
                    maxLength={140}
                    value={composeTitle}
                    onChange={(e) => setComposeTitle(e.target.value)}
                    placeholder="Short heading"
                    className="h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text focus:outline-2 focus:outline-gs-green"
                  />
                </div>

                <div>
                  <label
                    htmlFor="compose-message-input"
                    className="mb-1 block text-[12px] font-bold uppercase text-gs-muted"
                  >
                    Message
                  </label>
                  <textarea
                    id="compose-message-input"
                    required
                    rows={4}
                    maxLength={4000}
                    value={composeText}
                    onChange={(e) => setComposeText(e.target.value)}
                    placeholder="Write your update..."
                    className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2.5 text-[14px] text-gs-text focus:outline-2 focus:outline-gs-green"
                  />
                </div>

                {composeCategory === 'event' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="compose-event-date"
                        className="mb-1 block text-[12px] font-bold uppercase text-gs-muted"
                      >
                        Date &amp; time
                      </label>
                      <input
                        id="compose-event-date"
                        type="text"
                        maxLength={80}
                        value={composeEventDate}
                        onChange={(e) => setComposeEventDate(e.target.value)}
                        placeholder="e.g. Saturday, 10:00"
                        className="h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text focus:outline-2 focus:outline-gs-green"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="compose-event-place"
                        className="mb-1 block text-[12px] font-bold uppercase text-gs-muted"
                      >
                        Location
                      </label>
                      <input
                        id="compose-event-place"
                        type="text"
                        maxLength={140}
                        value={composeEventLocation}
                        onChange={(e) => setComposeEventLocation(e.target.value)}
                        placeholder="e.g. Village square"
                        className="h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 text-[14px] text-gs-text focus:outline-2 focus:outline-gs-green"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row">
                  <button
                    type="button"
                    disabled={composeBusy}
                    onClick={() => setShowComposeModal(false)}
                    className="h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-surface text-[14px] font-bold text-gs-text hover:bg-gs-field"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={composeBusy || !composeText.trim()}
                    className="h-11 flex-1 rounded-[22px] bg-gs-green text-[14px] font-bold text-white disabled:opacity-50"
                  >
                    {composeBusy ? 'Posting…' : 'Post update'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* MODAL: Start a new community */}
      {showStartModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="start-community-modal-title"
        >
          <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-gs-border bg-gs-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-gs-border px-5 py-4 shrink-0">
              <div>
                <h3 id="start-community-modal-title" className="text-[17px] font-bold text-gs-text">
                  Start a new community
                </h3>
                <p className="text-[12px] text-gs-muted mt-0.5">
                  Creates a forming community for your place of origin
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setShowStartModal(false)}
                className="flex h-11 w-11 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {!primaryHomePlace ? (
              <div className="p-5 space-y-4">
                <p className="text-[14px] leading-relaxed text-gs-muted">
                  To start a community, add your primary place of origin first. New communities are linked to your home place so relatives and neighbours can find them.
                </p>
                <div className="flex flex-col-reverse gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => setShowStartModal(false)}
                    className="h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-surface text-[14px] font-bold text-gs-text"
                  >
                    Close
                  </button>
                  {onNavigateToPlaces && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowStartModal(false);
                        onNavigateToPlaces();
                      }}
                      className="h-11 flex-1 rounded-[22px] bg-gs-green text-[14px] font-bold text-white"
                    >
                      Add place of origin
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitStartCommunity} className="space-y-3.5 overflow-y-auto p-5">
                {startError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-gs-error-bg px-3 py-2.5 text-[13px] font-semibold text-gs-error-fg flex items-start gap-2"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{startError}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="start-comm-name"
                    className="mb-1 block text-[12px] font-semibold text-gs-muted"
                  >
                    Community name
                  </label>
                  <input
                    id="start-comm-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={startName}
                    onChange={(e) => setStartName(e.target.value)}
                    placeholder="e.g. Umuagu Community"
                    className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text focus:outline-2 focus:outline-gs-green"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="start-comm-kind"
                      className="mb-1 block text-[12px] font-semibold text-gs-muted"
                    >
                      Type
                    </label>
                    <select
                      id="start-comm-kind"
                      value={startKind}
                      onChange={(e) => setStartKind(e.target.value as Release2CommunityKind)}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    >
                      <option value="village">Village or town</option>
                      <option value="clan">Clan or kindred</option>
                      <option value="association">Association</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="start-comm-member-type"
                      className="mb-1 block text-[12px] font-semibold text-gs-muted"
                    >
                      Your connection
                    </label>
                    <select
                      id="start-comm-member-type"
                      value={startMemberType}
                      onChange={(e) => setStartMemberType(e.target.value as CommunityMemberType)}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    >
                      <option value="resident">Resident (live there now)</option>
                      <option value="extended">Extended (roots or family there)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="start-comm-country"
                      className="mb-1 block text-[12px] font-semibold text-gs-muted"
                    >
                      Country
                    </label>
                    <input
                      id="start-comm-country"
                      type="text"
                      required
                      maxLength={100}
                      value={startCountry}
                      onChange={(e) => setStartCountry(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="start-comm-region"
                      className="mb-1 block text-[12px] font-semibold text-gs-muted"
                    >
                      Region or state
                    </label>
                    <input
                      id="start-comm-region"
                      type="text"
                      maxLength={120}
                      value={startRegion}
                      onChange={(e) => setStartRegion(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="start-comm-district"
                      className="mb-1 block text-[12px] font-semibold text-gs-muted"
                    >
                      District
                    </label>
                    <input
                      id="start-comm-district"
                      type="text"
                      maxLength={120}
                      value={startDistrict}
                      onChange={(e) => setStartDistrict(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="start-comm-village"
                      className="mb-1 block text-[12px] font-semibold text-gs-muted"
                    >
                      Village or town
                    </label>
                    <input
                      id="start-comm-village"
                      type="text"
                      maxLength={120}
                      value={startVillage}
                      onChange={(e) => setStartVillage(e.target.value)}
                      className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="start-comm-group"
                    className="mb-1 block text-[12px] font-semibold text-gs-muted"
                  >
                    Community group you represent (optional)
                  </label>
                  <select
                    id="start-comm-group"
                    value={startStewardGroup}
                    onChange={(e) => setStartStewardGroup(e.target.value as CommunityStewardGroup)}
                    className="h-11 w-full rounded-xl border border-gs-border bg-gs-field px-3 text-[14px] text-gs-text"
                  >
                    <option value="general">General community</option>
                    <option value="elders">Elders</option>
                    <option value="women">Women</option>
                    <option value="youth">Youth</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="start-comm-desc"
                    className="mb-1 block text-[12px] font-semibold text-gs-muted"
                  >
                    Short description (optional)
                  </label>
                  <textarea
                    id="start-comm-desc"
                    rows={2}
                    maxLength={1500}
                    value={startDescription}
                    onChange={(e) => setStartDescription(e.target.value)}
                    placeholder="What brings people in this community together?"
                    className="w-full rounded-xl border border-gs-border bg-gs-field px-3 py-2 text-[14px] text-gs-text"
                  />
                </div>

                <div>
                  <label
                    htmlFor="start-comm-rules"
                    className="mb-1 block text-[12px] font-semibold text-gs-muted"
                  >
                    Community rules
                  </label>
                  <textarea
                    id="start-comm-rules"
                    rows={3}
                    maxLength={5000}
                    value={startRulesText}
                    onChange={(e) => setStartRulesText(e.target.value)}
                    className="w-full rounded-xl border border-gs-border bg-gs-field px-3 py-2 text-[13px] text-gs-text"
                  />
                </div>

                <p className="rounded-xl border border-gs-border bg-gs-bg p-3 text-[12px] text-gs-muted">
                  Your community starts in <span className="font-semibold text-gs-text">Forming</span> mode. Once enough members join and a second leader agrees, you can activate Updates, People, and member counts.
                </p>

                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
                  <button
                    type="button"
                    disabled={startBusy}
                    onClick={() => setShowStartModal(false)}
                    className="h-11 flex-1 rounded-[22px] border border-gs-border bg-gs-surface text-[14px] font-bold text-gs-text hover:bg-gs-field"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={startBusy || !startName.trim() || !startCountry.trim()}
                    className="h-11 flex-1 rounded-[22px] bg-gs-green text-[14px] font-bold text-white disabled:opacity-50"
                  >
                    {startBusy ? 'Starting…' : 'Start community'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
