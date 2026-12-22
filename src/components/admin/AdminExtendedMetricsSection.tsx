import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, Trash2 } from 'lucide-react';
import type { InternalMetricsOverview, SystemErrorRecord } from '../../types.ts';
import { adminClearSystemErrorsFs } from '../../lib/admin-repo.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

interface AdminExtendedMetricsSectionProps {
  internalMetrics: InternalMetricsOverview | null;
  topLevelCounts: {
    usersCount: number;
    communitiesCount: number;
    placesCount: number;
    publicOpportunitiesCount: number;
    discoverableProfilesCount: number;
    invitationsCount: number;
    adminLogsCount: number;
    openModerationReportsCount: number;
  } | null;
  recentErrors: SystemErrorRecord[];
  errorCount24h: number;
  errorCount7d: number;
  onRefresh: () => Promise<void> | void;
}

export const AdminExtendedMetricsSection: React.FC<AdminExtendedMetricsSectionProps> = ({
  internalMetrics,
  topLevelCounts,
  recentErrors,
  errorCount24h,
  errorCount7d,
  onRefresh,
}) => {
  const { t } = useTranslation();
  const [clearingErrors, setClearingErrors] = useState(false);
  const [errorStatusMsg, setErrorStatusMsg] = useState<string | null>(null);

  const s = internalMetrics?.summary;
  const w = internalMetrics?.currentWeek;

  const handleClearErrors = async () => {
    setClearingErrors(true);
    setErrorStatusMsg(null);
    try {
      const removed = await adminClearSystemErrorsFs();
      setErrorStatusMsg(
        t(removed === 1 ? 'admin.extended.clearedSingular' : 'admin.extended.clearedPlural', {
          count: removed,
        }),
      );
      await onRefresh();
    } catch {
      setErrorStatusMsg(t('admin.extended.clearError'));
    } finally {
      setClearingErrors(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Places, Opportunities & Community Engagement (Counts Only) */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-5">
        <div className="border-b border-gs-border pb-3">
          <h2 className="text-base font-bold text-gs-text">{t('admin.extended.placesTitle')}</h2>
          <p className="text-xs text-gs-muted mt-0.5">{t('admin.extended.placesSubtitle')}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 tabular-nums">
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">{t('admin.extended.publicPlaces')}</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.placesCount ?? s?.placesCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.extended.placesFactsSub', {
                approved: s?.placeFactsApprovedCount ?? 0,
                pending: s?.placeFactsPendingCount ?? 0,
              })}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.extended.resourcesOpportunities')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.publicOpportunitiesCount ?? s?.publicOpportunitiesCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.extended.resourcesSub', {
                pending: s?.communityResourcesPendingCount ?? 0,
                enquiries: s?.opportunityEnquiriesCount ?? 0,
              })}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">{t('admin.extended.noticesPolls')}</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {s?.communityNoticesCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.extended.noticesSub', {
                notices: w?.communityNoticesCount ?? 0,
                polls: s?.communityPollsOpenCount ?? 0,
              })}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.extended.openSafetyReports')}
            </p>
            <p
              className={`text-2xl font-bold mt-1 ${
                (topLevelCounts?.openModerationReportsCount ?? 0) > 0
                  ? 'text-gs-warning-fg'
                  : 'text-gs-success-fg'
              }`}
            >
              {topLevelCounts?.openModerationReportsCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.extended.openSafetyReportsSub')}
            </p>
          </div>
        </div>
      </div>

      {/* Family, Connections, Messaging & Privacy Actions (Strictly Counts Only — Zero Content) */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-5">
        <div className="border-b border-gs-border pb-3">
          <h2 className="text-base font-bold text-gs-text">{t('admin.extended.familyTitle')}</h2>
          <p className="text-xs text-gs-muted mt-0.5">{t('admin.extended.familySubtitle')}</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 tabular-nums">
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.extended.storiesPrompts')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">{s?.storiesCount ?? 0}</p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.extended.storiesSub', {
                week: w?.storiesCount ?? 0,
                shared: s?.sharedStoriesCount ?? 0,
              })}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.extended.wallPostsEvents')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {(s?.wallPostsCount ?? 0) + (s?.familyEventsCount ?? 0)}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.extended.wallPostsEventsSub', {
                posts: s?.wallPostsCount ?? 0,
                events: s?.familyEventsCount ?? 0,
              })}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.extended.groupsChildren')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {s?.familyGroupsCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.extended.groupsChildrenSub', {
                children: s?.childProfilesCount ?? 0,
                handovers: s?.childHandoversCount ?? 0,
              })}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.extended.connectionsDiscovery')}
            </p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.discoverableProfilesCount ?? s?.discoverableProfilesCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {t('admin.extended.connectionsSub', {
                connections: s?.connectionsActiveCount ?? 0,
                chats: s?.conversationsCount ?? 0,
              })}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 tabular-nums pt-1">
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">{t('admin.extended.dataExports')}</p>
            <p className="text-xl font-bold text-gs-text mt-1">{s?.dataExportsCount ?? 0}</p>
            <p className="text-[11px] text-gs-muted mt-0.5">
              {t('admin.extended.thisWeekCount', { count: w?.dataExportsCount ?? 0 })}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.extended.consentRevocations')}
            </p>
            <p className="text-xl font-bold text-gs-text mt-1">
              {s?.consentRevocationsCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-0.5">
              {t('admin.extended.allTimeRevoked')}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">
              {t('admin.extended.accountDeletions')}
            </p>
            <p className="text-xl font-bold text-gs-text mt-1">{s?.accountDeletionsCount ?? 0}</p>
            <p className="text-[11px] text-gs-muted mt-0.5">
              {t('admin.extended.thisWeekCount', { count: w?.accountDeletionsCount ?? 0 })}
            </p>
          </div>
        </div>
      </div>

      {/* PII-Free System Error Telemetry */}
      <div
        id="admin-system-errors"
        className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-4 scroll-mt-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gs-border pb-3">
          <div>
            <h2 className="text-base font-bold text-gs-text flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
              <span>{t('admin.extended.errorTelemetryTitle')}</span>
            </h2>
            <p className="text-xs text-gs-muted mt-0.5 tabular-nums">
              {t('admin.extended.errorTelemetrySub', {
                err24h: errorCount24h,
                err7d: errorCount7d,
              })}
            </p>
          </div>
          {recentErrors.length > 0 && (
            <button
              type="button"
              onClick={handleClearErrors}
              disabled={clearingErrors}
              className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-bg inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {clearingErrors
                  ? t('admin.extended.clearing')
                  : t('admin.extended.clearTelemetry')}
              </span>
            </button>
          )}
        </div>

        {errorStatusMsg && (
          <div className="rounded-xl border border-gs-border bg-gs-bg px-3.5 py-2.5 text-xs text-gs-text">
            {errorStatusMsg}
          </div>
        )}

        {recentErrors.length === 0 ? (
          <div className="rounded-xl border border-gs-border bg-gs-bg p-4 text-xs text-gs-muted flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-gs-success-fg shrink-0" aria-hidden="true" />
            <span>{t('admin.extended.noErrors')}</span>
          </div>
        ) : (
          <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
            {recentErrors.map((err) => (
              <div
                key={err.id}
                className="p-3 bg-gs-surface flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <AlertTriangle
                    className="w-3.5 h-3.5 text-gs-warning-fg shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-mono font-semibold text-gs-text">{err.code}</span>
                  <span className="text-gs-muted">·</span>
                  <span className="font-mono text-gs-muted uppercase">{err.operationType}</span>
                  <span className="text-gs-muted">·</span>
                  <span className="text-gs-text break-all">{err.module}</span>
                </div>
                <span className="text-[11px] text-gs-muted tabular-nums shrink-0">
                  {new Date(err.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
