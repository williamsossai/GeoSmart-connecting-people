import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Flag,
  Plus,
  RotateCw,
  Shield,
  Tag,
  UserPlus,
} from 'lucide-react';
import type { InternalMetricsOverview, SystemErrorRecord } from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

export type AdminSourceStatus = 'loading' | 'ok' | 'error';

export interface AdminLiveHealth {
  database: 'healthy' | 'degraded' | 'error';
  dbLatencyMs: number;
  authService: 'healthy' | 'degraded';
  authCheckStatus: 'verified' | 'unverified' | 'error';
  sessionDurationSeconds: number;
  recentErrorCount24h: number;
  recentErrorCount7d: number;
  recentErrors: SystemErrorRecord[];
  timestamp: string;
}

export interface AdminTopLevelCounts {
  usersCount: number;
  communitiesCount: number;
  placesCount: number;
  publicOpportunitiesCount: number;
  discoverableProfilesCount: number;
  invitationsCount: number;
  adminLogsCount: number;
  openModerationReportsCount: number;
}

export interface AttentionHomeProps {
  lastUpdatedAt: Date | null;
  refreshing: boolean;
  onRefresh: () => void;
  liveHealth: AdminLiveHealth | null;
  fallbackHealth: { database?: string; dbLatencyMs?: number; serverUptimeSeconds?: number } | null;
  topLevelCounts: AdminTopLevelCounts | null;
  fallbackRegisteredUsers?: number;
  internalMetrics: InternalMetricsOverview | null;
  pendingStewardRequestsCount: number;
  pendingTraitsCount: number;
  healthStatus: AdminSourceStatus;
  countsStatus: AdminSourceStatus;
  metricsStatus: AdminSourceStatus;
  stewardsStatus: AdminSourceStatus;
  traitsStatus: AdminSourceStatus;
  onRetryHealth: () => void;
  onRetryCounts: () => void;
  onRetryMetrics: () => void;
  onRetryStewards: () => void;
  onRetryTraits: () => void;
  onOpenStewards: () => void;
  onOpenApprovals: () => void;
  onOpenTraits: () => void;
  onOpenOversight: () => void;
  onOpenSystemErrors: () => void;
  onQuickCreateCommunity: () => void;
  onQuickInviteSteward: () => void;
  onOpenInsights: () => void;
}

type ExpandedHealthPill = 'storage' | 'signin' | 'errors' | null;

function formatApprovalsBreakdown(
  reports: number,
  placeFacts: number,
  resources: number,
  fallback: string,
): string {
  const parts: string[] = [];
  if (reports > 0) parts.push(`${reports} ${reports === 1 ? 'report' : 'reports'}`);
  if (placeFacts > 0) {
    parts.push(`${placeFacts} ${placeFacts === 1 ? 'place fact' : 'place facts'}`);
  }
  if (resources > 0) parts.push(`${resources} ${resources === 1 ? 'resource' : 'resources'}`);
  if (parts.length === 0) return fallback;
  return parts.join(' · ');
}

