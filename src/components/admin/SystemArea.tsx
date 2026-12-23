import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Filter, Search, X } from 'lucide-react';
import { getAdminDashboardDataFs } from '../../lib/firestore-repo.ts';
import { adminListPaginatedLogsFs } from '../../lib/admin-repo.ts';
import type { AdminAccessLogEntry } from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';
import { AdminPlatformConfigPanel } from './AdminPlatformConfigPanel.tsx';
import { AdminAuditLogsPanel } from './AdminAuditLogsPanel.tsx';
import { AdminMobileAuthPanel } from './AdminMobileAuthPanel.tsx';

export type SystemSubSection = 'config' | 'mobile' | 'activity' | 'logs';

interface SystemAreaProps {
  subSection: SystemSubSection;
  onSubSectionChange: (next: SystemSubSection) => void;
  refreshNonce?: number;
  onConfigChanged?: () => Promise<void> | void;
}

export const SystemArea: React.FC<SystemAreaProps> = ({
  subSection,
  onSubSectionChange,
  refreshNonce = 0,
  onConfigChanged,
}) => {
  const { t } = useTranslation();

  // Directory users + activity stream (lazy-loaded on first open of config or activity)
  const [usersList, setUsersList] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [fallbackLogs, setFallbackLogs] = useState<any[]>([]);
  const [activityTypeFilter, setActivityTypeFilter] = useState<string>('all');
  const [activitySearch, setActivitySearch] = useState<string>('');
  const [activityFiltersOpen, setActivityFiltersOpen] = useState(false);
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

  // Refresh only the currently active System sub-section when the shared top-bar refresh runs
  useEffect(() => {
    if (!refreshNonce) return;
    if (subSection === 'config') {
      setConfigRefreshNonce((n) => n + 1);
      void loadDirectoryAndActivity();
    } else if (subSection === 'mobile') {
      setConfigRefreshNonce((n) => n + 1);
    } else if (subSection === 'activity') {
      void loadDirectoryAndActivity();
    } else {
      void loadAdminLogs(0, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshNonce]);

  const activityEventTypes = useMemo(() => {
    const types = new Set<string>();
    for (const ev of activity) {
      if (ev?.eventType) types.add(String(ev.eventType));
    }
    return Array.from(types).sort();
  }, [activity]);

  const showActivitySearchAndFilters =
    activity.length >= 6 || activitySearch.trim().length > 0 || activityTypeFilter !== 'all';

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
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-6 space-y-3">
      {/* Header: title and subtitle only (refresh lives in shared top bar) */}
      <div className="min-w-0">
        <h2 className="text-[24px] sm:text-[26px] font-bold leading-tight text-gs-text tracking-tight">
          {t('admin.system.title')}
        </h2>
        <p className="text-[13px] text-gs-muted mt-0.5">{t('admin.system.subtitle')}</p>
      </div>

      {/* Text-only underline tabs with hidden scrollbars */}
      <div
        role="tablist"
        aria-label={t('admin.system.title')}
        className="flex items-center gap-5 overflow-x-auto gs-no-scrollbar border-b border-gs-border -mx-4 px-4 sm:mx-0 sm:px-0"
      >
        {(
          [
            { id: 'config' as const, label: t('admin.system.chip.config') },
            { id: 'mobile' as const, label: 'Mobile & SMS' },
            { id: 'activity' as const, label: t('admin.system.chip.activity') },
            { id: 'logs' as const, label: t('admin.system.chip.logs') },
          ] as const
        ).map((sub) => {
          const isSelected = subSection === sub.id;
          return (
            <button
              key={sub.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onSubSectionChange(sub.id)}
              className={`min-h-11 py-2.5 text-[13px] whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 border-b-2 -mb-px transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gs-green ${
                isSelected
                  ? 'border-gs-green text-gs-green font-bold'
                  : 'border-transparent text-gs-muted font-medium hover:text-gs-text'
              }`}
            >
              <span>{sub.label}</span>
            </button>
          );
        })}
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

      {subSection === 'mobile' && (
        <AdminMobileAuthPanel
          refreshNonce={configRefreshNonce}
          onChanged={async () => {
            loadedLogsRef.current = false;
            await onConfigChanged?.();
          }}
        />
      )}

      {subSection === 'activity' && (
        <div className="space-y-3">
          {/* Search bar + single Filters button (shown when 6+ events or active search/filter) */}
          {showActivitySearchAndFilters && (
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0 flex items-center">
                <Search
                  className="w-[18px] h-[18px] text-gs-muted absolute left-4 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  placeholder={t('admin.system.activity.searchPlaceholder')}
                  aria-label={t('admin.system.activity.searchAria')}
                  className="w-full min-h-11 pl-11 pr-11 rounded-full bg-gs-field border border-transparent focus:border-gs-green text-sm text-gs-text placeholder:text-gs-muted focus:outline-none focus:ring-2 focus:ring-gs-green/25 transition"
                />
                {activitySearch && (
                  <button
                    type="button"
                    onClick={() => setActivitySearch('')}
                    aria-label={t('admin.system.activity.clearSearchAria')}
                    className="absolute right-0 h-11 w-11 rounded-full text-gs-muted hover:text-gs-text flex items-center justify-center"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActivityFiltersOpen(true)}
                aria-expanded={activityFiltersOpen}
                aria-label={t('admin.system.activity.filterAria')}
                className={`min-h-11 px-3.5 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition max-w-[44%] ${
                  activityTypeFilter !== 'all'
                    ? 'bg-gs-green-tint border-gs-green text-gs-green'
                    : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
                }`}
              >
                <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {activityTypeFilter !== 'all'
                    ? activityTypeFilter
                    : t('admin.system.activity.filtersButton')}
                </span>
              </button>
            </div>
          )}

          {filteredActivity.length === 0 ? (
            <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center text-xs text-gs-muted">
              {t('admin.system.activity.empty')}
            </div>
          ) : (
            <>
              {/* Stacked cards below 768px */}
              <div className="md:hidden space-y-3">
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

          {/* Event Type Filter Bottom Sheet */}
          {activityFiltersOpen && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="activity-filters-sheet-title"
              className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
              onClick={() => setActivityFiltersOpen(false)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full md:max-w-sm bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 shadow-xl max-h-[80dvh] flex flex-col"
              >
                <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden shrink-0" />
                <div className="flex items-center justify-between gap-2 shrink-0">
                  <h3 id="activity-filters-sheet-title" className="text-base font-bold text-gs-text">
                    {t('admin.system.activity.filtersSheetTitle')}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActivityFiltersOpen(false)}
                    aria-label={t('admin.system.activity.filtersCloseAria')}
                    className="h-11 w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
                <div className="space-y-1.5 overflow-y-auto">
                  <button
                    type="button"
                    onClick={() => {
                      setActivityTypeFilter('all');
                      setActivityFiltersOpen(false);
                    }}
                    className={`w-full min-h-11 px-4 rounded-xl border text-left flex items-center justify-between gap-3 text-sm transition tabular-nums ${
                      activityTypeFilter === 'all'
                        ? 'bg-gs-green-tint border-gs-green text-gs-green font-bold'
                        : 'bg-gs-surface border-gs-border text-gs-text font-medium hover:bg-gs-field'
                    }`}
                  >
                    <span>{t('admin.system.activity.allTypes', { count: activity.length })}</span>
                    {activityTypeFilter === 'all' && (
                      <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                  {activityEventTypes.map((evType) => {
                    const selected = activityTypeFilter === evType;
                    return (
                      <button
                        key={evType}
                        type="button"
                        onClick={() => {
                          setActivityTypeFilter(evType);
                          setActivityFiltersOpen(false);
                        }}
                        className={`w-full min-h-11 px-4 rounded-xl border text-left flex items-center justify-between gap-3 text-sm transition ${
                          selected
                            ? 'bg-gs-green-tint border-gs-green text-gs-green font-bold'
                            : 'bg-gs-surface border-gs-border text-gs-text font-medium hover:bg-gs-field'
                        }`}
                      >
                        <span className="break-words">{evType}</span>
                        {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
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
