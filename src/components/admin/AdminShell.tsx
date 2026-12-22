import React, { useCallback, useEffect, useState } from 'react';
import {
  ClipboardCheck,
  LayoutDashboard,
  Settings,
  UserCog,
  Users,
} from 'lucide-react';
import {
  adminListTraitSuggestionsFs,
  getInternalMetricsFs,
} from '../../lib/firestore-repo.ts';
import {
  adminGetTopLevelCountsFs,
  adminListStewardRequestsFs,
  getAdminSystemHealthFs,
} from '../../lib/admin-repo.ts';
import type {
  InternalMetricsOverview,
  TraitCatalogEntry,
  TraitSuggestionRecord,
} from '../../types.ts';
import { useAuth } from '../AuthContext.tsx';
import { useTranslation } from '../../i18n/LanguageContext.tsx';
import {
  AttentionHome,
  type AdminLiveHealth,
  type AdminSourceStatus,
  type AdminTopLevelCounts,
} from './AttentionHome.tsx';
import { InsightsView } from './InsightsView.tsx';
import {
  CommunitiesArea,
  type CommunitiesSubSection,
  type StewardQuickLaunchState,
} from './CommunitiesArea.tsx';
import { PeopleArea } from './PeopleArea.tsx';
import { ContentArea, type ContentSubSection } from './ContentArea.tsx';
import { SystemArea, type SystemSubSection } from './SystemArea.tsx';

export type LegacyAdminTab =
  | 'overview'
  | 'stewards'
  | 'approvals'
  | 'oversight'
  | 'users'
  | 'communities'
  | 'traits'
  | 'config'
  | 'activity'
  | 'logs';

type AdminArea = 'attention' | 'communities' | 'people' | 'content' | 'system';

export interface AdminShellProps {
  initialTab?: LegacyAdminTab;
  initialStewardRequestId?: string | null;
  refreshNonce?: number;
  onRefreshingChange?: (refreshing: boolean) => void;
}

interface ResolvedAdminLocation {
  area: AdminArea;
  showInsights: boolean;
  communitiesSub: CommunitiesSubSection;
  contentSub: ContentSubSection;
  systemSub: SystemSubSection;
}

function resolveAdminLocation(
  initialTab?: LegacyAdminTab,
  initialStewardRequestId?: string | null,
): ResolvedAdminLocation {
  const base: ResolvedAdminLocation = {
    area: 'attention',
    showInsights: false,
    communitiesSub: 'communities',
    contentSub: 'approvals',
    systemSub: 'config',
  };

  if (initialStewardRequestId) {
    return { ...base, area: 'communities', communitiesSub: 'stewards' };
  }

  switch (initialTab) {
    case 'stewards':
      return { ...base, area: 'communities', communitiesSub: 'stewards' };
    case 'oversight':
      return { ...base, area: 'communities', communitiesSub: 'oversight' };
    case 'communities':
      return { ...base, area: 'communities', communitiesSub: 'thresholds' };
    case 'approvals':
      return { ...base, area: 'content', contentSub: 'approvals' };
    case 'traits':
      return { ...base, area: 'content', contentSub: 'traits' };
    case 'users':
      return { ...base, area: 'people' };
    case 'config':
      return { ...base, area: 'system', systemSub: 'config' };
    case 'activity':
      return { ...base, area: 'system', systemSub: 'activity' };
    case 'logs':
      return { ...base, area: 'system', systemSub: 'logs' };
    case 'overview':
    default:
      return base;
  }
}

function formatBadgeCount(count: number): string {
  return count > 99 ? '99+' : String(count);
}