export const AttentionHome: React.FC<AttentionHomeProps> = ({
  lastUpdatedAt,
  refreshing,
  onRefresh,
  liveHealth,
  fallbackHealth,
  topLevelCounts,
  fallbackRegisteredUsers,
  internalMetrics,
  pendingStewardRequestsCount,
  pendingTraitsCount,
  healthStatus,
  countsStatus,
  metricsStatus,
  stewardsStatus,
  traitsStatus,
  onRetryHealth,
  onRetryCounts,
  onRetryMetrics,
  onRetryStewards,
  onRetryTraits,
  onOpenStewards,
  onOpenApprovals,
  onOpenTraits,
  onOpenOversight,
  onOpenSystemErrors,
  onQuickCreateCommunity,
  onQuickInviteSteward,
  onOpenInsights,
}) => {
  const { t } = useTranslation();
  const [expandedHealth, setExpandedHealth] = useState<ExpandedHealthPill>(null);

  const openReports = topLevelCounts?.openModerationReportsCount ?? 0;
  const pendingPlaceFacts = internalMetrics?.summary.placeFactsPendingCount ?? 0;
  const pendingResources = internalMetrics?.summary.communityResourcesPendingCount ?? 0;
  const approvalsTotal = openReports + pendingPlaceFacts + pendingResources;

  const openDisputesCount = Math.max(
    0,
    (internalMetrics?.summary.disputesOpenedCount ?? 0) -
      (internalMetrics?.summary.disputesClosedCount ?? 0),
  );
  const errorCount24h = liveHealth?.recentErrorCount24h ?? 0;
  const errorCount7d = liveHealth?.recentErrorCount7d ?? 0;

  const isAttentionInitialLoading =
    healthStatus === 'loading' &&
    countsStatus === 'loading' &&
    metricsStatus === 'loading' &&
    stewardsStatus === 'loading' &&
    traitsStatus === 'loading';

  const approvalsError = countsStatus === 'error' || metricsStatus === 'error';
  const approvalsReady = countsStatus === 'ok' && metricsStatus === 'ok';

  interface AttentionCardItem {
    id: string;
    title: string;
    subtitle: string;
    count: number;
    tone: 'error' | 'warning' | 'green';
    icon: 'alert' | 'shield' | 'flag' | 'tag';
    onClick: () => void;
  }

  // Ordered most urgent first: system errors -> open disputes -> steward requests -> approvals & reports -> trait suggestions
  const attentionCards: AttentionCardItem[] = [];

  if (healthStatus === 'ok' && errorCount24h > 0) {
    attentionCards.push({
      id: 'system_errors',
      title: t('admin.today.card.systemErrors'),
      subtitle: t('admin.today.card.systemErrorsSub'),
      count: errorCount24h,
      tone: 'error',
      icon: 'alert',
      onClick: onOpenSystemErrors,
    });
  }

  if (metricsStatus === 'ok' && openDisputesCount > 0) {
    attentionCards.push({
      id: 'open_disputes',
      title: t('admin.today.card.openDisputes'),
      subtitle: t('admin.today.card.openDisputesSub'),
      count: openDisputesCount,
      tone: 'error',
      icon: 'alert',
      onClick: onOpenOversight,
    });
  }

  if (stewardsStatus === 'ok' && pendingStewardRequestsCount > 0) {
    attentionCards.push({
      id: 'steward_requests',
      title: t('admin.today.card.stewardRequests'),
      subtitle: t('admin.today.card.stewardRequestsSub'),
      count: pendingStewardRequestsCount,
      tone: 'warning',
      icon: 'shield',
      onClick: onOpenStewards,
    });
  }

  if (approvalsReady && approvalsTotal > 0) {
    attentionCards.push({
      id: 'approvals_reports',
      title: t('admin.today.card.approvalsReports'),
      subtitle: formatApprovalsBreakdown(
        openReports,
        pendingPlaceFacts,
        pendingResources,
        t('admin.today.card.approvalsWaiting'),
      ),
      count: approvalsTotal,
      tone: 'warning',
      icon: 'flag',
      onClick: onOpenApprovals,
    });
  }

  if (traitsStatus === 'ok' && pendingTraitsCount > 0) {
    attentionCards.push({
      id: 'trait_suggestions',
      title: t('admin.today.card.traitSuggestions'),
      subtitle: t('admin.today.card.traitSuggestionsSub'),
      count: pendingTraitsCount,
      tone: 'green',
      icon: 'tag',
      onClick: onOpenTraits,
    });
  }

  interface FailedSourceCard {
    id: string;
    title: string;
    onRetry: () => void;
  }

  const failedSourceCards: FailedSourceCard[] = [];
  if (healthStatus === 'error') {
    failedSourceCards.push({
      id: 'err_health',
      title: t('admin.today.card.systemErrors'),
      onRetry: onRetryHealth,
    });
  }
  if (stewardsStatus === 'error') {
    failedSourceCards.push({
      id: 'err_stewards',
      title: t('admin.today.card.stewardRequests'),
      onRetry: onRetryStewards,
    });
  }
  if (approvalsError) {
    failedSourceCards.push({
      id: 'err_approvals',
      title: t('admin.today.card.approvalsReports'),
      onRetry: () => {
        if (countsStatus === 'error') onRetryCounts();
        if (metricsStatus === 'error') onRetryMetrics();
      },
    });
  }
  if (traitsStatus === 'error') {
    failedSourceCards.push({
      id: 'err_traits',
      title: t('admin.today.card.traitSuggestions'),
      onRetry: onRetryTraits,
    });
  }
  if (metricsStatus === 'error') {
    failedSourceCards.push({
      id: 'err_disputes',
      title: t('admin.today.card.openDisputes'),
      onRetry: onRetryMetrics,
    });
  }

  const anyAttentionStillLoading =
    healthStatus === 'loading' ||
    countsStatus === 'loading' ||
    metricsStatus === 'loading' ||
    stewardsStatus === 'loading' ||
    traitsStatus === 'loading';

  const showAllClear =
    !anyAttentionStillLoading &&
    failedSourceCards.length === 0 &&
    attentionCards.length === 0;

  // Health strip values
  const dbStatus = liveHealth?.database ?? fallbackHealth?.database ?? 'healthy';
  const dbHealthy = dbStatus === 'healthy';
  const dbLatency = liveHealth?.dbLatencyMs ?? fallbackHealth?.dbLatencyMs ?? 0;

  const authOk = (liveHealth?.authService ?? 'healthy') === 'healthy';
  const authCheckStatus = liveHealth?.authCheckStatus ?? (authOk ? 'verified' : 'unverified');
  const authPillLabel =
    authCheckStatus === 'verified'
      ? t('admin.today.statusVerified')
      : authCheckStatus === 'unverified'
        ? t('admin.today.statusUnverified')
        : t('admin.today.statusCheck');
  const sessionSec = liveHealth?.sessionDurationSeconds ?? fallbackHealth?.serverUptimeSeconds ?? 0;

  const errorsHealthy = errorCount24h === 0;

  // Weekly at-a-glance values
  const registeredUsersCount =
    topLevelCounts?.usersCount ??
    fallbackRegisteredUsers ??
    internalMetrics?.summary.totalUsersCount ??
    0;
  const activeFamiliesThisWeek = internalMetrics?.currentWeek.activeFamiliesCount ?? 0;
  const invitationsAcceptedThisWeek = internalMetrics?.currentWeek.invitationsAcceptedCount ?? 0;
  const communitiesActiveCount = internalMetrics?.summary.communitiesActiveCount ?? 0;
  const communitiesFormingCount = internalMetrics?.summary.communitiesFormingCount ?? 0;

  const weeklyHistory = internalMetrics?.weeklyHistory || [];
  const currentWeek = internalMetrics?.currentWeek ?? weeklyHistory[0] ?? null;
  const previousWeek =
    (currentWeek
      ? weeklyHistory.find((w) => w.weekKey !== currentWeek.weekKey)
      : weeklyHistory[1]) ?? null;

  const hasPreviousWeekRecord = Boolean(
    previousWeek &&
      (Date.parse(previousWeek.updatedAt || '') > 0 ||
        previousWeek.activeFamiliesCount > 0 ||
        previousWeek.returningUsersCount > 0 ||
        previousWeek.invitationsSentCount > 0 ||
        previousWeek.invitationsAcceptedCount > 0 ||
        previousWeek.stewardsAppointedCount > 0 ||
        previousWeek.joinRequestsApprovedCount > 0 ||
        previousWeek.directoryListingsCount > 0 ||
        previousWeek.disputesOpenedCount > 0 ||
        previousWeek.disputesClosedCount > 0 ||
        previousWeek.storiesCount > 0 ||
        previousWeek.wallPostsCount > 0 ||
        previousWeek.familyEventsCount > 0 ||
        previousWeek.connectionsActiveCount > 0 ||
        previousWeek.conversationsCount > 0 ||
        previousWeek.placeFactsSubmittedCount > 0 ||
        previousWeek.communityNoticesCount > 0 ||
        previousWeek.dataExportsCount > 0 ||
        previousWeek.accountDeletionsCount > 0),
  );

  const formatDelta = (current: number, previous: number) => {
    const diff = current - previous;
    if (diff > 0) {
      return { text: t('admin.today.vsLastWeekPlus', { diff }), toneClass: 'text-gs-success-fg' };
    }
    if (diff < 0) {
      return { text: t('admin.today.vsLastWeekMinus', { diff }), toneClass: 'text-gs-warning-fg' };
    }
    return { text: t('admin.today.sameAsLastWeek'), toneClass: 'text-gs-muted' };
  };

  const activeFamiliesDelta =
    hasPreviousWeekRecord && previousWeek
      ? formatDelta(activeFamiliesThisWeek, previousWeek.activeFamiliesCount)
      : null;
  const invitationsDelta =
    hasPreviousWeekRecord && previousWeek
      ? formatDelta(invitationsAcceptedThisWeek, previousWeek.invitationsAcceptedCount)
      : null;

  const updatedLabel = lastUpdatedAt
    ? t('admin.today.updatedAt', {
        time: lastUpdatedAt.toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      })
    : t('admin.today.updating');

  const renderAttentionIcon = (icon: AttentionCardItem['icon']) => {
    switch (icon) {
      case 'shield':
        return <Shield className="w-5 h-5" aria-hidden="true" />;
      case 'flag':
        return <Flag className="w-5 h-5" aria-hidden="true" />;
      case 'tag':
        return <Tag className="w-5 h-5" aria-hidden="true" />;
      default:
        return <AlertTriangle className="w-5 h-5" aria-hidden="true" />;
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-5 pb-6 space-y-5">
      {/* 1. Title "Today", last-updated time & circular refresh icon button */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[26px] font-bold leading-tight text-gs-text tracking-tight">
            {t('admin.today.title')}
          </h2>
          <p className="mt-0.5 text-xs text-gs-muted tabular-nums">{updatedLabel}</p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label={t('admin.today.refreshAria')}
          className="h-11 w-11 shrink-0 rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field flex items-center justify-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-60"
        >
          <RotateCw
            className={`w-5 h-5 ${refreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* 2. Needs your attention */}
      <section aria-labelledby="admin-needs-attention-heading" className="space-y-2.5">
        <h3
          id="admin-needs-attention-heading"
          className="text-[13px] font-bold tracking-[0.04em] uppercase text-gs-muted"
        >
          {t('admin.today.needsAttention')}
        </h3>

        {isAttentionInitialLoading ? (
          <div className="space-y-2.5" aria-label={t('admin.today.loadingAttention')}>
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="min-h-[68px] rounded-2xl border border-gs-border bg-gs-surface p-3.5 flex items-center gap-3 animate-pulse"
              >
                <div className="w-10 h-10 rounded-xl bg-gs-field shrink-0" />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="h-3.5 w-36 rounded bg-gs-field" />
                  <div className="h-3 w-48 rounded bg-gs-field" />
                </div>
                <div className="h-6 w-8 rounded bg-gs-field shrink-0" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            {attentionCards.map((card) => {
              const iconBgClass =
                card.tone === 'error'
                  ? 'bg-gs-error-bg text-gs-error-fg'
                  : card.tone === 'warning'
                    ? 'bg-gs-warning-bg text-gs-warning-fg'
                    : 'bg-gs-green-tint text-gs-green';
              const countToneClass =
                card.tone === 'error'
                  ? 'text-gs-error-fg'
                  : card.tone === 'warning'
                    ? 'text-gs-warning-fg'
                    : 'text-gs-green';

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={card.onClick}
                  className="w-full min-h-[68px] rounded-2xl border border-gs-border bg-gs-surface hover:bg-gs-field/50 px-3.5 py-3 text-left flex items-center gap-3 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <div
                    className={`w-10 h-10 rounded-xl shrink-0 flex items-center justify-center ${iconBgClass}`}
                  >
                    {renderAttentionIcon(card.icon)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-gs-text truncate">{card.title}</div>
                    <div className="text-xs text-gs-muted truncate">{card.subtitle}</div>
                  </div>
                  <div className={`text-[22px] font-bold tabular-nums shrink-0 ${countToneClass}`}>
                    {card.count}
                  </div>
                  <ChevronRight
                    className="w-[18px] h-[18px] text-gs-muted shrink-0"
                    aria-hidden="true"
                  />
                </button>
              );
            })}

            {failedSourceCards.map((failed) => (
              <div
                key={failed.id}
                role="alert"
                className="min-h-[68px] rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-gs-error-bg text-gs-error-fg shrink-0 flex items-center justify-center">
                    <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gs-text truncate">{failed.title}</p>
                    <p className="text-xs text-gs-error-fg">{t('admin.today.couldNotLoad')}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={failed.onRetry}
                  className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-bg hover:bg-gs-field text-xs font-semibold text-gs-text shrink-0 transition"
                >
                  {t('admin.today.retry')}
                </button>
              </div>
            ))}

            {showAllClear && (
              <div className="min-h-[68px] rounded-2xl border border-gs-border bg-gs-surface px-4 py-3.5 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gs-success-bg text-gs-success-fg shrink-0 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-gs-text">{t('admin.today.allClearTitle')}</p>
                  <p className="text-xs text-gs-muted">{t('admin.today.allClearBody')}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 3. Health strip: 3 compact pills in one row */}
      <section aria-label={t('admin.today.healthAria')} className="space-y-2">
        {healthStatus === 'loading' && !liveHealth ? (
          <div className="grid grid-cols-3 gap-2">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="min-h-11 rounded-[14px] bg-gs-field/80 p-2.5 animate-pulse space-y-1.5"
              >
                <div className="h-2.5 w-16 rounded bg-gs-border" />
                <div className="h-3 w-12 rounded bg-gs-border" />
              </div>
            ))}
          </div>
        ) : healthStatus === 'error' && !liveHealth ? (
          <div
            role="alert"
            className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-2.5 flex items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-gs-text">{t('admin.today.healthTitle')}</p>
              <p className="text-xs text-gs-error-fg">{t('admin.today.couldNotLoad')}</p>
            </div>
            <button
              type="button"
              onClick={onRetryHealth}
              className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-bg hover:bg-gs-field text-xs font-semibold text-gs-text shrink-0"
            >
              {t('admin.today.retry')}
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                aria-expanded={expandedHealth === 'storage'}
                onClick={() =>
                  setExpandedHealth((prev) => (prev === 'storage' ? null : 'storage'))
                }
                className={`min-h-11 rounded-[14px] px-2.5 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                  dbHealthy
                    ? 'bg-gs-success-bg text-gs-success-fg'
                    : 'bg-gs-warning-bg text-gs-warning-fg'
                } ${expandedHealth === 'storage' ? 'ring-2 ring-gs-green/50' : ''}`}
              >
                <div className="text-[11px] font-semibold truncate">
                  {t('admin.today.healthStorage')}
                </div>
                <div className="text-xs font-bold flex items-center gap-1 mt-0.5 truncate">
                  <span aria-hidden="true">●</span>
                  <span className="truncate">
                    {dbHealthy ? t('admin.today.statusHealthy') : t('admin.today.statusDegraded')}
                  </span>
                </div>
              </button>

              <button
                type="button"
                aria-expanded={expandedHealth === 'signin'}
                onClick={() =>
                  setExpandedHealth((prev) => (prev === 'signin' ? null : 'signin'))
                }
                className={`min-h-11 rounded-[14px] px-2.5 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                  authOk && authCheckStatus === 'verified'
                    ? 'bg-gs-success-bg text-gs-success-fg'
                    : 'bg-gs-warning-bg text-gs-warning-fg'
                } ${expandedHealth === 'signin' ? 'ring-2 ring-gs-green/50' : ''}`}
              >
                <div className="text-[11px] font-semibold truncate">
                  {t('admin.today.healthSignIn')}
                </div>
                <div className="text-xs font-bold flex items-center gap-1 mt-0.5 truncate">
                  <span aria-hidden="true">●</span>
                  <span className="truncate">{authPillLabel}</span>
                </div>
              </button>

              <button
                type="button"
                aria-expanded={expandedHealth === 'errors'}
                onClick={() =>
                  setExpandedHealth((prev) => (prev === 'errors' ? null : 'errors'))
                }
                className={`min-h-11 rounded-[14px] px-2.5 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                  errorsHealthy
                    ? 'bg-gs-success-bg text-gs-success-fg'
                    : 'bg-gs-warning-bg text-gs-warning-fg'
                } ${expandedHealth === 'errors' ? 'ring-2 ring-gs-green/50' : ''}`}
              >
                <div className="text-[11px] font-semibold truncate">
                  {t('admin.today.healthErrors24h')}
                </div>
                <div className="text-xs font-bold flex items-center gap-1 mt-0.5 tabular-nums truncate">
                  <span aria-hidden="true">●</span>
                  <span>{errorCount24h}</span>
                </div>
              </button>
            </div>

            {expandedHealth && (
              <div className="rounded-xl border border-gs-border bg-gs-surface px-3.5 py-2.5 text-xs text-gs-muted flex flex-wrap items-center justify-between gap-2 tabular-nums">
                {expandedHealth === 'storage' && (
                  <span>
                    Firestore round-trip check:{' '}
                    <strong className="text-gs-text">
                      {dbHealthy ? t('admin.today.statusHealthy') : t('admin.today.statusDegraded')}{' '}
                      ({dbLatency}ms latency)
                    </strong>
                  </span>
                )}
                {expandedHealth === 'signin' && (
                  <span>
                    ID token check:{' '}
                    <strong className="text-gs-text">
                      {authCheckStatus === 'verified'
                        ? 'Verified token'
                        : authCheckStatus === 'unverified'
                          ? 'Unverified session'
                          : 'Check needed'}
                    </strong>{' '}
                    · Session {Math.floor(sessionSec / 60)}m {sessionSec % 60}s
                  </span>
                )}
                {expandedHealth === 'errors' && (
                  <>
                    <span>
                      <strong className="text-gs-text">{errorCount24h}</strong> in last 24h ·{' '}
                      <strong className="text-gs-text">{errorCount7d}</strong> in last 7 days
                    </span>
                    {(errorCount24h > 0 || errorCount7d > 0) && (
                      <button
                        type="button"
                        onClick={onOpenSystemErrors}
                        className="min-h-11 min-w-11 px-3 inline-flex items-center justify-center rounded-full text-xs font-semibold text-gs-green hover:bg-gs-green-tint/60 transition"
                      >
                        {t('admin.today.viewErrorLog')}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {/* 4. This week at a glance (2 x 2 grid of number tiles) */}
      <section aria-labelledby="admin-this-week-heading" className="space-y-2.5">
        <h3
          id="admin-this-week-heading"
          className="text-[13px] font-bold tracking-[0.04em] uppercase text-gs-muted"
        >
          {t('admin.today.thisWeekHeading')}
        </h3>

        {metricsStatus === 'loading' &&
        countsStatus === 'loading' &&
        !internalMetrics &&
        !topLevelCounts ? (
          <div className="grid grid-cols-2 gap-2.5">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 animate-pulse space-y-2"
              >
                <div className="h-3 w-24 rounded bg-gs-field" />
                <div className="h-7 w-14 rounded bg-gs-field" />
                <div className="h-3 w-20 rounded bg-gs-field" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            {/* Tile 1: Registered users */}
            {countsStatus === 'error' && metricsStatus === 'error' ? (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2">
                <div className="text-xs text-gs-muted">{t('admin.today.registeredUsers')}</div>
                <div className="text-xs text-gs-error-fg">{t('admin.today.couldNotLoad')}</div>
                <button
                  type="button"
                  onClick={onRetryCounts}
                  className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text"
                >
                  {t('admin.today.retry')}
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
                <div className="text-xs text-gs-muted">{t('admin.today.registeredUsers')}</div>
                <div className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {registeredUsersCount}
                </div>
                <div className="text-xs text-gs-muted mt-0.5">
                  {t('admin.today.totalAccounts')}
                </div>
              </div>
            )}

            {/* Tile 2: Active families this week */}
            {metricsStatus === 'error' ? (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2">
                <div className="text-xs text-gs-muted">{t('admin.today.activeFamilies')}</div>
                <div className="text-xs text-gs-error-fg">{t('admin.today.couldNotLoad')}</div>
                <button
                  type="button"
                  onClick={onRetryMetrics}
                  className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text"
                >
                  {t('admin.today.retry')}
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
                <div className="text-xs text-gs-muted">{t('admin.today.activeFamilies')}</div>
                <div className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {activeFamiliesThisWeek}
                </div>
                {activeFamiliesDelta ? (
                  <div className={`text-xs mt-0.5 ${activeFamiliesDelta.toneClass}`}>
                    {activeFamiliesDelta.text}
                  </div>
                ) : (
                  <div className="text-xs text-gs-muted mt-0.5">{t('admin.today.thisWeek')}</div>
                )}
              </div>
            )}

            {/* Tile 3: Invitations accepted this week */}
            {metricsStatus === 'error' ? (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2">
                <div className="text-xs text-gs-muted">{t('admin.today.invitationsAccepted')}</div>
                <div className="text-xs text-gs-error-fg">{t('admin.today.couldNotLoad')}</div>
                <button
                  type="button"
                  onClick={onRetryMetrics}
                  className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text"
                >
                  {t('admin.today.retry')}
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
                <div className="text-xs text-gs-muted">{t('admin.today.invitationsAccepted')}</div>
                <div className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {invitationsAcceptedThisWeek}
                </div>
                {invitationsDelta ? (
                  <div className={`text-xs mt-0.5 ${invitationsDelta.toneClass}`}>
                    {invitationsDelta.text}
                  </div>
                ) : (
                  <div className="text-xs text-gs-muted mt-0.5">{t('admin.today.thisWeek')}</div>
                )}
              </div>
            )}

            {/* Tile 4: Communities (active and forming) */}
            {metricsStatus === 'error' ? (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2">
                <div className="text-xs text-gs-muted">
                  {t('admin.today.communitiesActiveForming')}
                </div>
                <div className="text-xs text-gs-error-fg">{t('admin.today.couldNotLoad')}</div>
                <button
                  type="button"
                  onClick={onRetryMetrics}
                  className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-bg text-xs font-semibold text-gs-text"
                >
                  {t('admin.today.retry')}
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5">
                <div className="text-xs text-gs-muted">
                  {t('admin.today.communitiesActiveForming')}
                </div>
                <div className="text-[26px] font-bold leading-tight text-gs-text mt-1">
                  {communitiesActiveCount} / {communitiesFormingCount}
                </div>
                <div className="text-xs text-gs-muted mt-0.5">
                  {t('admin.today.totalCount', {
                    count: communitiesActiveCount + communitiesFormingCount,
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5. Quick actions */}
      <div className="flex flex-wrap gap-2.5 pt-1">
        <button
          type="button"
          onClick={onQuickCreateCommunity}
          className="min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-[13px] font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <Plus className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span>{t('admin.today.createCommunity')}</span>
        </button>
        <button
          type="button"
          onClick={onQuickInviteSteward}
          className="min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-[13px] font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <UserPlus className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span>{t('admin.today.inviteSteward')}</span>
        </button>
      </div>

      {/* 6. See all insights */}
      <div>
        <button
          type="button"
          onClick={onOpenInsights}
          className="w-full min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-[13px] font-bold text-gs-green flex items-center justify-center transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          {t('admin.today.seeAllInsights')}
        </button>
      </div>
    </div>
  );
};
