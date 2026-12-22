import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw, Search } from 'lucide-react';
import { getAdminDashboardDataFs } from '../../lib/firestore-repo.ts';
import { adminListPaginatedLogsFs } from '../../lib/admin-repo.ts';
import type { AdminAccessLogEntry } from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';
import { AdminPlatformConfigPanel } from './AdminPlatformConfigPanel.tsx';
import { AdminAuditLogsPanel } from './AdminAuditLogsPanel.tsx';

export type SystemSubSection = 'config' | 'activity' | 'logs';

interface SystemAreaProps {
  subSection: SystemSubSection;
  onSubSectionChange: (next: SystemSubSection) => void;
  onConfigChanged?: () => Promise<void> | void;
}

export const SystemArea: React.FC<SystemAreaProps> = ({
  subSection,
  onSubSectionChange,
  onConfigChanged,
}) => {
  const { t } = useTranslation();

  // Directory users + activity stream (lazy-loaded on first open of config or activity)
  const [usersList, setUsersList] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [fallbackLogs, setFallbackLogs] = useState<any[]>([]);
  const [activityTypeFilter, setActivityTypeFilter] = useState<string>('all');
  const [activitySearch, setActivitySearch] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);
  const [configRefreshNonce, setConfigRefreshNonce] = useState(0);
  const loadedDirectoryRef = useRef(false);

  // Paginated audit logs (lazy-loaded on first open of logs sub-tab)
  const [paginatedLogs, setPaginatedLogs] = useState<AdminAccessLogEntry[]>([]);
  const [logsTotalCount, setLogsTotalCount] = useState<number>(0);
  const [logsHasMore, setLogsHasMore] = useState<boolean>(false);
  const [logsLoadingMore, setLogsLoadingMore] = useState<boolean>(false);
  const [logActionFilter, setLogActionFilter] = useState<string>('');
  const [logResultFilter, setLogResultFilter] = useState<'ALL' | 'SUCCESS' | 'DENIED' | 'ERROR'>(
    'ALL',
  );
  const [logDateFrom, setLogDateFrom] = useState<string>('');
  const [logDateTo, setLogDateTo] = useState<string>('');
  const loadedLogsRef = useRef(false);

  const loadDirectoryAndActivity = useCallback(async () => {
    try {
      const data = await getAdminDashboardDataFs('');
      setUsersList(data.usersList);
      setActivity(data.activity);
      setFallbackLogs(data.logs);
    } catch (err) {
      console.error('Failed to load system directory and activity:', err);
    }
  }, []);

  const loadAdminLogs = useCallback(
    async (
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
    },
    [logActionFilter, logResultFilter, logDateFrom, logDateTo],
  );

  useEffect(() => {
    if ((subSection === 'config' || subSection === 'activity') && !loadedDirectoryRef.current) {
      loadedDirectoryRef.current = true;
      void loadDirectoryAndActivity();
    }
    if (subSection === 'logs' && !loadedLogsRef.current) {
      loadedLogsRef.current = true;
      void loadAdminLogs(0, true);
    }
  }, [subSection, loadDirectoryAndActivity, loadAdminLogs]);

  const handleRefreshArea = useCallback(async () => {
    setRefreshing(true);
    try {
      if (subSection === 'config') {
        setConfigRefreshNonce((n) => n + 1);
        await loadDirectoryAndActivity();
      } else if (subSection === 'activity') {
        await loadDirectoryAndActivity();
      } else {
        await loadAdminLogs(0, true);
      }
    } finally {
      setRefreshing(false);
    }
  }, [subSection, loadDirectoryAndActivity, loadAdminLogs]);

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

  const exportAuditLogsFile = (format: 'csv' | 'json') => {
    const rows = paginatedLogs.length > 0 ? paginatedLogs : fallbackLogs;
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
      const header = [
        'timestamp',
        'action',
        'result',
        'adminEmail',
        'adminUserId',
        'targetAccountCode',
        'reason',
      ];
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
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-5 pb-6 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[26px] font-bold leading-tight text-gs-text tracking-tight">
            {t('admin.system.title')}
          </h2>
          <p className="text-xs text-gs-muted mt-0.5">{t('admin.system.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => void handleRefreshArea()}
          disabled={refreshing || (subSection === 'logs' && logsLoadingMore)}
          aria-label={t('admin.system.refreshAria')}
          className="h-11 w-11 rounded-full border border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field inline-flex items-center justify-center shrink-0 transition disabled:opacity-60"
        >
          <RotateCw
            className={`w-[18px] h-[18px] ${
              refreshing || (subSection === 'logs' && logsLoadingMore) ? 'animate-spin' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      </div>

      <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
        {(
          [
            { id: 'config' as const, label: t('admin.system.chip.config') },
            { id: 'activity' as const, label: t('admin.system.chip.activity') },
            { id: 'logs' as const, label: t('admin.system.chip.logs') },
          ] as const
        ).map((sub) => (
          <button
            key={sub.id}
            type="button"
            onClick={() => onSubSectionChange(sub.id)}
            className={`min-h-11 px-4 rounded-full text-[13px] font-semibold border whitespace-nowrap shrink-0 transition ${
              subSection === sub.id
                ? 'bg-gs-green text-gs-surface border-gs-green'
                : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-field'
            }`}
          >
            {sub.label}
          </button>
        ))}
      </div>

      {subSection === 'config' && (
        <AdminPlatformConfigPanel
          usersList={usersList}
          refreshNonce={configRefreshNonce}
          onChanged={async () => {
            await loadDirectoryAndActivity();
            await onConfigChanged?.();
          }}
        />
      )}

      {subSection === 'activity' && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-gs-muted absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={activitySearch}
                onChange={(e) => setActivitySearch(e.target.value)}
                placeholder={t('admin.system.activity.searchPlaceholder')}
                aria-label={t('admin.system.activity.searchAria')}
                className="w-full min-h-11 pl-10 pr-4 py-2 rounded-full bg-gs-field border border-transparent focus:border-gs-green text-sm text-gs-text placeholder:text-gs-muted focus:outline-none focus:ring-2 focus:ring-gs-green/25 transition"
              />
            </div>
            <select
              value={activityTypeFilter}
              onChange={(e) => setActivityTypeFilter(e.target.value)}
              aria-label={t('admin.system.activity.filterAria')}
              className="w-full sm:w-64 min-h-11 px-4 py-2 rounded-full bg-gs-field border border-transparent focus:border-gs-green text-[13px] font-semibold text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green/25"
            >
              <option value="all">
                {t('admin.system.activity.allTypes', { count: activity.length })}
              </option>
              {activityEventTypes.map((evType) => (
                <option key={evType} value={evType}>
                  {evType}
                </option>
              ))}
            </select>
          </div>

          {filteredActivity.length === 0 ? (
            <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center text-xs text-gs-muted">
              {t('admin.system.activity.empty')}
            </div>
          ) : (
            <>
              {/* Stacked cards below 768px */}
              <div className="md:hidden space-y-2.5">
                {filteredActivity.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="inline-flex px-2.5 py-0.5 rounded-full bg-gs-green-tint text-gs-green text-[11px] font-bold break-words">
                        {ev.eventType}
                      </span>
                      <span className="text-xs text-gs-muted tabular-nums shrink-0">
                        {new Date(ev.createdAt).toLocaleString(undefined, {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-[13px] text-gs-text break-words">{ev.eventDescription}</p>
                  </div>
                ))}
              </div>

              {/* Multi-column desktop table (>= 768px) */}
              <div className="hidden md:block bg-gs-surface rounded-2xl border border-gs-border overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-gs-muted">
                    <thead className="bg-gs-bg text-gs-text uppercase font-semibold text-[11px] border-b border-gs-border">
                      <tr>
                        <th className="p-3.5 whitespace-nowrap">
                          {t('admin.system.activity.colTimestamp')}
                        </th>
                        <th className="p-3.5 whitespace-nowrap">
                          {t('admin.system.activity.colEventType')}
                        </th>
                        <th className="p-3.5">{t('admin.system.activity.colDescription')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gs-border">
                      {filteredActivity.map((ev) => (
                        <tr key={`table_${ev.id}`} className="hover:bg-gs-bg/60 transition">
                          <td className="p-3.5 whitespace-nowrap tabular-nums text-gs-muted">
                            {new Date(ev.createdAt).toLocaleString(undefined, {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="p-3.5 whitespace-nowrap">
                            <span className="inline-flex px-2.5 py-0.5 rounded-full bg-gs-green-tint text-gs-green text-[11px] font-bold">
                              {ev.eventType}
                            </span>
                          </td>
                          <td className="p-3.5 text-gs-text break-words">
                            {ev.eventDescription}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {subSection === 'logs' && (
        <AdminAuditLogsPanel
          logs={paginatedLogs}
          totalCount={logsTotalCount}
          hasMore={logsHasMore}
          loadingMore={logsLoadingMore}
          filters={{
            actionFilter: logActionFilter,
            resultFilter: logResultFilter,
            dateFromIso: logDateFrom,
            dateToIso: logDateTo,
          }}
          onApplyFilters={async (next) => {
            setLogActionFilter(next.actionFilter);
            setLogResultFilter(next.resultFilter);
            setLogDateFrom(next.dateFromIso);
            setLogDateTo(next.dateToIso);
            await loadAdminLogs(0, true, next);
          }}
          onLoadMore={() => loadAdminLogs(paginatedLogs.length, false)}
          onExport={exportAuditLogsFile}
        />
      )}
    </div>
  );
};
