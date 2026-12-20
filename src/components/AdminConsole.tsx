import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext.tsx';
import {
  Shield,
  Users,
  Database,
  Lock,
  Search,
  AlertTriangle,
  CheckCircle,
  FileText,
  Clock,
  RotateCw,
  Tag,
  Plus,
  Link2,
  XCircle,
  Download,
} from 'lucide-react';
import {
  adminListCommunitiesFs,
  adminListTraitSuggestionsFs,
  adminReviewTraitSuggestionFs,
  adminUpdateCommunityThresholdFs,
  adminUpdateUserStatusFs,
  computeAdminCommunityRatioRows,
  getAdminDashboardDataFs,
  getInternalMetricsFs,
} from '../lib/firestore-repo.ts';
import {
  adminGetTopLevelCountsFs,
  adminListPaginatedLogsFs,
  adminListStewardRequestsFs,
  getAdminSystemHealthFs,
} from '../lib/admin-repo.ts';
import {
  TRAIT_CATEGORIES,
  TRAIT_CATEGORY_LABELS,
  filterTraitCatalog,
} from '../lib/trait-catalog.ts';
import type {
  AdminAccessLogEntry,
  AdminCommunityRatioRow,
  CommunityCounterLedger,
  InternalMetricsOverview,
  Release2Community,
  SystemErrorRecord,
  TraitCatalogEntry,
  TraitCategory,
  TraitSuggestionRecord,
} from '../types.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import { AdminExtendedMetricsSection } from './admin/AdminExtendedMetricsSection.tsx';
import { AdminApprovalsPanel } from './admin/AdminApprovalsPanel.tsx';
import { AdminCommunityOversightPanel } from './admin/AdminCommunityOversightPanel.tsx';
import { AdminPlatformConfigPanel } from './admin/AdminPlatformConfigPanel.tsx';
import { AdminStewardRequestsPanel } from './admin/AdminStewardRequestsPanel.tsx';

