import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, Clock, Database, Lock, RotateCw, Shield } from 'lucide-react';
import {
  adminListCommunitiesFs,
  computeAdminCommunityRatioRows,
  getAdminDashboardDataFs,
} from '../../lib/firestore-repo.ts';
import type {
  AdminCommunityRatioRow,
  CommunityCounterLedger,
  InternalMetricsOverview,
  Release2Community,
} from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';
import { AdminExtendedMetricsSection } from './AdminExtendedMetricsSection.tsx';
import type { AdminLiveHealth, AdminTopLevelCounts } from './AttentionHome.tsx';

interface InsightsViewProps {
  onBack: () => void;
  internalMetrics: InternalMetricsOverview | null;
  internalMetricsLoading: boolean;
  liveHealth: AdminLiveHealth | null;
  topLevelCounts: AdminTopLevelCounts | null;
  refreshNonce?: number;
  onRefreshCoreMetrics: () => Promise<void>;
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  onBack,
  internalMetrics,
  internalMetricsLoading,
  liveHealth,
  topLevelCounts,
  refreshNonce = 0,
  onRefreshCoreMetrics,
}) => {
  const { t } = useTranslation();

  const [metrics, setMetrics] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [logsFallbackCount, setLogsFallbackCount] = useState<number>(0);
  const [communitiesList, setCommunitiesList] = useState<
    Array<{ community: Release2Community; counters: CommunityCounterLedger | null }>
  >([]);
  const [ratioFilter, setRatioFilter] = useState<'all' | 'above_min' | 'skewed'>('all');
  const [refreshing, setRefreshing] = useState(false);

  const loadInsightsOwnData = useCallback(async () => {
    const [dashboardRes, communitiesRes] = await Promise.allSettled([
      getAdminDashboardDataFs(''),
      adminListCommunitiesFs(),
    ]);

    if (dashboardRes.status === 'fulfilled') {
      setMetrics(dashboardRes.value.metrics);
      setHealth(dashboardRes.value.health);
      setLogsFallbackCount(dashboardRes.value.logs?.length ?? 0);
    } else {
      console.error('Failed to load insights overview counts:', dashboardRes.reason);
    }

    if (communitiesRes.status === 'fulfilled') {
      setCommunitiesList(communitiesRes.value);
    } else {
      console.error('Failed to load communities for ratio monitor:', communitiesRes.reason);
    }
  }, []);

  useEffect(() => {
    void loadInsightsOwnData();
  }, [loadInsightsOwnData, refreshNonce]);

  const handleRefreshInsights = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([onRefreshCoreMetrics(), loadInsightsOwnData()]);
    } finally {
      setRefreshing(false);
    }
  }, [onRefreshCoreMetrics, loadInsightsOwnData]);

  const allRatioRows: AdminCommunityRatioRow[] = useMemo(
    () => computeAdminCommunityRatioRows(communitiesList),
    [communitiesList],
  );
  const aboveMinRatioCount = useMemo(
    () => allRatioRows.filter((r) => r.aboveMinGroupSize).length,
    [allRatioRows],
  );
  const skewedRatioCount = useMemo(
    () =>
      allRatioRows.filter(
        (r) => r.skewLevel === 'moderate_skew' || r.skewLevel === 'high_skew',
      ).length,
    [allRatioRows],
  );
  const filteredRatioRows = useMemo(() => {
    if (ratioFilter === 'above_min') {
      return allRatioRows.filter((r) => r.aboveMinGroupSize);
    }
    if (ratioFilter === 'skewed') {
      return allRatioRows.filter(
        (r) => r.skewLevel === 'moderate_skew' || r.skewLevel === 'high_skew',
      );
    }
    return allRatioRows;
  }, [allRatioRows, ratioFilter]);

  const dbStatus = liveHealth?.database ?? health?.database ?? 'healthy';
  const dbLatency = liveHealth?.dbLatencyMs ?? health?.dbLatencyMs ?? 0;
  const authOk = (liveHealth?.authService ?? 'healthy') === 'healthy';
  const sessionSec = liveHealth?.sessionDurationSeconds ?? health?.serverUptimeSeconds ?? 0;
  const err24h = liveHealth?.recentErrorCount24h ?? 0;
  const err7d = liveHealth?.recentErrorCount7d ?? 0;

  const openDisputesCount = Math.max(
    0,
    (internalMetrics?.summary.disputesOpenedCount ?? 0) -
      (internalMetrics?.summary.disputesClosedCount ?? 0),
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-6 space-y-6">
      {/* Header matching Insights.dc.html */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={t('admin.insights.backAria')}
            className="h-11 w-11 shrink-0 rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field flex items-center justify-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <h2 className="text-[26px] font-bold leading-tight text-gs-text tracking-tight truncate">
              {t('admin.insights.title')}
            </h2>
            <p className="text-xs text-gs-muted mt-0.5">{t('admin.insights.subtitle')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleRefreshInsights()}
          disabled={refreshing}
          aria-label={t('admin.insights.refreshAria')}
          className="h-11 w-11 shrink-0 rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field flex items-center justify-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60"
        >
          <RotateCw
            className={`w-5 h-5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {internalMetrics && (
        <p className="text-xs text-gs-muted tabular-nums">
          {t('admin.insights.weekRange', {
            week: internalMetrics.currentWeek.weekKey,
            start: internalMetrics.currentWeek.weekStartIso,
            end: internalMetrics.currentWeek.weekEndIso,
          })}
        </p>
      )}

      {/* System Health Details */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-gs-surface border border-gs-border flex items-center space-x-3">
          <div
            className={`p-2.5 rounded-xl shrink-0 ${
              dbStatus === 'healthy'
                ? 'bg-gs-success-bg text-gs-success-fg'
                : 'bg-gs-error-bg text-gs-error-fg'
            }`}
          >
            <Database className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gs-muted uppercase">
              {t('admin.insights.dataStorage')}
            </p>
            <p className="text-sm font-bold text-gs-text flex items-center space-x-1.5 tabular-nums">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  dbStatus === 'healthy' ? 'bg-gs-success-fg' : 'bg-gs-error-fg'
                }`}
              />
              <span>
                {dbStatus === 'healthy'
                  ? `${t('admin.today.statusHealthy')} (${dbLatency}ms)`
                  : t('admin.today.statusDegraded')}
              </span>
            </p>
            <p className="text-[11px] text-gs-muted">{t('admin.insights.storageCheckSub')}</p>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-gs-surface border border-gs-border flex items-center space-x-3">
          <div
            className={`p-2.5 rounded-xl shrink-0 ${
              authOk
                ? 'bg-gs-green-tint text-gs-green'
                : 'bg-gs-warning-bg text-gs-warning-fg'
            }`}
          >
            <Shield className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gs-muted uppercase">
              {t('admin.insights.accountSignIn')}
            </p>
            <p className="text-sm font-bold text-gs-text flex items-center space-x-1.5">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  authOk ? 'bg-gs-success-fg' : 'bg-gs-warning-fg'
                }`}
              />
              <span>
                {liveHealth?.authCheckStatus === 'verified'
                  ? t('admin.insights.authVerifiedToken')
                  : liveHealth?.authCheckStatus === 'unverified'
                    ? t('admin.insights.authUnverifiedSession')
                    : authOk
                      ? t('admin.insights.authOperational')
                      : t('admin.insights.authCheckNeeded')}
              </span>
            </p>
            <p className="text-[11px] text-gs-muted">{t('admin.insights.authCheckSub')}</p>
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-gs-surface border border-gs-border flex items-center space-x-3">
          <div
            className={`p-2.5 rounded-xl shrink-0 ${
              err24h > 0
                ? 'bg-gs-warning-bg text-gs-warning-fg'
                : 'bg-gs-field text-gs-text'
            }`}
          >
            <Clock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-gs-muted uppercase">
              {t('admin.insights.sessionErrors')}
            </p>
            <p className="text-sm font-bold text-gs-text tabular-nums">
              {t('admin.insights.sessionActive', {
                mins: Math.floor(sessionSec / 60),
                secs: sessionSec % 60,
              })}
            </p>
            <p className="text-[11px] text-gs-muted tabular-nums">
              {t('admin.insights.errorsSummary', { err24h, err7d })}
            </p>
          </div>
        </div>
      </div>

      {/* Families & Communities Counts */}
      {internalMetricsLoading && !internalMetrics ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          {[0, 1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="p-4 rounded-2xl border border-gs-border bg-gs-surface space-y-2 animate-pulse"
            >
              <div className="h-3 w-24 bg-gs-field rounded" />
              <div className="h-7 w-14 bg-gs-field rounded" />
              <div className="h-3 w-20 bg-gs-field rounded" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Families section */}
          <section className="space-y-3">
            <h3 className="text-[13px] font-bold tracking-[0.04em] uppercase text-gs-muted">
              {t('admin.insights.familiesHeading')}
            </h3>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 tabular-nums">
              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.metricActiveFamilies')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {internalMetrics?.currentWeek.activeFamiliesCount ?? 0}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.weekLabel', {
                    week: internalMetrics?.currentWeek.weekKey || '—',
                  })}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.metricReturningUsers')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {internalMetrics?.currentWeek.returningUsersCount ?? 0}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.allTimeCheckIns', {
                    count: internalMetrics?.summary.returningUsersCount ?? 0,
                  })}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.metricInvitedPerFamily')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {(internalMetrics?.currentWeek.relativesInvitedPerActiveFamily ?? 0).toFixed(1)}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.invitesThisWeek', {
                    count: internalMetrics?.currentWeek.invitationsSentCount ?? 0,
                  })}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.metricInvitationsAccepted')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-success-fg mt-1">
                  {internalMetrics?.currentWeek.invitationsAcceptedCount ?? 0}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.totalAccepted', {
                    count: internalMetrics?.summary.invitationsAcceptedCount ?? 0,
                  })}
                </p>
              </div>

              <div className="col-span-2 lg:col-span-1 p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.metricHomePlaceShare')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {internalMetrics?.homePlaceSharePercent ?? 0}%
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.usersOfTotal', {
                    count: internalMetrics?.summary.usersWithHomePlaceCount ?? 0,
                    total: internalMetrics?.summary.totalUsersCount ?? 0,
                  })}
                </p>
              </div>
            </div>
          </section>

          {/* Communities section */}
          <section className="space-y-3">
            <h3 className="text-[13px] font-bold tracking-[0.04em] uppercase text-gs-muted">
              {t('admin.insights.communitiesHeading')}
            </h3>

            <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5 tabular-nums">
              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.insights.formingActive')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {internalMetrics?.summary.communitiesFormingCount ?? 0} /{' '}
                  {internalMetrics?.summary.communitiesActiveCount ?? 0}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.communitiesTotal', {
                    count:
                      (internalMetrics?.summary.communitiesFormingCount ?? 0) +
                      (internalMetrics?.summary.communitiesActiveCount ?? 0),
                  })}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.metricStewardsAppointed')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {internalMetrics?.summary.stewardsAppointedCount ?? 0}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.countThisWeek', {
                    count: internalMetrics?.currentWeek.stewardsAppointedCount ?? 0,
                  })}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.metricJoinRequestsApproved')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {internalMetrics?.summary.joinRequestsApprovedCount ?? 0}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.countThisWeek', {
                    count: internalMetrics?.currentWeek.joinRequestsApprovedCount ?? 0,
                  })}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.metricDirectoryListings')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {internalMetrics?.summary.directoryListingsCount ?? 0}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.insights.listedThisWeek', {
                    count: internalMetrics?.currentWeek.directoryListingsCount ?? 0,
                  })}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.insights.disputesOpenedClosed')}</p>
                <p className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {internalMetrics?.summary.disputesOpenedCount ?? 0} /{' '}
                  {internalMetrics?.summary.disputesClosedCount ?? 0}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">{t('admin.insights.countsOnly')}</p>
              </div>

              <div className="p-3.5 rounded-2xl border border-gs-border bg-gs-surface">
                <p className="text-xs text-gs-muted">{t('admin.insights.currentlyOpen')}</p>
                <p
                  className={`text-[26px] font-bold leading-tight mt-1 ${
                    openDisputesCount > 0 ? 'text-gs-warning-fg' : 'text-gs-success-fg'
                  }`}
                >
                  {openDisputesCount}
                </p>
                <p className="text-xs text-gs-muted mt-0.5">
                  {openDisputesCount > 0
                    ? t('admin.insights.needsAttention')
                    : t('admin.insights.allResolved')}
                </p>
              </div>
            </div>
          </section>

          {/* Last 8 weeks — Families */}
          <section className="space-y-2.5">
            <h3 className="text-[13px] font-bold tracking-[0.04em] uppercase text-gs-muted">
              {t('admin.insights.last8Weeks')}
            </h3>

            {/* Stacked cards below 768px */}
            <div className="md:hidden space-y-2.5 tabular-nums">
              {(internalMetrics?.weeklyHistory || []).length === 0 ? (
                <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 text-xs text-gs-muted">
                  {t('admin.insights.noWeeklyActivity')}
                </div>
              ) : (
                (internalMetrics?.weeklyHistory || []).map((row) => (
                  <div
                    key={`mobile_fam_${row.id}`}
                    className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-[13px] font-bold text-gs-text">
                      <span>{row.weekKey}</span>
                      <span className="text-xs font-normal text-gs-muted">
                        {row.weekStartIso} – {row.weekEndIso}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-gs-muted">
                      <span>
                        {t('admin.insights.activeFamiliesShort')}{' '}
                        <strong className="text-gs-text">{row.activeFamiliesCount}</strong>
                      </span>
                      <span>
                        {t('admin.insights.returningShort')}{' '}
                        <strong className="text-gs-text">{row.returningUsersCount}</strong>
                      </span>
                      <span>
                        {t('admin.insights.acceptedShort')}{' '}
                        <strong className="text-gs-success-fg">
                          {row.invitationsAcceptedCount}
                        </strong>
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Table >= 768px */}
            <div className="hidden md:block overflow-x-auto border border-gs-border rounded-2xl bg-gs-surface">
              <table className="w-full text-left text-xs text-gs-text">
                <thead className="bg-gs-bg text-gs-muted font-semibold text-[11px] border-b border-gs-border">
                  <tr>
                    <th className="px-3.5 py-2.5">{t('admin.colWeek')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('admin.colActiveFamilies')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('admin.colReturningUsers')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('admin.colInvitedPerFamily')}</th>
                    <th className="px-3.5 py-2.5 text-right">
                      {t('admin.colInvitationsAccepted')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gs-border tabular-nums">
                  {(internalMetrics?.weeklyHistory || []).map((row) => (
                    <tr key={row.id} className="hover:bg-gs-bg/60 transition">
                      <td className="px-3.5 py-2.5 font-medium text-gs-text">
                        <span>{row.weekKey}</span>
                        <span className="ml-2 text-[11px] text-gs-muted">
                          ({row.weekStartIso} – {row.weekEndIso})
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-gs-text">
                        {row.activeFamiliesCount}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">{row.returningUsersCount}</td>
                      <td className="px-3.5 py-2.5 text-right">
                        {row.relativesInvitedPerActiveFamily.toFixed(1)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-gs-success-fg">
                        {row.invitationsAcceptedCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Last 8 weeks — Community counts */}
          <section className="space-y-2.5">
            <h3 className="text-[13px] font-bold tracking-[0.04em] uppercase text-gs-muted">
              {t('admin.weeklyCommunityTableTitle')}
            </h3>

            {/* Stacked cards below 768px */}
            <div className="md:hidden space-y-2.5 tabular-nums">
              {(internalMetrics?.weeklyHistory || []).length === 0 ? (
                <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 text-xs text-gs-muted">
                  {t('admin.insights.noWeeklyCommunityActivity')}
                </div>
              ) : (
                (internalMetrics?.weeklyHistory || []).map((row) => (
                  <div
                    key={`mobile_comm_${row.id}`}
                    className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2 border-b border-gs-border">
                      <span className="text-sm font-semibold text-gs-text">{row.weekKey}</span>
                      <span className="text-xs text-gs-muted">
                        {row.weekStartIso} – {row.weekEndIso}
                      </span>
                    </div>
                    <dl className="space-y-1.5 text-xs">
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-gs-muted">{t('admin.colStewardsAppointed')}</dt>
                        <dd className="font-semibold text-gs-text shrink-0">
                          {row.stewardsAppointedCount}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-gs-muted">{t('admin.colJoinRequestsApproved')}</dt>
                        <dd className="font-medium text-gs-text shrink-0">
                          {row.joinRequestsApprovedCount}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-gs-muted">{t('admin.colDirectoryListings')}</dt>
                        <dd className="font-medium text-gs-text shrink-0">
                          {row.directoryListingsCount}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-gs-muted">{t('admin.colDisputesOpened')}</dt>
                        <dd className="font-medium text-gs-warning-fg shrink-0">
                          {row.disputesOpenedCount}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-gs-muted">{t('admin.colDisputesClosed')}</dt>
                        <dd className="font-semibold text-gs-success-fg shrink-0">
                          {row.disputesClosedCount}
                        </dd>
                      </div>
                    </dl>
                  </div>
                ))
              )}
            </div>

            {/* Table >= 768px */}
            <div className="hidden md:block overflow-x-auto border border-gs-border rounded-2xl bg-gs-surface">
              <table className="w-full text-left text-xs text-gs-text">
                <thead className="bg-gs-bg text-gs-muted font-semibold text-[11px] border-b border-gs-border">
                  <tr>
                    <th className="px-3.5 py-2.5">{t('admin.colWeek')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('admin.colStewardsAppointed')}</th>
                    <th className="px-3.5 py-2.5 text-right">
                      {t('admin.colJoinRequestsApproved')}
                    </th>
                    <th className="px-3.5 py-2.5 text-right">{t('admin.colDirectoryListings')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('admin.colDisputesOpened')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('admin.colDisputesClosed')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gs-border tabular-nums">
                  {(internalMetrics?.weeklyHistory || []).map((row) => (
                    <tr key={`comm_${row.id}`} className="hover:bg-gs-bg/60 transition">
                      <td className="px-3.5 py-2.5 font-medium text-gs-text">
                        <span>{row.weekKey}</span>
                        <span className="ml-2 text-[11px] text-gs-muted">
                          ({row.weekStartIso} – {row.weekEndIso})
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-gs-text">
                        {row.stewardsAppointedCount}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">{row.joinRequestsApprovedCount}</td>
                      <td className="px-3.5 py-2.5 text-right">{row.directoryListingsCount}</td>
                      <td className="px-3.5 py-2.5 text-right text-gs-warning-fg">
                        {row.disputesOpenedCount}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold text-gs-success-fg">
                        {row.disputesClosedCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Members by Type & Resident-to-Extended Ratio per Community (No Names) */}
          <section className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-gs-text">{t('admin.ratioSectionTitle')}</h3>
                <p className="text-xs text-gs-muted mt-0.5">{t('admin.ratioSectionSubtitle')}</p>
                <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                  {t('admin.insights.ratioSummary', {
                    tracked: allRatioRows.length,
                    aboveMin: aboveMinRatioCount,
                    skewed: skewedRatioCount,
                  })}
                </p>
              </div>

              <div className="flex flex-wrap gap-2 shrink-0">
                {[
                  {
                    id: 'all' as const,
                    label: `${t('admin.ratioFilterAll')} (${allRatioRows.length})`,
                  },
                  {
                    id: 'above_min' as const,
                    label: `${t('admin.ratioFilterAboveMin')} (${aboveMinRatioCount})`,
                  },
                  {
                    id: 'skewed' as const,
                    label: `${t('admin.ratioFilterSkewed')} (${skewedRatioCount})`,
                  },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setRatioFilter(f.id)}
                    className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold transition tabular-nums ${
                      ratioFilter === f.id
                        ? 'bg-gs-green border-gs-green text-gs-surface'
                        : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-bg'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredRatioRows.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-4 text-xs text-gs-muted">
                {t('admin.ratioEmpty')}
              </div>
            ) : (
              <>
                <div className="md:hidden space-y-2.5 tabular-nums">
                  {filteredRatioRows.map((row) => (
                    <div
                      key={`mobile_ratio_${row.communityCode}`}
                      className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gs-border">
                        <span className="font-mono text-sm font-bold text-gs-text break-all">
                          {row.communityCode}
                        </span>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="rounded-md border border-gs-border bg-gs-surface px-2 py-0.5 text-[11px] font-semibold uppercase text-gs-text">
                            {row.communityKind}
                          </span>
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase ${
                              row.status === 'active'
                                ? 'bg-gs-success-bg border-gs-border text-gs-success-fg'
                                : 'bg-gs-warning-bg border-gs-border text-gs-warning-fg'
                            }`}
                          >
                            {row.status}
                          </span>
                        </div>
                      </div>

                      <dl className="space-y-1.5 text-xs">
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-gs-muted">{t('admin.colResidents')}</dt>
                          <dd className="font-semibold text-gs-text shrink-0">
                            {row.aboveMinGroupSize && row.residentCount !== null ? (
                              row.residentCount
                            ) : (
                              <span className="font-normal text-gs-muted">
                                {t('admin.ratioHiddenLabel')}
                              </span>
                            )}
                          </dd>
                        </div>
                        <div className="flex items-baseline justify-between gap-3">
                          <dt className="text-gs-muted">{t('admin.colExtendedMembers')}</dt>
                          <dd className="font-semibold text-gs-text shrink-0">
                            {row.aboveMinGroupSize && row.extendedCount !== null ? (
                              row.extendedCount
                            ) : (
                              <span className="font-normal text-gs-muted">
                                {t('admin.ratioHiddenLabel')}
                              </span>
                            )}
                          </dd>
                        </div>
                      </dl>

                      <div className="space-y-1.5 pt-1">
                        <p className="text-xs text-gs-muted">
                          {t('admin.colResidentExtendedRatio')}
                        </p>
                        {row.aboveMinGroupSize &&
                        row.residentSharePercent !== null &&
                        row.extendedSharePercent !== null ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                              <span className="font-bold text-gs-text">{row.ratioText}</span>
                              <span className="text-gs-muted">
                                {t('admin.insights.ratioShareText', {
                                  res: row.residentSharePercent,
                                  ext: row.extendedSharePercent,
                                })}
                              </span>
                            </div>
                            <div
                              className="h-2 w-full rounded bg-gs-green-tint overflow-hidden flex"
                              aria-label={t('admin.insights.ratioShareAria', {
                                res: row.residentSharePercent,
                                ext: row.extendedSharePercent,
                              })}
                            >
                              <div
                                className="h-full bg-gs-green"
                                style={{ width: `${row.residentSharePercent}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs text-gs-muted">
                            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {t('admin.insights.minPerType', { min: row.minGroupSize })}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-gs-border text-xs">
                        <span className="text-gs-muted">{t('admin.colSkewStatus')}</span>
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${
                            row.skewLevel === 'high_skew'
                              ? 'bg-gs-error-bg border-gs-border text-gs-error-fg'
                              : row.skewLevel === 'moderate_skew'
                                ? 'bg-gs-warning-bg border-gs-border text-gs-warning-fg'
                                : row.skewLevel === 'balanced'
                                  ? 'bg-gs-success-bg border-gs-border text-gs-success-fg'
                                  : 'bg-gs-surface border-gs-border text-gs-muted'
                          }`}
                        >
                          {row.skewLabel}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto border border-gs-border rounded-xl">
                  <table className="w-full text-left text-xs text-gs-text">
                    <thead className="bg-gs-bg text-gs-muted font-semibold text-[11px] border-b border-gs-border">
                      <tr>
                        <th className="px-3 py-2.5">{t('admin.colCommunityCode')}</th>
                        <th className="px-3 py-2.5">{t('admin.colTypeStatus')}</th>
                        <th className="px-3 py-2.5 text-right">{t('admin.colResidents')}</th>
                        <th className="px-3 py-2.5 text-right">
                          {t('admin.colExtendedMembers')}
                        </th>
                        <th className="px-3 py-2.5">{t('admin.colResidentExtendedRatio')}</th>
                        <th className="px-3 py-2.5">{t('admin.colSkewStatus')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gs-border tabular-nums">
                      {filteredRatioRows.map((row) => (
                        <tr key={row.communityCode} className="hover:bg-gs-bg/60 transition">
                          <td className="px-3 py-2.5 font-mono font-bold text-gs-text">
                            {row.communityCode}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="rounded-md border border-gs-border bg-gs-surface px-2 py-0.5 text-[10px] font-semibold uppercase text-gs-text">
                                {row.communityKind}
                              </span>
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                  row.status === 'active'
                                    ? 'bg-gs-success-bg border-gs-border text-gs-success-fg'
                                    : 'bg-gs-warning-bg border-gs-border text-gs-warning-fg'
                                }`}
                              >
                                {row.status}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-gs-text">
                            {row.aboveMinGroupSize && row.residentCount !== null ? (
                              row.residentCount
                            ) : (
                              <span className="text-[11px] font-normal text-gs-muted">
                                {t('admin.ratioHiddenLabel')}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-gs-text">
                            {row.aboveMinGroupSize && row.extendedCount !== null ? (
                              row.extendedCount
                            ) : (
                              <span className="text-[11px] font-normal text-gs-muted">
                                {t('admin.ratioHiddenLabel')}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 min-w-48">
                            {row.aboveMinGroupSize &&
                            row.residentSharePercent !== null &&
                            row.extendedSharePercent !== null ? (
                              <div className="space-y-1">
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="font-bold text-gs-text">{row.ratioText}</span>
                                  <span className="text-gs-muted">
                                    {t('admin.insights.ratioShareText', {
                                      res: row.residentSharePercent,
                                      ext: row.extendedSharePercent,
                                    })}
                                  </span>
                                </div>
                                <div
                                  className="h-2 w-full rounded bg-gs-green-tint overflow-hidden flex"
                                  aria-label={t('admin.insights.ratioShareAria', {
                                    res: row.residentSharePercent,
                                    ext: row.extendedSharePercent,
                                  })}
                                >
                                  <div
                                    className="h-full bg-gs-green"
                                    style={{ width: `${row.residentSharePercent}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-gs-muted">
                                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                                <span>
                                  {t('admin.insights.minPerType', { min: row.minGroupSize })}
                                </span>
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span
                              className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                                row.skewLevel === 'high_skew'
                                  ? 'bg-gs-error-bg border-gs-border text-gs-error-fg'
                                  : row.skewLevel === 'moderate_skew'
                                    ? 'bg-gs-warning-bg border-gs-border text-gs-warning-fg'
                                    : row.skewLevel === 'balanced'
                                      ? 'bg-gs-success-bg border-gs-border text-gs-success-fg'
                                      : 'bg-gs-bg border-gs-border text-gs-muted'
                              }`}
                            >
                              {row.skewLabel}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}

      {/* Platform Overview */}
      <section className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4">
        <h3 className="text-base font-bold text-gs-text">
          {t('admin.insights.platformOverview')}
        </h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.insights.registeredUsers')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.usersCount ?? metrics?.registeredUsers ?? 0}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">{t('admin.insights.activeUsers')}</p>
            <p className="text-2xl font-bold text-gs-success-fg mt-1">
              {metrics?.activeUsers || 0}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.insights.familiesFormed')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">{metrics?.familiesCount || 0}</p>
          </div>
          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.insights.relationships')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {metrics?.relationshipsCount || 0}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.insights.communitiesLabel')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.communitiesCount ?? metrics?.communitiesCount ?? 0}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">{t('admin.insights.uniquePlaces')}</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.placesCount ?? metrics?.placesCount ?? 0}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.insights.countriesRepresented')}
            </p>
            <p className="text-2xl font-bold text-gs-green mt-1">
              {metrics?.countriesRepresented || 0}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.insights.securityAuditLogs')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.adminLogsCount ?? logsFallbackCount}
            </p>
          </div>
        </div>
      </section>

      {/* Family tree health */}
      <section className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-4">
        <div>
          <h3 className="text-base font-bold text-gs-text">{t('admin.insights.familyTreeHealth')}</h3>
          <p className="text-xs text-gs-muted mt-0.5">
            {t('admin.insights.familyTreeHealthSub')}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
          <div className="p-3.5 rounded-xl bg-gs-green-tint border border-gs-border">
            <p className="text-xs text-gs-green font-medium">
              {t('admin.insights.activeFamilyTrees')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {metrics?.activeFamilyTreesCount || 0}
            </p>
            <p className="text-[11px] text-gs-green mt-1">
              {t('admin.insights.usersWithVisualTrees')}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.insights.avgTreeConnections')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {metrics?.averageFamilyTreeSize || 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.insights.relativesPerUserTree')}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-gs-warning-bg border border-gs-border">
            <p className="text-xs text-gs-warning-fg font-medium">
              {t('admin.insights.pendingInvitations')}
            </p>
            <p className="text-2xl font-bold text-gs-warning-fg mt-1">
              {metrics?.activeInvitationsCount || 0}
            </p>
            <p className="text-[11px] text-gs-warning-fg mt-1">
              {t('admin.insights.unexpiredInvitations')}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-gs-success-bg border border-gs-border">
            <p className="text-xs text-gs-success-fg font-medium">
              {t('admin.insights.acceptedInvitations')}
            </p>
            <p className="text-2xl font-bold text-gs-success-fg mt-1">
              {metrics?.claimedInvitationsCount || 0}
            </p>
            <p className="text-[11px] text-gs-success-fg mt-1">
              {t('admin.insights.linkedRelativeAccounts')}
            </p>
          </div>
        </div>
      </section>

      {/* Extended Count-Only Platform Metrics & PII-Free System Error Log */}
      <AdminExtendedMetricsSection
        internalMetrics={internalMetrics}
        topLevelCounts={topLevelCounts}
        recentErrors={liveHealth?.recentErrors ?? []}
        errorCount24h={liveHealth?.recentErrorCount24h ?? 0}
        errorCount7d={liveHealth?.recentErrorCount7d ?? 0}
        onRefresh={handleRefreshInsights}
      />
    </div>
  );
};