export const AdminShell: React.FC<AdminShellProps> = ({
  initialTab,
  initialStewardRequestId = null,
  refreshNonce = 0,
  onRefreshingChange,
}) => {
  const { currentUser } = useAuth();
  const { t } = useTranslation();

  const initialLocation = resolveAdminLocation(initialTab, initialStewardRequestId);

  // Five-area navigation state
  const [activeArea, setActiveArea] = useState<AdminArea>(initialLocation.area);
  const [showInsights, setShowInsights] = useState<boolean>(initialLocation.showInsights);
  const [communitiesSub, setCommunitiesSub] = useState<CommunitiesSubSection>(
    initialLocation.communitiesSub,
  );
  const [contentSub, setContentSub] = useState<ContentSubSection>(initialLocation.contentSub);
  const [systemSub, setSystemSub] = useState<SystemSubSection>(initialLocation.systemSub);
  const [stewardRequestDeepLinkId, setStewardRequestDeepLinkId] = useState<string | null>(
    initialStewardRequestId,
  );
  const [stewardQuickLaunch, setStewardQuickLaunch] = useState<StewardQuickLaunchState>({
    subView: 'requests',
    openCreate: false,
    nonce: 0,
  });
  const [createCommunityOpen, setCreateCommunityOpen] = useState(false);
  const [preselectedInviteCommunityId, setPreselectedInviteCommunityId] = useState<string | null>(
    null,
  );

  // Sync deep-link props if they change while mounted
  useEffect(() => {
    if (!initialTab && !initialStewardRequestId) return;
    const next = resolveAdminLocation(initialTab, initialStewardRequestId);
    setActiveArea(next.area);
    setShowInsights(next.showInsights);
    setCommunitiesSub(next.communitiesSub);
    setContentSub(next.contentSub);
    setSystemSub(next.systemSub);
    if (initialStewardRequestId) {
      setStewardRequestDeepLinkId(initialStewardRequestId);
    }
  }, [initialTab, initialStewardRequestId]);

  // Attention screen's 5 sources (also supply navigation badge counts)
  const [liveHealth, setLiveHealth] = useState<AdminLiveHealth | null>(null);
  const [topLevelCounts, setTopLevelCounts] = useState<AdminTopLevelCounts | null>(null);
  const [internalMetrics, setInternalMetrics] = useState<InternalMetricsOverview | null>(null);
  const [internalMetricsLoading, setInternalMetricsLoading] = useState(true);
  const [pendingStewardRequestsCount, setPendingStewardRequestsCount] = useState(0);
  const [traitSuggestions, setTraitSuggestions] = useState<TraitSuggestionRecord[]>([]);
  const [traitCatalog, setTraitCatalog] = useState<TraitCatalogEntry[]>([]);

  const [healthStatus, setHealthStatus] = useState<AdminSourceStatus>('loading');
  const [countsStatus, setCountsStatus] = useState<AdminSourceStatus>('loading');
  const [metricsStatus, setMetricsStatus] = useState<AdminSourceStatus>('loading');
  const [stewardsStatus, setStewardsStatus] = useState<AdminSourceStatus>('loading');
  const [traitsStatus, setTraitsStatus] = useState<AdminSourceStatus>('loading');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [attentionRefreshing, setAttentionRefreshing] = useState(false);
  const [insightsRefreshNonce, setInsightsRefreshNonce] = useState(0);
  const [communitiesRefreshNonce, setCommunitiesRefreshNonce] = useState(0);
  const [peopleRefreshNonce, setPeopleRefreshNonce] = useState(0);
  const [approvalsRefreshNonce, setApprovalsRefreshNonce] = useState(0);
  const [systemRefreshNonce, setSystemRefreshNonce] = useState(0);

  const loadHealthSource = useCallback(async () => {
    setHealthStatus((prev) => (prev === 'ok' ? prev : 'loading'));
    try {
      const sysHealth = await getAdminSystemHealthFs();
      setLiveHealth(sysHealth);
      setHealthStatus('ok');
    } catch (err) {
      console.error('Failed to fetch live system health:', err);
      setHealthStatus('error');
    }
  }, []);

  const loadCountsSource = useCallback(async () => {
    setCountsStatus((prev) => (prev === 'ok' ? prev : 'loading'));
    try {
      const counts = await adminGetTopLevelCountsFs();
      setTopLevelCounts(counts);
      setCountsStatus('ok');
    } catch (err) {
      console.error('Failed to fetch top-level counts:', err);
      setCountsStatus('error');
    }
  }, []);

  const loadMetricsSource = useCallback(async () => {
    setInternalMetricsLoading(true);
    setMetricsStatus((prev) => (prev === 'ok' ? prev : 'loading'));
    try {
      const countsOverview = await getInternalMetricsFs(8);
      setInternalMetrics(countsOverview);
      setMetricsStatus('ok');
    } catch (err) {
      console.error('Failed to fetch internal metrics:', err);
      setMetricsStatus('error');
    } finally {
      setInternalMetricsLoading(false);
    }
  }, []);

  const loadStewardsSource = useCallback(async () => {
    setStewardsStatus((prev) => (prev === 'ok' ? prev : 'loading'));
    try {
      const stewardReqs = await adminListStewardRequestsFs();
      setPendingStewardRequestsCount(stewardReqs.filter((r) => r.status === 'pending').length);
      setStewardsStatus('ok');
    } catch (err) {
      console.error('Failed to fetch steward requests:', err);
      setStewardsStatus('error');
    }
  }, []);

  const loadTraitsSource = useCallback(async () => {
    setTraitsStatus((prev) => (prev === 'ok' ? prev : 'loading'));
    try {
      const traitData = await adminListTraitSuggestionsFs();
      setTraitSuggestions(traitData.suggestions);
      setTraitCatalog(traitData.catalog);
      setTraitsStatus('ok');
    } catch (err) {
      console.error('Failed to fetch trait catalog suggestions:', err);
      setTraitsStatus('error');
    }
  }, []);

  // Attention screen loads its 5 sources in parallel with Promise.allSettled.
  // Refreshing Attention only refreshes these 5 sources — never other areas.
  const loadAttentionSources = useCallback(async () => {
    if (!currentUser?.uid) return;
    setAttentionRefreshing(true);
    await Promise.allSettled([
      loadHealthSource(),
      loadCountsSource(),
      loadMetricsSource(),
      loadStewardsSource(),
      loadTraitsSource(),
    ]);
    setLastUpdatedAt(new Date());
    setAttentionRefreshing(false);
  }, [
    currentUser?.uid,
    loadHealthSource,
    loadCountsSource,
    loadMetricsSource,
    loadStewardsSource,
    loadTraitsSource,
  ]);

  // Insights refreshes only its core metrics/health/counts alongside its own data
  const refreshInsightsCoreMetrics = useCallback(async () => {
    if (!currentUser?.uid) return;
    await Promise.allSettled([loadHealthSource(), loadCountsSource(), loadMetricsSource()]);
    setLastUpdatedAt(new Date());
  }, [currentUser?.uid, loadHealthSource, loadCountsSource, loadMetricsSource]);

  // Area-scoped badge refreshers after mutations inside specific areas
  const refreshCommunitiesBadges = useCallback(async () => {
    await Promise.allSettled([loadStewardsSource(), loadCountsSource(), loadMetricsSource()]);
  }, [loadStewardsSource, loadCountsSource, loadMetricsSource]);

  const refreshApprovalsBadges = useCallback(async () => {
    await Promise.allSettled([loadCountsSource(), loadMetricsSource()]);
  }, [loadCountsSource, loadMetricsSource]);

  useEffect(() => {
    void loadAttentionSources();
  }, [loadAttentionSources]);

  // Dispatch shared top-bar refresh button to the currently active area only
  useEffect(() => {
    if (!refreshNonce) return;
    let active = true;
    onRefreshingChange?.(true);

    const run = async () => {
      try {
        if (activeArea === 'attention') {
          if (showInsights) {
            setInsightsRefreshNonce((n) => n + 1);
            await refreshInsightsCoreMetrics();
          } else {
            await loadAttentionSources();
          }
        } else if (activeArea === 'communities') {
          setCommunitiesRefreshNonce((n) => n + 1);
        } else if (activeArea === 'people') {
          setPeopleRefreshNonce((n) => n + 1);
        } else if (activeArea === 'content') {
          if (contentSub === 'approvals') {
            setApprovalsRefreshNonce((n) => n + 1);
          } else {
            await loadTraitsSource();
          }
        } else if (activeArea === 'system') {
          setSystemRefreshNonce((n) => n + 1);
        }
      } finally {
        if (active) {
          window.setTimeout(() => {
            onRefreshingChange?.(false);
          }, 350);
        }
      }
    };

    void run();
    return () => {
      active = false;
    };
    // Trigger strictly when refreshNonce increments from the top bar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshNonce]);

  const pendingTraitsCount = traitSuggestions.filter((s) => s.status === 'pending').length;

  const pendingApprovalsTotal =
    (topLevelCounts?.openModerationReportsCount ?? 0) +
    (internalMetrics?.summary.placeFactsPendingCount ?? 0) +
    (internalMetrics?.summary.communityResourcesPendingCount ?? 0);

  const openDisputesCount = Math.max(
    0,
    (internalMetrics?.summary.disputesOpenedCount ?? 0) -
      (internalMetrics?.summary.disputesClosedCount ?? 0),
  );
  const errorCount24h = liveHealth?.recentErrorCount24h ?? 0;

  const communitiesBadgeCount = pendingStewardRequestsCount + openDisputesCount;
  const contentBadgeCount = pendingApprovalsTotal + pendingTraitsCount;
  const systemBadgeCount = errorCount24h;

  const openArea = (area: AdminArea) => {
    if (area === 'communities' && activeArea !== 'communities') {
      setCommunitiesSub('communities');
    }
    setActiveArea(area);
    if (area === 'attention') {
      setShowInsights(false);
    }
  };

  const openSystemErrorsInInsights = () => {
    setActiveArea('attention');
    setShowInsights(true);
    window.setTimeout(() => {
      document.getElementById('admin-system-errors')?.scrollIntoView({ behavior: 'smooth' });
    }, 100);
  };

  const navAreas: Array<{
    id: AdminArea;
    label: string;
    icon: React.ElementType;
    badgeCount: number;
  }> = [
    { id: 'attention', label: t('admin.nav.attention'), icon: LayoutDashboard, badgeCount: 0 },
    {
      id: 'communities',
      label: t('admin.nav.communities'),
      icon: Users,
      badgeCount: communitiesBadgeCount,
    },
    { id: 'people', label: t('admin.nav.people'), icon: UserCog, badgeCount: 0 },
    {
      id: 'content',
      label: t('admin.nav.content'),
      icon: ClipboardCheck,
      badgeCount: contentBadgeCount,
    },
    {
      id: 'system',
      label: t('admin.nav.system'),
      icon: Settings,
      badgeCount: systemBadgeCount,
    },
  ];

  return (
    <div className="min-h-[calc(100dvh-4rem)] flex flex-col md:flex-row bg-gs-bg text-gs-text overflow-x-hidden">
      {/* Desktop Left Rail (>= 768px) */}
      <aside
        aria-label={t('admin.navAria')}
        className="hidden md:flex md:flex-col w-56 lg:w-64 shrink-0 border-r border-gs-border bg-gs-surface md:sticky md:top-0 md:h-[calc(100dvh-4rem)] p-3 gap-1"
      >
        {navAreas.map((item) => {
          const Icon = item.icon;
          const isActive = activeArea === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => openArea(item.id)}
              className={`min-h-11 px-3.5 py-2 rounded-xl flex items-center justify-between gap-2 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                isActive
                  ? 'bg-gs-green-tint text-gs-green font-bold'
                  : 'text-gs-muted font-medium hover:bg-gs-bg hover:text-gs-text'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="w-5 h-5 shrink-0" aria-hidden={true} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badgeCount > 0 && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gs-error-fg text-gs-surface text-[11px] font-bold inline-flex items-center justify-center tabular-nums shrink-0">
                  {formatBadgeCount(item.badgeCount)}
                </span>
              )}
            </button>
          );
        })}
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 pb-24 md:pb-10">
        {/* AREA 1: ATTENTION (Today / Insights) */}
        {activeArea === 'attention' && !showInsights && (
          <AttentionHome
            lastUpdatedAt={lastUpdatedAt}
            refreshing={attentionRefreshing}
            onRefresh={() => void loadAttentionSources()}
            liveHealth={liveHealth}
            fallbackHealth={null}
            topLevelCounts={topLevelCounts}
            internalMetrics={internalMetrics}
            pendingStewardRequestsCount={pendingStewardRequestsCount}
            pendingTraitsCount={pendingTraitsCount}
            healthStatus={healthStatus}
            countsStatus={countsStatus}
            metricsStatus={metricsStatus}
            stewardsStatus={stewardsStatus}
            traitsStatus={traitsStatus}
            onRetryHealth={() => void loadHealthSource()}
            onRetryCounts={() => void loadCountsSource()}
            onRetryMetrics={() => void loadMetricsSource()}
            onRetryStewards={() => void loadStewardsSource()}
            onRetryTraits={() => void loadTraitsSource()}
            onOpenStewards={() => {
              setStewardRequestDeepLinkId(null);
              setStewardQuickLaunch((prev) => ({
                subView: 'requests',
                openCreate: false,
                nonce: prev.nonce + 1,
              }));
              setCommunitiesSub('stewards');
              setActiveArea('communities');
            }}
            onOpenApprovals={() => {
              setContentSub('approvals');
              setActiveArea('content');
            }}
            onOpenTraits={() => {
              setContentSub('traits');
              setActiveArea('content');
            }}
            onOpenOversight={() => {
              setCommunitiesSub('oversight');
              setActiveArea('communities');
            }}
            onOpenSystemErrors={openSystemErrorsInInsights}
            onQuickCreateCommunity={() => {
              setStewardRequestDeepLinkId(null);
              setCommunitiesSub('communities');
              setActiveArea('communities');
              setCreateCommunityOpen(true);
            }}
            onQuickInviteSteward={() => {
              setStewardRequestDeepLinkId(null);
              setPreselectedInviteCommunityId(null);
              setStewardQuickLaunch((prev) => ({
                subView: 'invite',
                openCreate: false,
                nonce: prev.nonce + 1,
              }));
              setCommunitiesSub('stewards');
              setActiveArea('communities');
            }}
            onOpenInsights={() => setShowInsights(true)}
          />
        )}

        {activeArea === 'attention' && showInsights && (
          <InsightsView
            onBack={() => setShowInsights(false)}
            internalMetrics={internalMetrics}
            internalMetricsLoading={internalMetricsLoading}
            liveHealth={liveHealth}
            topLevelCounts={topLevelCounts}
            refreshNonce={insightsRefreshNonce}
            onRefreshCoreMetrics={refreshInsightsCoreMetrics}
          />
        )}

        {/* AREA 2: COMMUNITIES */}
        {activeArea === 'communities' && (
          <CommunitiesArea
            subSection={communitiesSub}
            onSubSectionChange={setCommunitiesSub}
            pendingStewardRequestsCount={pendingStewardRequestsCount}
            openDisputesCount={openDisputesCount}
            stewardRequestDeepLinkId={stewardRequestDeepLinkId}
            onClearStewardDeepLink={() => setStewardRequestDeepLinkId(null)}
            stewardQuickLaunch={stewardQuickLaunch}
            onStewardQuickLaunch={(next) =>
              setStewardQuickLaunch((prev) => ({ ...next, nonce: prev.nonce + 1 }))
            }
            preselectedInviteCommunityId={preselectedInviteCommunityId}
            onPreselectInviteCommunity={setPreselectedInviteCommunityId}
            createCommunityOpen={createCommunityOpen}
            onCreateCommunityOpenChange={setCreateCommunityOpen}
            refreshNonce={communitiesRefreshNonce}
            onBadgeCountsChanged={refreshCommunitiesBadges}
          />
        )}

        {/* AREA 3: PEOPLE */}
        {activeArea === 'people' && (
          <PeopleArea
            totalAccountsCount={topLevelCounts?.usersCount}
            refreshNonce={peopleRefreshNonce}
            onUserStatusChanged={() => void loadCountsSource()}
          />
        )}

        {/* AREA 4: CONTENT */}
        {activeArea === 'content' && (
          <ContentArea
            subSection={contentSub}
            onSubSectionChange={setContentSub}
            contentBadgeCount={contentBadgeCount}
            traitSuggestions={traitSuggestions}
            traitCatalog={traitCatalog}
            approvalsRefreshNonce={approvalsRefreshNonce}
            onRefreshApprovalsCounts={refreshApprovalsBadges}
            onRefreshTraits={loadTraitsSource}
          />
        )}

        {/* AREA 5: SYSTEM */}
        {activeArea === 'system' && (
          <SystemArea
            subSection={systemSub}
            onSubSectionChange={setSystemSub}
            refreshNonce={systemRefreshNonce}
            onConfigChanged={() => void loadCountsSource()}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Bar (< 768px) */}
      <nav
        aria-label={t('admin.navAria')}
        className="md:hidden fixed bottom-0 inset-x-0 z-30 flex border-t border-gs-border bg-gs-surface pb-[max(6px,env(safe-area-inset-bottom))]"
      >
        {navAreas.map((item) => {
          const Icon = item.icon;
          const isActive = activeArea === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => openArea(item.id)}
              className={`flex-1 min-w-0 min-h-[56px] flex flex-col items-center justify-center gap-1 px-0.5 pt-1.5 pb-1 transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gs-green ${
                isActive ? 'text-gs-green' : 'text-gs-muted'
              }`}
            >
              <span className="relative inline-flex items-center justify-center w-6 h-6 shrink-0">
                <Icon className="w-[21px] h-[21px] shrink-0" aria-hidden={true} />
                {item.badgeCount > 0 && (
                  <span className="absolute -top-1 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-gs-error-fg text-gs-surface text-[10px] leading-none font-bold flex items-center justify-center tabular-nums">
                    {formatBadgeCount(item.badgeCount)}
                  </span>
                )}
              </span>
              <span
                className={`text-[10px] leading-none whitespace-nowrap ${
                  isActive ? 'font-bold' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