interface AdminConsoleProps {
  initialTab?: 'overview' | 'stewards' | 'approvals' | 'oversight' | 'users' | 'communities' | 'traits' | 'config' | 'activity' | 'logs';
  initialStewardRequestId?: string | null;
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  initialTab,
  initialStewardRequestId = null,
}) => {
  const { currentUser, userOverview } = useAuth();
  const { t } = useTranslation();
  const [metrics, setMetrics] = useState<any>(null);
  const [internalMetrics, setInternalMetrics] = useState<InternalMetricsOverview | null>(null);
  const [internalMetricsLoading, setInternalMetricsLoading] = useState(true);
  const [health, setHealth] = useState<any>(null);
  const [liveHealth, setLiveHealth] = useState<{
    database: 'healthy' | 'degraded' | 'error';
    dbLatencyMs: number;
    authService: 'healthy' | 'degraded';
    authCheckStatus: 'verified' | 'unverified' | 'error';
    sessionDurationSeconds: number;
    recentErrorCount24h: number;
    recentErrorCount7d: number;
    recentErrors: SystemErrorRecord[];
    timestamp: string;
  } | null>(null);
  const [topLevelCounts, setTopLevelCounts] = useState<{
    usersCount: number;
    communitiesCount: number;
    placesCount: number;
    publicOpportunitiesCount: number;
    discoverableProfilesCount: number;
    invitationsCount: number;
    adminLogsCount: number;
    openModerationReportsCount: number;
  } | null>(null);
  const [activity, setActivity] = useState<any[]>([]);
  const [activityTypeFilter, setActivityTypeFilter] = useState<string>('all');
  const [activitySearch, setActivitySearch] = useState<string>('');
  const [usersList, setUsersList] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [paginatedLogs, setPaginatedLogs] = useState<AdminAccessLogEntry[]>([]);
  const [logsTotalCount, setLogsTotalCount] = useState<number>(0);
  const [logsHasMore, setLogsHasMore] = useState<boolean>(false);
  const [logsLoadingMore, setLogsLoadingMore] = useState<boolean>(false);
  const [logActionFilter, setLogActionFilter] = useState<string>('');
  const [logResultFilter, setLogResultFilter] = useState<'ALL' | 'SUCCESS' | 'DENIED' | 'ERROR'>('ALL');
  const [logDateFrom, setLogDateFrom] = useState<string>('');
  const [logDateTo, setLogDateTo] = useState<string>('');
  const [traitSuggestions, setTraitSuggestions] = useState<TraitSuggestionRecord[]>([]);
  const [traitCatalog, setTraitCatalog] = useState<TraitCatalogEntry[]>([]);
  const [communitiesList, setCommunitiesList] = useState<
    Array<{ community: Release2Community; counters: CommunityCounterLedger | null }>
  >([]);
  const [editingCommunityId, setEditingCommunityId] = useState<string | null>(null);
  const [thresholdDraft, setThresholdDraft] = useState<string>('');
  const [thresholdReason, setThresholdReason] = useState<string>('');
  const [thresholdSaving, setThresholdSaving] = useState(false);
  const [thresholdNotice, setThresholdNotice] = useState<string | null>(null);
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<TraitCategory | 'all'>('all');
  const [traitReviewNotice, setTraitReviewNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [ratioFilter, setRatioFilter] = useState<'all' | 'above_min' | 'skewed'>('all');
  const [pendingStewardRequestsCount, setPendingStewardRequestsCount] = useState(0);
  const [activeTab, setActiveTab] = useState<
    | 'overview'
    | 'stewards'
    | 'approvals'
    | 'oversight'
    | 'users'
    | 'communities'
    | 'traits'
    | 'config'
    | 'activity'
    | 'logs'
  >(initialTab || (initialStewardRequestId ? 'stewards' : 'overview'));
  const [, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Status modal state
  const [targetUser, setTargetUser] = useState<any | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionSubmitting, setActionSubmitting] = useState(false);

  const loadAdminLogs = async (
    offset: number,
    reset: boolean,
    overrides?: {
      actionFilter?: string;
      resultFilter?: 'ALL' | 'SUCCESS' | 'DENIED' | 'ERROR';
      dateFromIso?: string;
      dateToIso?: string;
    },
  ) => {
    setLogsLoadingMore(true);
    try {
      const res = await adminListPaginatedLogsFs({
        pageSize: 50,
        offset,
        actionFilter: overrides?.actionFilter ?? logActionFilter,
        resultFilter: overrides?.resultFilter ?? logResultFilter,
        dateFromIso: overrides?.dateFromIso ?? logDateFrom,
        dateToIso: overrides?.dateToIso ?? logDateTo,
      });
      setPaginatedLogs((prev) => (reset ? res.logs : [...prev, ...res.logs]));
      setLogsHasMore(res.hasMore);
      setLogsTotalCount(res.totalCount);
    } catch (err) {
      console.error('Failed to load paginated admin logs:', err);
    } finally {
      setLogsLoadingMore(false);
    }
  };

  const fetchAllAdminData = async () => {
    if (!currentUser?.uid) return;
    setRefreshing(true);
    setInternalMetricsLoading(true);
    try {
      try {
        const data = await getAdminDashboardDataFs(searchQuery);
        setMetrics(data.metrics);
        setHealth(data.health);
        setActivity(data.activity);
        setUsersList(data.usersList);
        setLogs(data.logs);
      } catch (err) {
        console.error('Failed to fetch admin directory data:', err);
      }

      try {
        const [sysHealth, counts] = await Promise.all([
          getAdminSystemHealthFs(),
          adminGetTopLevelCountsFs(),
        ]);
        setLiveHealth(sysHealth);
        setTopLevelCounts(counts);
      } catch (err) {
        console.error('Failed to fetch live system health or top-level counts:', err);
      }

      try {
        await loadAdminLogs(0, true);
      } catch (err) {
        console.error('Failed to fetch paginated audit logs:', err);
      }

      try {
        const commRows = await adminListCommunitiesFs();
        setCommunitiesList(commRows);
      } catch (err) {
        console.error('Failed to fetch Release 2 communities:', err);
      }

      try {
        const traitData = await adminListTraitSuggestionsFs();
        setTraitSuggestions(traitData.suggestions);
        setTraitCatalog(traitData.catalog);
      } catch (err) {
        console.error('Failed to fetch trait catalog suggestions:', err);
      }

      try {
        const stewardReqs = await adminListStewardRequestsFs();
        setPendingStewardRequestsCount(
          stewardReqs.filter((r) => r.status === 'pending').length,
        );
      } catch {
        // Non-fatal
      }

      const countsOverview = await getInternalMetricsFs(8);
      setInternalMetrics(countsOverview);
    } catch (err) {
      console.error('Failed to fetch internal metrics:', err);
    } finally {
      setInternalMetricsLoading(false);
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAllAdminData();
  }, [currentUser?.uid]);

  const handleSearchUsers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.uid) return;
    try {
      const data = await getAdminDashboardDataFs(searchQuery);
      setUsersList(data.usersList);
    } catch (err) {
      console.error('Search failed:', err);
    }
  };

  const handleUpdateStatus = async () => {
    if (!targetUser || !actionReason.trim() || !currentUser?.uid) return;
    setActionSubmitting(true);
    const newStatus = targetUser.status === 'active' ? 'suspended' : 'active';
    try {
      await adminUpdateUserStatusFs(targetUser.uid, targetUser.id, newStatus, actionReason.trim());
      setTargetUser(null);
      setActionReason('');
      await fetchAllAdminData();
    } catch (err) {
      console.error('Status update failed:', err);
    } finally {
      setActionSubmitting(false);
    }
  };

  if (!userOverview?.isPlatformAdmin) {
    return (
      <div className="max-w-md mx-auto my-16 p-8 bg-gs-surface rounded-2xl border border-gs-border text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-gs-error-bg text-gs-error-fg flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-gs-text">Access Restricted</h2>
        <p className="text-sm text-gs-muted">
          The GeoSmart Admin Console requires verified platform administrator credentials.
        </p>
      </div>
    );
  }

  const pendingTraitSuggestions = traitSuggestions.filter((s) => s.status === 'pending');
  const reviewedTraitSuggestions = traitSuggestions.filter((s) => s.status !== 'pending');
  const pendingTraitsCount = pendingTraitSuggestions.length;
  const filteredAdminCatalog = filterTraitCatalog(
    traitCatalog,
    catalogSearch,
    catalogCategoryFilter,
  );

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

  const activityEventTypes = useMemo(() => {
    const types = new Set<string>();
    for (const ev of activity) {
      if (ev?.eventType) types.add(String(ev.eventType));
    }
    return Array.from(types).sort();
  }, [activity]);

  const filteredActivity = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return activity.filter((ev) => {
      if (activityTypeFilter !== 'all' && String(ev.eventType) !== activityTypeFilter) {
        return false;
      }
      if (q) {
        const hay = `${ev.eventType || ''} ${ev.eventDescription || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activity, activityTypeFilter, activitySearch]);

  const pendingApprovalsTotal =
    (topLevelCounts?.openModerationReportsCount ?? 0) +
    (internalMetrics?.summary.placeFactsPendingCount ?? 0) +
    (internalMetrics?.summary.communityResourcesPendingCount ?? 0);

  const exportAuditLogsFile = (format: 'csv' | 'json') => {
    const rows = paginatedLogs.length > 0 ? paginatedLogs : logs;
    const stamp = new Date().toISOString().slice(0, 10);
    let content = '';
    let mime = 'application/json;charset=utf-8';
    if (format === 'json') {
      content = JSON.stringify(
        { exportedAt: new Date().toISOString(), count: rows.length, logs: rows },
        null,
        2,
      );
    } else {
      mime = 'text/csv;charset=utf-8';
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['timestamp', 'action', 'result', 'adminEmail', 'adminUserId', 'targetAccountCode', 'reason'];
      const lines = [
        header.join(','),
        ...rows.map((l: any) =>
          [
            esc(l.timestamp || l.createdAt || ''),
            esc(l.action || ''),
            esc(l.result || 'SUCCESS'),
            esc(l.adminEmail || ''),
            esc(l.adminUserId || ''),
            esc(l.targetAccountCode || ''),
            esc(l.reason || ''),
          ].join(','),
        ),
      ];
      content = lines.join('\n');
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `geosmart-admin-logs-${stamp}.${format}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 sm:py-10 space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-gs-warning-bg text-gs-warning-fg border border-gs-border">
              <Lock className="w-3 h-3 shrink-0" />
              <span>RESTRICTED</span>
            </span>
            <span className="text-xs text-gs-muted">Administrator access</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gs-text tracking-tight mt-1">
            GeoSmart Admin Console
          </h1>
          <p className="text-xs text-gs-muted mt-0.5">
            Operational visibility, system health telemetry, user account controls, and audit logs.
          </p>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={fetchAllAdminData}
            disabled={refreshing}
            className="inline-flex items-center space-x-1.5 min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-xs font-semibold text-gs-text transition shadow-2xs"
          >
            <RotateCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gs-border flex flex-wrap gap-x-5 gap-y-1">
        {[
          { id: 'overview' as const, label: 'Platform & Health' },
          {
            id: 'stewards' as const,
            label:
              pendingStewardRequestsCount > 0
                ? `Steward requests (${pendingStewardRequestsCount})`
                : 'Steward requests',
          },
          {
            id: 'approvals' as const,
            label:
              pendingApprovalsTotal > 0
                ? `Approvals & Moderation (${pendingApprovalsTotal})`
                : 'Approvals & Moderation',
          },
          { id: 'oversight' as const, label: 'Community Oversight' },
          { id: 'users' as const, label: 'User Governance' },
          {
            id: 'communities' as const,
            label:
              communitiesList.length > 0
                ? `Community Thresholds (${communitiesList.length})`
                : 'Community Thresholds',
          },
          {
            id: 'traits' as const,
            label:
              pendingTraitsCount > 0
                ? `Trait Catalog (${pendingTraitsCount} pending)`
                : 'Trait Catalog',
          },
          { id: 'config' as const, label: 'Platform Config' },
          { id: 'activity' as const, label: 'Activity Stream' },
          { id: 'logs' as const, label: 'Admin Audit Logs' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 min-h-11 text-sm font-semibold transition border-b-2 text-left leading-tight whitespace-normal ${
              activeTab === tab.id
                ? 'border-gs-green text-gs-green'
                : 'border-transparent text-gs-muted hover:text-gs-text'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. Overview & System Health */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* Health Telemetry Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {(() => {
              const dbStatus = liveHealth?.database ?? health?.database ?? 'healthy';
              const dbLatency = liveHealth?.dbLatencyMs ?? health?.dbLatencyMs ?? 0;
              const authOk = (liveHealth?.authService ?? 'healthy') === 'healthy';
              const sessionSec = liveHealth?.sessionDurationSeconds ?? health?.serverUptimeSeconds ?? 0;
              const err24h = liveHealth?.recentErrorCount24h ?? 0;
              const err7d = liveHealth?.recentErrorCount7d ?? 0;
              return (
                <>
                  <div className="p-4 rounded-2xl bg-gs-surface border border-gs-border shadow-2xs flex items-center space-x-3">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        dbStatus === 'healthy'
                          ? 'bg-gs-success-bg text-gs-success-fg'
                          : 'bg-gs-error-bg text-gs-error-fg'
                      }`}
                    >
                      <Database className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gs-muted uppercase">Data Storage</p>
                      <p className="text-sm font-bold text-gs-text flex items-center space-x-1.5">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            dbStatus === 'healthy' ? 'bg-gs-success-fg' : 'bg-gs-error-fg'
                          }`}
                        ></span>
                        <span>
                          {dbStatus === 'healthy' ? `Healthy (${dbLatency}ms)` : 'Degraded'}
                        </span>
                      </p>
                      <p className="text-[11px] text-gs-muted">Live Firestore round-trip check</p>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-gs-surface border border-gs-border shadow-2xs flex items-center space-x-3">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        authOk
                          ? 'bg-gs-green-tint text-gs-green'
                          : 'bg-gs-warning-bg text-gs-warning-fg'
                      }`}
                    >
                      <Shield className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gs-muted uppercase">Account Sign-In</p>
                      <p className="text-sm font-bold text-gs-text flex items-center space-x-1.5">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            authOk ? 'bg-gs-success-fg' : 'bg-gs-warning-fg'
                          }`}
                        ></span>
                        <span>
                          {liveHealth?.authCheckStatus === 'verified'
                            ? 'Verified token'
                            : liveHealth?.authCheckStatus === 'unverified'
                              ? 'Unverified session'
                              : authOk
                                ? 'Operational'
                                : 'Check needed'}
                        </span>
                      </p>
                      <p className="text-[11px] text-gs-muted">Live Auth ID token verification</p>
                    </div>
                  </div>

                  <div className="p-4 rounded-2xl bg-gs-surface border border-gs-border shadow-2xs flex items-center space-x-3">
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        err24h > 0
                          ? 'bg-gs-warning-bg text-gs-warning-fg'
                          : 'bg-gs-field text-gs-text'
                      }`}
                    >
                      <Clock className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-gs-muted uppercase">
                        Session &amp; Errors
                      </p>
                      <p className="text-sm font-bold text-gs-text tabular-nums">
                        {`${Math.floor(sessionSec / 60)}m ${sessionSec % 60}s active`}
                      </p>
                      <p className="text-[11px] text-gs-muted tabular-nums">
                        {err24h} errors (24h) · {err7d} (7d)
                      </p>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>

          {/* Internal Metrics (Counts Only, Zero Personal Content) */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-gs-border pb-4">
              <div>
                <h2 className="text-base font-bold text-gs-text">
                  {t('admin.internalMetricsTitle')}
                </h2>
                <p className="text-xs text-gs-muted mt-0.5">
                  {t('admin.internalMetricsSubtitle')}
                </p>
              </div>
              {internalMetrics && (
                <p className="text-xs text-gs-muted tabular-nums shrink-0">
                  Week {internalMetrics.currentWeek.weekKey} ({internalMetrics.currentWeek.weekStartIso} – {internalMetrics.currentWeek.weekEndIso})
                </p>
              )}
            </div>

            {internalMetricsLoading && !internalMetrics ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {[0, 1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="p-4 rounded-xl border border-gs-border bg-gs-bg space-y-2 animate-pulse"
                  >
                    <div className="h-3 w-28 bg-gs-field rounded" />
                    <div className="h-7 w-16 bg-gs-field rounded" />
                    <div className="h-3 w-24 bg-gs-field rounded" />
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                  <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                    <p className="text-xs text-gs-muted font-medium">
                      {t('admin.metricActiveFamilies')}
                    </p>
                    <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                      {internalMetrics?.currentWeek.activeFamiliesCount ?? 0}
                    </p>
                    <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                      Week {internalMetrics?.currentWeek.weekKey || '—'}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                    <p className="text-xs text-gs-muted font-medium">
                      {t('admin.metricReturningUsers')}
                    </p>
                    <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                      {internalMetrics?.currentWeek.returningUsersCount ?? 0}
                    </p>
                    <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                      {internalMetrics?.summary.returningUsersCount ?? 0} all-time check-ins
                    </p>
                  </div>

                  <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                    <p className="text-xs text-gs-muted font-medium">
                      {t('admin.metricInvitedPerFamily')}
                    </p>
                    <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                      {(internalMetrics?.currentWeek.relativesInvitedPerActiveFamily ?? 0).toFixed(1)}
                    </p>
                    <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                      {internalMetrics?.currentWeek.invitationsSentCount ?? 0} invites this week
                    </p>
                  </div>

                  <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                    <p className="text-xs text-gs-muted font-medium">
                      {t('admin.metricInvitationsAccepted')}
                    </p>
                    <p className="text-2xl font-bold text-gs-success-fg mt-1 tabular-nums">
                      {internalMetrics?.currentWeek.invitationsAcceptedCount ?? 0}
                    </p>
                    <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                      {internalMetrics?.summary.invitationsAcceptedCount ?? 0} total accepted
                    </p>
                  </div>

                  <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                    <p className="text-xs text-gs-muted font-medium">
                      {t('admin.metricHomePlaceShare')}
                    </p>
                    <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                      {internalMetrics?.homePlaceSharePercent ?? 0}%
                    </p>
                    <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                      {internalMetrics?.summary.usersWithHomePlaceCount ?? 0} of{' '}
                      {internalMetrics?.summary.totalUsersCount ?? 0} users
                    </p>
                  </div>
                </div>

                {/* 8-week tabular summary (counts only) */}
                <div className="space-y-2 pt-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gs-muted">
                    {t('admin.weeklyTableTitle')}
                  </h3>
                  {/* Stacked cards below 768px */}
                  <div className="md:hidden space-y-2.5 tabular-nums">
                    {(internalMetrics?.weeklyHistory || []).length === 0 ? (
                      <div className="rounded-xl border border-gs-border bg-gs-bg p-4 text-xs text-gs-muted">
                        No weekly activity recorded yet.
                      </div>
                    ) : (
                      (internalMetrics?.weeklyHistory || []).map((row) => (
                        <div
                          key={`mobile_fam_${row.id}`}
                          className="rounded-xl border border-gs-border bg-gs-surface p-3.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pb-2 border-b border-gs-border">
                            <span className="text-sm font-semibold text-gs-text">
                              {row.weekKey}
                            </span>
                            <span className="text-xs text-gs-muted">
                              {row.weekStartIso} – {row.weekEndIso}
                            </span>
                          </div>
                          <dl className="space-y-1.5 text-xs">
                            <div className="flex items-baseline justify-between gap-3">
                              <dt className="text-gs-muted">{t('admin.colActiveFamilies')}</dt>
                              <dd className="font-semibold text-gs-text shrink-0">
                                {row.activeFamiliesCount}
                              </dd>
                            </div>
                            <div className="flex items-baseline justify-between gap-3">
                              <dt className="text-gs-muted">{t('admin.colReturningUsers')}</dt>
                              <dd className="font-medium text-gs-text shrink-0">
                                {row.returningUsersCount}
                              </dd>
                            </div>
                            <div className="flex items-baseline justify-between gap-3">
                              <dt className="text-gs-muted">{t('admin.colInvitedPerFamily')}</dt>
                              <dd className="font-medium text-gs-text shrink-0">
                                {row.relativesInvitedPerActiveFamily.toFixed(1)}
                              </dd>
                            </div>
                            <div className="flex items-baseline justify-between gap-3">
                              <dt className="text-gs-muted">
                                {t('admin.colInvitationsAccepted')}
                              </dt>
                              <dd className="font-semibold text-gs-success-fg shrink-0">
                                {row.invitationsAcceptedCount}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="hidden md:block overflow-x-auto border border-gs-border rounded-xl">
                    <table className="w-full text-left text-xs text-gs-text">
                      <thead className="bg-gs-bg text-gs-muted font-semibold text-[11px] border-b border-gs-border">
                        <tr>
                          <th className="px-3 py-2.5">{t('admin.colWeek')}</th>
                          <th className="px-3 py-2.5 text-right">{t('admin.colActiveFamilies')}</th>
                          <th className="px-3 py-2.5 text-right">{t('admin.colReturningUsers')}</th>
                          <th className="px-3 py-2.5 text-right">{t('admin.colInvitedPerFamily')}</th>
                          <th className="px-3 py-2.5 text-right">{t('admin.colInvitationsAccepted')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gs-border tabular-nums">
                        {(internalMetrics?.weeklyHistory || []).map((row) => (
                          <tr key={row.id} className="hover:bg-gs-bg/60 transition">
                            <td className="px-3 py-2.5 font-medium text-gs-text">
                              <span>{row.weekKey}</span>
                              <span className="ml-2 text-[11px] text-gs-muted">
                                ({row.weekStartIso} – {row.weekEndIso})
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-gs-text">
                              {row.activeFamiliesCount}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {row.returningUsersCount}
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {row.relativesInvitedPerActiveFamily.toFixed(1)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold text-gs-success-fg">
                              {row.invitationsAcceptedCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Release 2 Community Metrics (Counts Only — Zero Names or Content) */}
                <div className="space-y-4 pt-4 border-t border-gs-border">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-gs-text">
                        {t('admin.communityMetricsTitle')}
                      </h3>
                      <p className="text-xs text-gs-muted mt-0.5">
                        {t('admin.communityMetricsSubtitle')}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                    <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                      <p className="text-xs text-gs-muted font-medium">
                        {t('admin.metricCommunitiesStatus')}
                      </p>
                      <div className="mt-1.5 flex items-baseline gap-3 tabular-nums">
                        <div>
                          <span className="text-2xl font-bold text-gs-warning-fg">
                            {internalMetrics?.summary.communitiesFormingCount ?? 0}
                          </span>
                          <span className="ml-1 text-[11px] font-medium text-gs-muted">
                            forming
                          </span>
                        </div>
                        <span className="text-gs-border">/</span>
                        <div>
                          <span className="text-2xl font-bold text-gs-success-fg">
                            {internalMetrics?.summary.communitiesActiveCount ?? 0}
                          </span>
                          <span className="ml-1 text-[11px] font-medium text-gs-muted">
                            active
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                        {(internalMetrics?.summary.communitiesFormingCount ?? 0) +
                          (internalMetrics?.summary.communitiesActiveCount ?? 0)}{' '}
                        total communities
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                      <p className="text-xs text-gs-muted font-medium">
                        {t('admin.metricStewardsAppointed')}
                      </p>
                      <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                        {internalMetrics?.summary.stewardsAppointedCount ?? 0}
                      </p>
                      <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                        {internalMetrics?.currentWeek.stewardsAppointedCount ?? 0} this week
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                      <p className="text-xs text-gs-muted font-medium">
                        {t('admin.metricJoinRequestsApproved')}
                      </p>
                      <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                        {internalMetrics?.summary.joinRequestsApprovedCount ?? 0}
                      </p>
                      <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                        {internalMetrics?.currentWeek.joinRequestsApprovedCount ?? 0} this week
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                      <p className="text-xs text-gs-muted font-medium">
                        {t('admin.metricDirectoryListings')}
                      </p>
                      <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                        {internalMetrics?.summary.directoryListingsCount ?? 0}
                      </p>
                      <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                        {internalMetrics?.currentWeek.directoryListingsCount ?? 0} listed this week
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-gs-border bg-gs-bg">
                      <p className="text-xs text-gs-muted font-medium">
                        {t('admin.metricDisputes')}
                      </p>
                      <div className="mt-1.5 flex items-baseline gap-3 tabular-nums">
                        <div>
                          <span className="text-2xl font-bold text-gs-warning-fg">
                            {internalMetrics?.summary.disputesOpenedCount ?? 0}
                          </span>
                          <span className="ml-1 text-[11px] font-medium text-gs-muted">
                            opened
                          </span>
                        </div>
                        <span className="text-gs-border">/</span>
                        <div>
                          <span className="text-2xl font-bold text-gs-success-fg">
                            {internalMetrics?.summary.disputesClosedCount ?? 0}
                          </span>
                          <span className="ml-1 text-[11px] font-medium text-gs-muted">
                            closed
                          </span>
                        </div>
                      </div>
                      <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                        {Math.max(
                          0,
                          (internalMetrics?.summary.disputesOpenedCount ?? 0) -
                            (internalMetrics?.summary.disputesClosedCount ?? 0),
                        )}{' '}
                        currently open
                      </p>
                    </div>
                  </div>

                  {/* 8-week weekly community counts */}
                  <div className="space-y-2 pt-1">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-gs-muted">
                      {t('admin.weeklyCommunityTableTitle')}
                    </h4>
                    {/* Stacked cards below 768px */}
                    <div className="md:hidden space-y-2.5 tabular-nums">
                      {(internalMetrics?.weeklyHistory || []).length === 0 ? (
                        <div className="rounded-xl border border-gs-border bg-gs-bg p-4 text-xs text-gs-muted">
                          No weekly community activity recorded yet.
                        </div>
                      ) : (
                        (internalMetrics?.weeklyHistory || []).map((row) => (
                          <div
                            key={`mobile_comm_${row.id}`}
                            className="rounded-xl border border-gs-border bg-gs-surface p-3.5 space-y-2"
                          >
                            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pb-2 border-b border-gs-border">
                              <span className="text-sm font-semibold text-gs-text">
                                {row.weekKey}
                              </span>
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
                                <dt className="text-gs-muted">
                                  {t('admin.colJoinRequestsApproved')}
                                </dt>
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

                    <div className="hidden md:block overflow-x-auto border border-gs-border rounded-xl">
                      <table className="w-full text-left text-xs text-gs-text">
                        <thead className="bg-gs-bg text-gs-muted font-semibold text-[11px] border-b border-gs-border">
                          <tr>
                            <th className="px-3 py-2.5">{t('admin.colWeek')}</th>
                            <th className="px-3 py-2.5 text-right">
                              {t('admin.colStewardsAppointed')}
                            </th>
                            <th className="px-3 py-2.5 text-right">
                              {t('admin.colJoinRequestsApproved')}
                            </th>
                            <th className="px-3 py-2.5 text-right">
                              {t('admin.colDirectoryListings')}
                            </th>
                            <th className="px-3 py-2.5 text-right">
                              {t('admin.colDisputesOpened')}
                            </th>
                            <th className="px-3 py-2.5 text-right">
                              {t('admin.colDisputesClosed')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gs-border tabular-nums">
                          {(internalMetrics?.weeklyHistory || []).map((row) => (
                            <tr key={`comm_${row.id}`} className="hover:bg-gs-bg/60 transition">
                              <td className="px-3 py-2.5 font-medium text-gs-text">
                                <span>{row.weekKey}</span>
                                <span className="ml-2 text-[11px] text-gs-muted">
                                  ({row.weekStartIso} – {row.weekEndIso})
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right font-semibold text-gs-text">
                                {row.stewardsAppointedCount}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                {row.joinRequestsApprovedCount}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                {row.directoryListingsCount}
                              </td>
                              <td className="px-3 py-2.5 text-right text-gs-warning-fg">
                                {row.disputesOpenedCount}
                              </td>
                              <td className="px-3 py-2.5 text-right font-semibold text-gs-success-fg">
                                {row.disputesClosedCount}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Members by Type & Resident-to-Extended Ratio per Community (No Names) */}
                <div className="space-y-4 pt-4 border-t border-gs-border">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-gs-text">
                        {t('admin.ratioSectionTitle')}
                      </h3>
                      <p className="text-xs text-gs-muted mt-0.5">
                        {t('admin.ratioSectionSubtitle')}
                      </p>
                      <p className="text-[11px] text-gs-muted mt-1 tabular-nums">
                        {allRatioRows.length} tracked · {aboveMinRatioCount} above min group size ·{' '}
                        {skewedRatioCount} skewed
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
                      {/* Stacked cards below 768px */}
                      <div className="md:hidden space-y-2.5 tabular-nums">
                        {filteredRatioRows.map((row) => (
                          <div
                            key={`mobile_ratio_${row.communityCode}`}
                            className="rounded-xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gs-border">
                              <span className="font-mono text-sm font-bold text-gs-text break-all">
                                {row.communityCode}
                              </span>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="rounded-md border border-gs-border bg-gs-bg px-2 py-0.5 text-[11px] font-semibold uppercase text-gs-text">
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
                                      {row.residentSharePercent}% res / {row.extendedSharePercent}%
                                      ext
                                    </span>
                                  </div>
                                  <div
                                    className="h-2 w-full rounded bg-gs-green-tint overflow-hidden flex"
                                    aria-label={`${row.residentSharePercent}% resident, ${row.extendedSharePercent}% extended`}
                                  >
                                    <div
                                      className="h-full bg-gs-green"
                                      style={{ width: `${row.residentSharePercent}%` }}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 text-xs text-gs-muted">
                                  <Lock className="w-3.5 h-3.5 shrink-0" />
                                  <span>Min {row.minGroupSize} per type</span>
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
                                        : 'bg-gs-bg border-gs-border text-gs-muted'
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
                              <th className="px-3 py-2.5">
                                {t('admin.colResidentExtendedRatio')}
                              </th>
                              <th className="px-3 py-2.5">{t('admin.colSkewStatus')}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gs-border tabular-nums">
                            {filteredRatioRows.map((row) => (
                              <tr
                                key={row.communityCode}
                                className="hover:bg-gs-bg/60 transition"
                              >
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
                                        <span className="font-bold text-gs-text">
                                          {row.ratioText}
                                        </span>
                                        <span className="text-gs-muted">
                                          {row.residentSharePercent}% res / {row.extendedSharePercent}%
                                          ext
                                        </span>
                                      </div>
                                      <div
                                        className="h-2 w-full rounded bg-gs-green-tint overflow-hidden flex"
                                        aria-label={`${row.residentSharePercent}% resident, ${row.extendedSharePercent}% extended`}
                                      >
                                        <div
                                          className="h-full bg-gs-green"
                                          style={{ width: `${row.residentSharePercent}%` }}
                                        />
                                      </div>
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[11px] text-gs-muted">
                                      <Lock className="w-3 h-3 shrink-0" />
                                      <span>Min {row.minGroupSize} per type</span>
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
                </div>
              </>
            )}
          </div>

          {/* Platform Metrics Grid */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 shadow-xs space-y-4">
            <h2 className="text-base font-bold text-gs-text">Platform Overview</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Registered Users</p>
                <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                  {topLevelCounts?.usersCount ?? metrics?.registeredUsers ?? 0}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Active Users</p>
                <p className="text-2xl font-bold text-gs-success-fg mt-1 tabular-nums">
                  {metrics?.activeUsers || 0}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Families Formed</p>
                <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                  {metrics?.familiesCount || 0}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Relationships</p>
                <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                  {metrics?.relationshipsCount || 0}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Communities (Release 2)</p>
                <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                  {topLevelCounts?.communitiesCount ?? metrics?.communitiesCount ?? 0}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Unique Places</p>
                <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                  {topLevelCounts?.placesCount ?? metrics?.placesCount ?? 0}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Countries Represented</p>
                <p className="text-2xl font-bold text-gs-green mt-1 tabular-nums">
                  {metrics?.countriesRepresented || 0}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Security Audit Logs</p>
                <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                  {topLevelCounts?.adminLogsCount ?? logsTotalCount ?? logs?.length ?? 0}
                </p>
              </div>
            </div>
          </div>

          {/* Phase 2: Family Tree & Kinship Network Health */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-gs-text">Phase 2: Family Tree Health & Kinship Growth</h2>
                <p className="text-xs text-gs-muted mt-0.5">
                  Multi-generational tree generation, unclaimed person bridging, and invitation claiming velocity.
                </p>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gs-green-tint text-gs-green border border-gs-border shrink-0">
                Phase 2 Metrics
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-gs-green-tint border border-gs-border">
                <p className="text-xs text-gs-green font-medium">Active Family Trees</p>
                <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                  {metrics?.activeFamilyTreesCount || 0}
                </p>
                <p className="text-[10px] text-gs-green mt-1">Users with visual trees</p>
              </div>

              <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
                <p className="text-xs text-gs-muted font-medium">Avg Tree Connections</p>
                <p className="text-2xl font-bold text-gs-text mt-1 tabular-nums">
                  {metrics?.averageFamilyTreeSize || 0}
                </p>
                <p className="text-[10px] text-gs-muted mt-1">Relatives per user tree</p>
              </div>

              <div className="p-4 rounded-xl bg-gs-warning-bg border border-gs-border">
                <p className="text-xs text-gs-warning-fg font-medium">Pending Invitations</p>
                <p className="text-2xl font-bold text-gs-warning-fg mt-1 tabular-nums">
                  {metrics?.activeInvitationsCount || 0}
                </p>
                <p className="text-[10px] text-gs-warning-fg mt-1">Unexpired invitations</p>
              </div>

              <div className="p-4 rounded-xl bg-gs-success-bg border border-gs-border">
                <p className="text-xs text-gs-success-fg font-medium">Accepted Invitations</p>
                <p className="text-2xl font-bold text-gs-success-fg mt-1 tabular-nums">
                  {metrics?.claimedInvitationsCount || 0}
                </p>
                <p className="text-[10px] text-gs-success-fg mt-1">Linked relative accounts</p>
              </div>
            </div>
          </div>

          {/* Extended Count-Only Platform Metrics & PII-Free System Error Log */}
          <AdminExtendedMetricsSection
            internalMetrics={internalMetrics}
            topLevelCounts={topLevelCounts}
            recentErrors={liveHealth?.recentErrors ?? []}
            errorCount24h={liveHealth?.recentErrorCount24h ?? 0}
            errorCount7d={liveHealth?.recentErrorCount7d ?? 0}
            onRefresh={fetchAllAdminData}
          />
        </div>
      )}

      {/* Slice 2: Central Approvals & Moderation */}
      {activeTab === 'approvals' && (
        <AdminApprovalsPanel onQueueMutated={fetchAllAdminData} />
      )}

      {/* Slice 3: Active Community Verification & Dispute Oversight */}
      {activeTab === 'oversight' && <AdminCommunityOversightPanel />}

      {/* Slice 4: Platform Policy & Role Configuration */}
      {activeTab === 'stewards' && (
        <AdminStewardRequestsPanel
          initialRequestId={initialStewardRequestId}
          onChanged={fetchAllAdminData}
        />
      )}

      {activeTab === 'config' && (
        <AdminPlatformConfigPanel usersList={usersList} onChanged={fetchAllAdminData} />
      )}

      {/* 2. User Governance */}
      {activeTab === 'users' && (
        <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-gs-text">User Account Directory</h2>
              <p className="text-xs text-gs-muted mt-0.5">
                Audit account status, identity links, and apply administrative controls.
              </p>
            </div>

            <form
              onSubmit={handleSearchUsers}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full sm:w-auto"
            >
              <div className="relative flex-1 min-w-0 sm:flex-initial">
                <Search className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by email or name..."
                  className="pl-9 pr-3 py-2 min-h-11 text-sm sm:text-xs border border-gs-border bg-gs-field text-gs-text rounded-full focus:outline-none focus:ring-2 focus:ring-gs-green w-full sm:w-64"
                />
              </div>
              <button
                type="submit"
                className="min-h-11 px-5 py-2 rounded-full bg-gs-green text-gs-surface text-sm sm:text-xs font-semibold shrink-0 hover:opacity-95 transition"
              >
                Search
              </button>
            </form>
          </div>

          {/* Stacked user cards below 768px */}
          <div className="md:hidden space-y-3">
            {usersList.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-4 text-xs text-gs-muted">
                No matching user accounts found.
              </div>
            ) : (
              usersList.map((u) => (
                <div
                  key={`mobile_user_${u.id}`}
                  className="rounded-xl border border-gs-border bg-gs-surface p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-gs-border">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono text-xs font-bold text-gs-green">#{u.id}</span>
                        <span className="text-sm font-bold text-gs-text break-words">
                          {u.displayName || 'Unnamed User'}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-gs-muted break-all">{u.email}</p>
                    </div>
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase shrink-0 ${
                        u.status === 'active'
                          ? 'bg-gs-success-bg text-gs-success-fg'
                          : 'bg-gs-error-bg text-gs-error-fg'
                      }`}
                    >
                      {u.status}
                    </span>
                  </div>

                  <dl className="space-y-1.5 text-xs">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-gs-muted">Role</dt>
                      <dd className="capitalize font-medium text-gs-text shrink-0">{u.role}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-gs-muted">Onboarded</dt>
                      <dd className="shrink-0">
                        {u.onboardingCompleted ? (
                          <span className="text-gs-success-fg font-medium">Completed</span>
                        ) : (
                          <span className="text-gs-muted italic">Pending</span>
                        )}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-gs-muted">Created</dt>
                      <dd className="text-gs-text tabular-nums shrink-0">
                        {new Date(u.createdAt).toLocaleDateString()}
                      </dd>
                    </div>
                  </dl>

                  {u.role !== 'admin' && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setTargetUser(u);
                          setActionReason('');
                        }}
                        className={`w-full min-h-11 px-4 py-2 rounded-full text-sm font-semibold transition border ${
                          u.status === 'active'
                            ? 'bg-gs-error-bg text-gs-error-fg border-gs-border'
                            : 'bg-gs-success-bg text-gs-success-fg border-gs-border'
                        }`}
                      >
                        {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs text-gs-muted">
              <thead className="bg-gs-bg text-gs-text uppercase font-semibold text-[11px] border-b border-gs-border">
                <tr>
                  <th className="p-3">User ID</th>
                  <th className="p-3">Name / Email</th>
                  <th className="p-3">Role</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Onboarded</th>
                  <th className="p-3">Created</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gs-border">
                {usersList.map((u) => (
                  <tr key={u.id} className="hover:bg-gs-bg/60 transition">
                    <td className="p-3 font-mono font-bold text-gs-green">#{u.id}</td>
                    <td className="p-3">
                      <div className="font-bold text-gs-text">{u.displayName || 'Unnamed User'}</div>
                      <div className="text-gs-muted font-mono text-[11px]">{u.email}</div>
                    </td>
                    <td className="p-3 capitalize font-medium text-gs-text">{u.role}</td>
                    <td className="p-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          u.status === 'active'
                            ? 'bg-gs-success-bg text-gs-success-fg'
                            : 'bg-gs-error-bg text-gs-error-fg'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="p-3">
                      {u.onboardingCompleted ? (
                        <span className="text-gs-success-fg font-medium">Completed</span>
                      ) : (
                        <span className="text-gs-muted italic">Pending</span>
                      )}
                    </td>
                    <td className="p-3 text-gs-muted tabular-nums">
                      {new Date(u.createdAt).toLocaleDateString()}
                    </td>
                    <td className="p-3 text-right">
                      {u.role !== 'admin' && (
                        <button
                          onClick={() => {
                            setTargetUser(u);
                            setActionReason('');
                          }}
                          className={`min-h-11 px-4 py-2 rounded-full text-xs font-semibold transition border ${
                            u.status === 'active'
                              ? 'bg-gs-error-bg text-gs-error-fg border-gs-border'
                              : 'bg-gs-success-bg text-gs-success-fg border-gs-border'
                          }`}
                        >
                          {u.status === 'active' ? 'Suspend' : 'Reactivate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2b. Community Thresholds (Admin Only) */}
      {activeTab === 'communities' && (
        <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 shadow-xs space-y-5">
          <div>
            <h2 className="text-base font-bold text-gs-text">
              Community Activation Thresholds
            </h2>
            <p className="text-xs text-gs-muted mt-0.5">
              Communities start in forming status with a default threshold of 20 confirmed members. Only a platform administrator can change a community&apos;s threshold, and it can never be lower than its minimum group size. Residents and extended members stay counted separately.
            </p>
          </div>

          {thresholdNotice && (
            <div
              role="status"
              className="rounded-xl border border-gs-border bg-gs-success-bg px-3.5 py-2.5 text-xs font-medium text-gs-success-fg flex items-center gap-2"
            >
              <CheckCircle className="w-4 h-4 text-gs-success-fg shrink-0" />
              <span>{thresholdNotice}</span>
            </div>
          )}

          {thresholdError && (
            <div
              role="alert"
              className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-gs-error-fg shrink-0" />
              <span>{thresholdError}</span>
            </div>
          )}

          {communitiesList.length === 0 ? (
            <div className="rounded-xl border border-gs-border bg-gs-bg p-6 text-xs text-gs-muted">
              No communities have been proposed yet.
            </div>
          ) : (
            <div className="space-y-3">
              {communitiesList.map(({ community, counters }) => {
                const resCnt = counters?.residentConfirmedCount ?? 0;
                const extCnt = counters?.extendedConfirmedCount ?? 0;
                const isEditing = editingCommunityId === community.id;
                const bothMeetMin =
                  resCnt >= community.minGroupSize && extCnt >= community.minGroupSize;

                return (
                  <div
                    key={community.id}
                    className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-gs-text">{community.name}</span>
                          <span className="rounded-full border border-gs-border bg-gs-surface px-2.5 py-0.5 text-[11px] font-semibold uppercase text-gs-text">
                            {community.communityKind}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase border border-gs-border ${
                              community.status === 'active'
                                ? 'bg-gs-success-bg text-gs-success-fg'
                                : 'bg-gs-warning-bg text-gs-warning-fg'
                            }`}
                          >
                            {community.status}
                          </span>
                        </div>
                        <p className="text-xs text-gs-muted">
                          {[community.village, community.district, community.region, community.country]
                            .filter(Boolean)
                            .join(', ')}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setThresholdError(null);
                          setThresholdNotice(null);
                          if (isEditing) {
                            setEditingCommunityId(null);
                          } else {
                            setEditingCommunityId(community.id);
                            setThresholdDraft(String(community.activationThreshold));
                            setThresholdReason('');
                          }
                        }}
                        className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text shrink-0 transition"
                      >
                        {isEditing ? 'Close' : 'Edit threshold'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs tabular-nums">
                      <div className="rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted">Threshold</p>
                        <p className="text-sm font-bold text-gs-text">
                          {community.activationThreshold}
                        </p>
                      </div>
                      <div className="rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted">Min group size</p>
                        <p className="text-sm font-bold text-gs-text">
                          {community.minGroupSize}
                        </p>
                      </div>
                      <div className="rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted">Progress</p>
                        <p className="text-sm font-bold text-gs-green">
                          {community.activationProgressPercent}%
                        </p>
                      </div>
                      <div className="rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted">Residents</p>
                        <p className="text-sm font-bold text-gs-text">
                          {resCnt}
                          {!bothMeetMin && (
                            <span className="ml-1 text-[10px] font-normal text-gs-muted">
                              (hidden to members)
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted">Extended</p>
                        <p className="text-sm font-bold text-gs-text">
                          {extCnt}
                          {!bothMeetMin && (
                            <span className="ml-1 text-[10px] font-normal text-gs-muted">
                              (hidden to members)
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    {isEditing && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setThresholdError(null);
                          setThresholdNotice(null);
                          const parsed = Number(thresholdDraft);
                          if (!Number.isFinite(parsed) || parsed < community.minGroupSize || parsed > 10000) {
                            setThresholdError(
                              `Threshold must be at least ${community.minGroupSize} (minimum group size) and at most 10,000.`,
                            );
                            return;
                          }
                          if (thresholdReason.trim().length < 3) {
                            setThresholdError('Enter a brief audit reason (at least 3 characters).');
                            return;
                          }
                          setThresholdSaving(true);
                          try {
                            const updated = await adminUpdateCommunityThresholdFs(
                              community.id,
                              parsed,
                              thresholdReason.trim(),
                            );
                            setThresholdNotice(
                              `Updated activation threshold for "${updated.name}" to ${updated.activationThreshold} (status: ${updated.status}).`,
                            );
                            setEditingCommunityId(null);
                            setThresholdReason('');
                            await fetchAllAdminData();
                          } catch (err) {
                            console.error('Could not update community threshold:', err);
                            setThresholdError(
                              "We couldn't update that threshold right now. Check the number and try again.",
                            );
                          } finally {
                            setThresholdSaving(false);
                          }
                        }}
                        className="rounded-xl border border-gs-border bg-gs-surface p-3.5 space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold uppercase text-gs-muted">
                              New activation threshold (min {community.minGroupSize})
                            </span>
                            <input
                              type="number"
                              min={community.minGroupSize}
                              max={10000}
                              required
                              value={thresholdDraft}
                              onChange={(e) => setThresholdDraft(e.target.value)}
                              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green tabular-nums"
                            />
                          </label>
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold uppercase text-gs-muted">
                              Operational audit reason
                            </span>
                            <input
                              type="text"
                              required
                              minLength={3}
                              value={thresholdReason}
                              onChange={(e) => setThresholdReason(e.target.value)}
                              placeholder="e.g. Verified small village readiness"
                              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                            />
                          </label>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingCommunityId(null)}
                            className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-bg transition"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={thresholdSaving}
                            className="min-h-11 px-5 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-50 transition"
                          >
                            {thresholdSaving ? 'Saving...' : 'Save threshold'}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. Trait Catalog & Pending Suggestions */}
      {activeTab === 'traits' && (
        <div className="space-y-6">
          {/* Category counts (7 allowed categories only) */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-gs-text">
                  Allowed Trait Catalog ({traitCatalog.length} active entries)
                </h2>
                <p className="text-xs text-gs-muted mt-0.5">
                  Limited strictly to Talent, Hobby, Skill, Passion, Language, Sport, and Craft. Faith, belief, values, cause, and personality categories are excluded.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border border-gs-border px-3 py-1 text-xs font-semibold shrink-0 ${
                  pendingTraitsCount > 0
                    ? 'bg-gs-warning-bg text-gs-warning-fg'
                    : 'bg-gs-bg text-gs-muted'
                }`}
              >
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>{pendingTraitsCount} pending suggestions</span>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {TRAIT_CATEGORIES.map((category) => {
                const count = traitCatalog.filter((c) => c.category === category).length;
                return (
                  <button
                    key={category}
                    type="button"
                    onClick={() =>
                      setCatalogCategoryFilter((prev) => (prev === category ? 'all' : category))
                    }
                    className={`min-h-11 p-3 rounded-xl border text-left transition ${
                      catalogCategoryFilter === category
                        ? 'border-gs-green bg-gs-green text-gs-surface'
                        : 'border-gs-border bg-gs-bg hover:bg-gs-field text-gs-text'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-semibold uppercase tracking-wide ${
                        catalogCategoryFilter === category ? 'text-gs-on-green-label' : 'text-gs-muted'
                      }`}
                    >
                      {TRAIT_CATEGORY_LABELS[category]}
                    </p>
                    <p className="text-xl font-bold mt-0.5 tabular-nums">{count}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pending Suggestions Queue */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 space-y-4">
            <div>
              <h2 className="text-base font-bold text-gs-text">
                Pending Catalog Suggestions ({pendingTraitSuggestions.length})
              </h2>
              <p className="text-xs text-gs-muted mt-0.5">
                Unmatched terms submitted by profile owners. Only the submitting user and admins can view pending suggestions until they are approved into the catalog or mapped as an alias.
              </p>
            </div>

            {traitReviewNotice && (
              <div
                role="status"
                className="rounded-xl border border-gs-border bg-gs-success-bg px-3.5 py-2.5 text-xs font-medium text-gs-success-fg flex items-center gap-2"
              >
                <CheckCircle className="w-4 h-4 text-gs-success-fg shrink-0" />
                <span>{traitReviewNotice}</span>
              </div>
            )}

            {pendingTraitSuggestions.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-5 text-xs text-gs-muted">
                No pending trait suggestions in the queue right now.
              </div>
            ) : (
              <div className="space-y-3">
                {pendingTraitSuggestions.map((suggestion) => (
                  <TraitSuggestionReviewCard
                    key={suggestion.id}
                    suggestion={suggestion}
                    catalog={traitCatalog}
                    onReviewed={async (message) => {
                      setTraitReviewNotice(message);
                      await fetchAllAdminData();
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Active Catalog Browser */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-gs-text">Catalog Entries &amp; Aliases</h2>
                <p className="text-xs text-gs-muted mt-0.5">
                  Search canonical traits and aliases across all 7 allowed categories.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 min-w-0 sm:flex-initial">
                  <Search className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Filter catalog or aliases..."
                    className="min-h-11 pl-9 pr-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-full focus:outline-none focus:ring-2 focus:ring-gs-green w-full sm:w-56"
                  />
                </div>
                {catalogCategoryFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setCatalogCategoryFilter('all')}
                    className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-bg shrink-0 transition"
                  >
                    All categories
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {filteredAdminCatalog.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-gs-border bg-gs-bg p-3 flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-gs-text">{entry.name}</span>
                      <span className="rounded-full border border-gs-border bg-gs-surface px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-gs-muted">
                        {TRAIT_CATEGORY_LABELS[entry.category]}
                      </span>
                    </div>
                    {entry.aliases.length > 0 && (
                      <p className="text-[11px] text-gs-muted mt-1">
                        Aliases: {entry.aliases.join(', ')}
                      </p>
                    )}
                  </div>
                  <span className="text-[10px] font-mono text-gs-muted shrink-0">
                    {entry.source === 'starter' ? 'starter' : 'catalog'}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Reviewed History */}
          {reviewedTraitSuggestions.length > 0 && (
            <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 space-y-3">
              <h2 className="text-base font-bold text-gs-text">
                Recently Reviewed Suggestions ({reviewedTraitSuggestions.length})
              </h2>
              <div className="space-y-2">
                {reviewedTraitSuggestions.slice(0, 20).map((sug) => (
                  <div
                    key={sug.id}
                    className="rounded-xl border border-gs-border bg-gs-bg px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0 break-words">
                      <span className="font-semibold text-gs-text">{sug.term}</span>
                      <span className="mx-1.5 text-gs-border">·</span>
                      <span className="text-gs-muted">{TRAIT_CATEGORY_LABELS[sug.category]}</span>
                      {sug.matchedTraitName && (
                        <>
                          <span className="mx-1.5 text-gs-border">→</span>
                          <span className="font-medium text-gs-success-fg">
                            {sug.matchedTraitName}
                          </span>
                        </>
                      )}
                      {sug.adminNote && (
                        <span className="ml-2 text-gs-muted">({sug.adminNote})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] shrink-0">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold uppercase ${
                          sug.status === 'rejected'
                            ? 'bg-gs-field text-gs-muted'
                            : 'bg-gs-success-bg text-gs-success-fg'
                        }`}
                      >
                        {sug.status}
                      </span>
                      <span className="text-gs-muted tabular-nums">
                        {sug.reviewedAt
                          ? new Date(sug.reviewedAt).toLocaleDateString()
                          : new Date(sug.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Activity Stream */}
      {activeTab === 'activity' && (
        <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-gs-text">Recent Platform Activity</h2>
              <p className="text-xs text-gs-muted mt-0.5">
                Filter high-level platform events by event type or keyword.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[160px] sm:flex-initial">
                <Search className="w-4 h-4 text-gs-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  placeholder="Search events..."
                  className="min-h-11 pl-9 pr-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-full focus:outline-none focus:ring-2 focus:ring-gs-green w-full sm:w-48"
                />
              </div>
              <select
                value={activityTypeFilter}
                onChange={(e) => setActivityTypeFilter(e.target.value)}
                aria-label="Filter activity by event type"
                className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-full focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                <option value="all">All event types ({activity.length})</option>
                {activityEventTypes.map((evType) => (
                  <option key={evType} value={evType}>
                    {evType}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredActivity.length === 0 ? (
            <div className="rounded-xl border border-gs-border bg-gs-bg p-5 text-xs text-gs-muted">
              No matching platform events found.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredActivity.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl bg-gs-bg border border-gs-border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center space-x-3 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-gs-green shrink-0"></span>
                    <div className="min-w-0 break-words">
                      <span className="font-mono font-bold text-gs-green mr-2">
                        {ev.eventType}
                      </span>
                      <span className="text-gs-text">{ev.eventDescription}</span>
                    </div>
                  </div>
                  <span className="text-gs-muted text-[11px] tabular-nums shrink-0">
                    {new Date(ev.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Admin Audit Logs (Filterable, Paginated, Exportable) */}
      {activeTab === 'logs' && (
        <div className="bg-gs-surface rounded-2xl border border-gs-border p-6 sm:p-8 shadow-xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start space-x-2.5">
              <FileText className="w-5 h-5 text-gs-green shrink-0 mt-0.5" />
              <div>
                <h2 className="text-base font-bold text-gs-text">Mandatory Access Audit Log</h2>
                <p className="text-xs text-gs-muted">
                  All administrative access, queries, and state changes are recorded with operator reason. Showing {paginatedLogs.length} of {logsTotalCount || paginatedLogs.length} records.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => exportAuditLogsFile('csv')}
                className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-xs font-semibold text-gs-text transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                onClick={() => exportAuditLogsFile('json')}
                className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-xs font-semibold text-gs-text transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON</span>
              </button>
            </div>
          </div>

          {/* Filters */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadAdminLogs(0, true);
            }}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 bg-gs-bg p-3.5 rounded-xl border border-gs-border"
          >
            <input
              type="text"
              value={logActionFilter}
              onChange={(e) => setLogActionFilter(e.target.value)}
              placeholder="Filter action (e.g. APPROVE)"
              aria-label="Filter logs by action"
              className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
            <select
              value={logResultFilter}
              onChange={(e) =>
                setLogResultFilter(e.target.value as 'ALL' | 'SUCCESS' | 'DENIED' | 'ERROR')
              }
              aria-label="Filter logs by result"
              className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              <option value="ALL">All results</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="DENIED">DENIED</option>
              <option value="ERROR">ERROR</option>
            </select>
            <input
              type="date"
              value={logDateFrom}
              onChange={(e) => setLogDateFrom(e.target.value)}
              aria-label="Filter logs from date"
              className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
            <input
              type="date"
              value={logDateTo}
              onChange={(e) => setLogDateTo(e.target.value)}
              aria-label="Filter logs to date"
              className="min-h-11 px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={logsLoadingMore}
                className="flex-1 min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-50 transition"
              >
                Apply
              </button>
              {(logActionFilter || logResultFilter !== 'ALL' || logDateFrom || logDateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setLogActionFilter('');
                    setLogResultFilter('ALL');
                    setLogDateFrom('');
                    setLogDateTo('');
                    void loadAdminLogs(0, true, {
                      actionFilter: '',
                      resultFilter: 'ALL',
                      dateFromIso: '',
                      dateToIso: '',
                    });
                  }}
                  className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-bg transition"
                >
                  Reset
                </button>
              )}
            </div>
          </form>

          {paginatedLogs.length === 0 && !logsLoadingMore ? (
            <div className="rounded-xl border border-gs-border bg-gs-bg p-5 text-xs text-gs-muted">
              No audit log entries match your filters.
            </div>
          ) : (
            <div className="space-y-2">
              {paginatedLogs.map((l, idx) => (
                <div
                  key={`${l.id}_${l.timestamp}_${idx}`}
                  className="p-3 rounded-xl border border-gs-border bg-gs-bg text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0 break-words space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-gs-text">{l.action}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          l.result === 'SUCCESS'
                            ? 'bg-gs-success-bg text-gs-success-fg'
                            : l.result === 'DENIED'
                              ? 'bg-gs-warning-bg text-gs-warning-fg'
                              : 'bg-gs-error-bg text-gs-error-fg'
                        }`}
                      >
                        {l.result}
                      </span>
                      {l.targetAccountCode && (
                        <span className="font-mono text-[11px] text-gs-muted">
                          {l.targetAccountCode}
                        </span>
                      )}
                    </div>
                    <p className="text-gs-muted">Reason: "{l.reason}"</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-gs-muted text-[11px] tabular-nums shrink-0">
                    <span>{l.adminEmail || `Admin #${l.adminUserId}`}</span>
                    <span>{new Date(l.timestamp).toLocaleString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {logsHasMore && (
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                disabled={logsLoadingMore}
                onClick={() => void loadAdminLogs(paginatedLogs.length, false)}
                className="min-h-11 px-6 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-xs font-semibold text-gs-text disabled:opacity-50 transition"
              >
                {logsLoadingMore ? 'Loading more...' : 'Load more audit logs'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mandatory Reason Modal for Suspend/Reactivate */}
      {targetUser && (
        <div className="fixed inset-0 z-50 bg-gs-text/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-gs-surface rounded-2xl shadow-xl border border-gs-border p-6 space-y-4">
            <div className="flex items-center space-x-2 text-gs-warning-fg">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-bold text-sm">Administrative Account Action</h3>
            </div>
            <p className="text-xs text-gs-muted">
              You are altering the account status of{' '}
              <strong className="text-gs-text">{targetUser.email}</strong> to{' '}
              <strong className="text-gs-text">
                {targetUser.status === 'active' ? 'suspended' : 'active'}
              </strong>
              . A clear operational justification is mandatory for compliance audit logs.
            </p>

            <div>
              <label className="block text-xs font-semibold text-gs-text uppercase mb-1">
                Operational Reason (Mandatory)
              </label>
              <textarea
                rows={3}
                required
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="e.g. Terms violation review or support reactivation request"
                className="w-full px-3 py-2 text-xs bg-gs-field border border-gs-border text-gs-text rounded-xl focus:ring-2 focus:ring-gs-green focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTargetUser(null)}
                className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs text-gs-text hover:bg-gs-bg font-semibold transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!actionReason.trim() || actionSubmitting}
                onClick={handleUpdateStatus}
                className="min-h-11 px-5 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-50 transition"
              >
                {actionSubmitting ? 'Recording...' : 'Confirm Action'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface TraitSuggestionReviewCardProps {
  suggestion: TraitSuggestionRecord;
  catalog: TraitCatalogEntry[];
  onReviewed: (message: string) => Promise<void>;
}

const TraitSuggestionReviewCard: React.FC<TraitSuggestionReviewCardProps> = ({
  suggestion,
  catalog,
  onReviewed,
}) => {
  const [mode, setMode] = useState<'approve_new' | 'merge_existing' | 'reject'>('approve_new');
  const [canonicalName, setCanonicalName] = useState(suggestion.term);
  const [category, setCategory] = useState<TraitCategory>(suggestion.category);
  const [aliasesInput, setAliasesInput] = useState('');
  const [targetTraitId, setTargetTraitId] = useState(() => catalog[0]?.id || '');
  const [adminNote, setAdminNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!targetTraitId && catalog.length > 0) {
      setTargetTraitId(catalog[0].id);
    }
  }, [catalog, targetTraitId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrMsg(null);
    try {
      const aliases = aliasesInput
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      await adminReviewTraitSuggestionFs({
        suggestionId: suggestion.id,
        decision: mode,
        canonicalName: canonicalName.trim(),
        category,
        aliases,
        targetTraitId,
        adminNote: adminNote.trim(),
      });
      const summaryMsg =
        mode === 'approve_new'
          ? `Added "${canonicalName.trim() || suggestion.term}" (${TRAIT_CATEGORY_LABELS[category]}) to the catalog.`
          : mode === 'merge_existing'
            ? `Mapped "${suggestion.term}" as an alias in the catalog.`
            : `Marked suggestion "${suggestion.term}" as not added.`;
      await onReviewed(summaryMsg);
    } catch (err) {
      console.error('Could not save trait review decision:', err);
      setErrMsg("We couldn't save that decision right now. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <Tag className="w-4 h-4 text-gs-green shrink-0" />
          <span className="text-sm font-bold text-gs-text">{suggestion.term}</span>
          <span className="rounded-full border border-gs-border bg-gs-surface px-2.5 py-0.5 text-[10px] font-semibold uppercase text-gs-muted">
            Suggested: {TRAIT_CATEGORY_LABELS[suggestion.category]}
          </span>
        </div>
        <span className="text-[11px] text-gs-muted tabular-nums">
          Submitted {new Date(suggestion.createdAt).toLocaleDateString()}
        </span>
      </div>

      {/* Action mode switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMode('approve_new')}
          className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'approve_new'
              ? 'bg-gs-green-tint border-gs-green text-gs-green'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Add to catalog</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('merge_existing')}
          className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'merge_existing'
              ? 'bg-gs-green-tint border-gs-green text-gs-green'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <Link2 className="w-3.5 h-3.5 shrink-0" />
          <span>Map as alias to existing</span>
        </button>
        <button
          type="button"
          onClick={() => setMode('reject')}
          className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
            mode === 'reject'
              ? 'bg-gs-error-bg border-gs-error-fg text-gs-error-fg'
              : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
          }`}
        >
          <XCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Do not add</span>
        </button>
      </div>

      {mode === 'approve_new' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-gs-text mb-1">
              Canonical name
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={canonicalName}
              onChange={(e) => setCanonicalName(e.target.value)}
              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gs-text mb-1">
              Allowed category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TraitCategory)}
              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              {TRAIT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {TRAIT_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-gs-text mb-1">
              Extra aliases (comma-separated)
            </label>
            <input
              type="text"
              value={aliasesInput}
              onChange={(e) => setAliasesInput(e.target.value)}
              placeholder="e.g. local name, alternate spelling"
              className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </div>
        </div>
      )}

      {mode === 'merge_existing' && (
        <div>
          <label className="block text-[11px] font-semibold text-gs-text mb-1">
            Add &ldquo;{suggestion.term}&rdquo; as an alias for:
          </label>
          <select
            value={targetTraitId}
            onChange={(e) => setTargetTraitId(e.target.value)}
            className="w-full min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
          >
            {catalog.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} ({TRAIT_CATEGORY_LABELS[entry.category]})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <input
          type="text"
          maxLength={240}
          value={adminNote}
          onChange={(e) => setAdminNote(e.target.value)}
          placeholder="Optional admin note..."
          className="flex-1 min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
        />
        <button
          type="submit"
          disabled={submitting}
          className={`min-h-11 px-5 py-2 rounded-full text-xs font-semibold disabled:opacity-60 shrink-0 transition ${
            mode === 'reject'
              ? 'bg-gs-error-fg text-gs-surface hover:opacity-95'
              : 'bg-gs-green text-gs-surface hover:opacity-95'
          }`}
        >
          {submitting
            ? 'Saving...'
            : mode === 'approve_new'
              ? 'Approve & Add to Catalog'
              : mode === 'merge_existing'
                ? 'Map Alias'
                : 'Reject Suggestion'}
        </button>
      </div>

      {errMsg && (
        <div
          role="alert"
          className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-gs-error-fg shrink-0" />
          <span>{errMsg}</span>
        </div>
      )}
    </form>
  );
};
