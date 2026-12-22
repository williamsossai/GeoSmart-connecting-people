import React, { useEffect, useState } from 'react';
import { Download, Filter, X } from 'lucide-react';
import type { AdminAccessLogEntry } from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

export type AuditLogResultFilter = 'ALL' | 'SUCCESS' | 'DENIED' | 'ERROR';

export interface AuditLogFilterValues {
  actionFilter: string;
  resultFilter: AuditLogResultFilter;
  dateFromIso: string;
  dateToIso: string;
}

interface AdminAuditLogsPanelProps {
  logs: AdminAccessLogEntry[];
  totalCount: number;
  hasMore: boolean;
  loadingMore: boolean;
  filters: AuditLogFilterValues;
  onApplyFilters: (next: AuditLogFilterValues) => Promise<void> | void;
  onLoadMore: () => Promise<void> | void;
  onExport: (format: 'csv' | 'json') => void;
}

function formatAuditTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminAuditLogsPanel: React.FC<AdminAuditLogsPanelProps> = ({
  logs,
  totalCount,
  hasMore,
  loadingMore,
  filters,
  onApplyFilters,
  onLoadMore,
  onExport,
}) => {
  const { t } = useTranslation();
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const [exportSheetOpen, setExportSheetOpen] = useState(false);

  // Draft values inside the Filters sheet
  const [draftAction, setDraftAction] = useState(filters.actionFilter);
  const [draftResult, setDraftResult] = useState<AuditLogResultFilter>(filters.resultFilter);
  const [draftFrom, setDraftFrom] = useState(filters.dateFromIso);
  const [draftTo, setDraftTo] = useState(filters.dateToIso);

  useEffect(() => {
    if (filtersSheetOpen) {
      setDraftAction(filters.actionFilter);
      setDraftResult(filters.resultFilter);
      setDraftFrom(filters.dateFromIso);
      setDraftTo(filters.dateToIso);
    }
  }, [filtersSheetOpen, filters]);

  const formatResultLabel = (result?: string): string => {
    if (result === 'DENIED') return t('admin.system.logs.filterResultDenied');
    if (result === 'ERROR') return t('admin.system.logs.filterResultError');
    return t('admin.system.logs.filterResultSuccess');
  };

  const activeFilterCount =
    (filters.actionFilter.trim() ? 1 : 0) +
    (filters.resultFilter !== 'ALL' ? 1 : 0) +
    (filters.dateFromIso ? 1 : 0) +
    (filters.dateToIso ? 1 : 0);

  const handleApplySheet = (e: React.FormEvent) => {
    e.preventDefault();
    setFiltersSheetOpen(false);
    void onApplyFilters({
      actionFilter: draftAction,
      resultFilter: draftResult,
      dateFromIso: draftFrom,
      dateToIso: draftTo,
    });
  };

  const handleClearFilters = () => {
    setDraftAction('');
    setDraftResult('ALL');
    setDraftFrom('');
    setDraftTo('');
    setFiltersSheetOpen(false);
    void onApplyFilters({
      actionFilter: '',
      resultFilter: 'ALL',
      dateFromIso: '',
      dateToIso: '',
    });
  };

  const displayTotal = totalCount || logs.length;

  return (
    <div className="space-y-3">
      {/* Top 2-button toolbar matching AuditLogs.dc.html: Filters + Export */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setFiltersSheetOpen(true)}
          className={`flex-1 sm:flex-initial min-h-11 px-4 rounded-full border text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition ${
            activeFilterCount > 0
              ? 'border-gs-green bg-gs-green-tint text-gs-green'
              : 'border-gs-border bg-gs-surface text-gs-green hover:bg-gs-field'
          }`}
        >
          <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('admin.system.logs.filters')}</span>
          {activeFilterCount > 0 && (
            <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gs-green text-gs-surface text-[11px] font-bold inline-flex items-center justify-center tabular-nums">
              {activeFilterCount}
            </span>
          )}
        </button>

        {/* Export button (opens CSV / JSON chooser) */}
        <div className="relative flex-1 sm:flex-initial">
          <button
            type="button"
            aria-expanded={exportSheetOpen}
            aria-haspopup="menu"
            onClick={() => setExportSheetOpen((prev) => !prev)}
            className="w-full min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-green text-[13px] font-bold inline-flex items-center justify-center gap-1.5 hover:bg-gs-field transition"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{t('admin.system.logs.export')}</span>
          </button>

          {exportSheetOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setExportSheetOpen(false)}
                aria-hidden="true"
              />
              <div
                role="menu"
                className="absolute right-0 mt-2 w-48 z-50 rounded-2xl border border-gs-border bg-gs-surface shadow-lg p-1.5 space-y-1"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportSheetOpen(false);
                    onExport('csv');
                  }}
                  className="w-full min-h-11 px-3.5 rounded-xl text-left text-xs font-semibold text-gs-text hover:bg-gs-field inline-flex items-center gap-2 transition"
                >
                  <Download className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                  <span>{t('admin.system.logs.exportCsv')}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportSheetOpen(false);
                    onExport('json');
                  }}
                  className="w-full min-h-11 px-3.5 rounded-xl text-left text-xs font-semibold text-gs-text hover:bg-gs-field inline-flex items-center gap-2 transition"
                >
                  <Download className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                  <span>{t('admin.system.logs.exportJson')}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Active filter strip (when any filter is applied) */}
      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {filters.actionFilter.trim() && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-gs-surface border border-gs-border text-gs-text">
              {t('admin.system.logs.chipAction', { value: filters.actionFilter.trim() })}
            </span>
          )}
          {filters.resultFilter !== 'ALL' && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-gs-surface border border-gs-border text-gs-text">
              {t('admin.system.logs.chipResult', {
                value: formatResultLabel(filters.resultFilter),
              })}
            </span>
          )}
          {filters.dateFromIso && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-gs-surface border border-gs-border text-gs-text tabular-nums">
              {t('admin.system.logs.chipFrom', { value: filters.dateFromIso })}
            </span>
          )}
          {filters.dateToIso && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-gs-surface border border-gs-border text-gs-text tabular-nums">
              {t('admin.system.logs.chipTo', { value: filters.dateToIso })}
            </span>
          )}
          <button
            type="button"
            onClick={handleClearFilters}
            className="min-h-11 px-3 text-xs font-semibold text-gs-green hover:underline"
          >
            {t('admin.system.logs.clearFilters')}
          </button>
        </div>
      )}

      {/* Entry count line matching AuditLogs.dc.html */}
      <p className="text-xs text-gs-muted tabular-nums">
        {t(
          displayTotal === 1
            ? 'admin.system.logs.showingSingular'
            : 'admin.system.logs.showingPlural',
          { shown: logs.length, total: displayTotal },
        )}
      </p>

      {/* Log entries: stacked cards below 768px, multi-column table at md (>= 768px) */}
      {logs.length === 0 && !loadingMore ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center text-xs text-gs-muted">
          {t('admin.system.logs.empty')}
        </div>
      ) : (
        <>
          <div className="md:hidden space-y-2.5">
            {logs.map((l, idx) => {
              const isSuccess = l.result === 'SUCCESS' || !l.result;
              const adminLabel =
                l.adminEmail ||
                t('admin.system.logs.adminFallback', { id: l.adminUserId ?? '' });
              return (
                <div
                  key={`${l.id}_${l.timestamp}_${idx}`}
                  className="rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3 space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-[13px] font-bold text-gs-text break-words min-w-0">
                      {l.action}
                    </div>
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                        isSuccess
                          ? 'bg-gs-success-bg text-gs-success-fg'
                          : 'bg-gs-error-bg text-gs-error-fg'
                      }`}
                    >
                      {formatResultLabel(l.result)}
                    </span>
                  </div>
                  <div className="text-xs text-gs-muted break-all">
                    {adminLabel}
                    {l.targetAccountCode ? ` · ${l.targetAccountCode}` : ''}
                  </div>
                  <div className="text-xs text-gs-muted break-words tabular-nums">
                    {formatAuditTimestamp(l.timestamp)}
                    {l.reason ? ` · ${l.reason}` : ''}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block bg-gs-surface rounded-2xl border border-gs-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-gs-muted">
                <thead className="bg-gs-bg text-gs-text uppercase font-semibold text-[11px] border-b border-gs-border">
                  <tr>
                    <th className="p-3.5 whitespace-nowrap">
                      {t('admin.system.logs.colTimestamp')}
                    </th>
                    <th className="p-3.5">{t('admin.system.logs.colAction')}</th>
                    <th className="p-3.5 whitespace-nowrap">
                      {t('admin.system.logs.colResult')}
                    </th>
                    <th className="p-3.5">{t('admin.system.logs.colAdmin')}</th>
                    <th className="p-3.5 whitespace-nowrap">
                      {t('admin.system.logs.colTarget')}
                    </th>
                    <th className="p-3.5">{t('admin.system.logs.colReason')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gs-border">
                  {logs.map((l, idx) => {
                    const isSuccess = l.result === 'SUCCESS' || !l.result;
                    const adminLabel =
                      l.adminEmail ||
                      t('admin.system.logs.adminFallback', { id: l.adminUserId ?? '' });
                    return (
                      <tr
                        key={`table_${l.id}_${l.timestamp}_${idx}`}
                        className="hover:bg-gs-bg/60 transition align-top"
                      >
                        <td className="p-3.5 whitespace-nowrap tabular-nums text-gs-muted">
                          {formatAuditTimestamp(l.timestamp)}
                        </td>
                        <td className="p-3.5 font-semibold text-gs-text break-words">
                          {l.action}
                        </td>
                        <td className="p-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              isSuccess
                                ? 'bg-gs-success-bg text-gs-success-fg'
                                : 'bg-gs-error-bg text-gs-error-fg'
                            }`}
                          >
                            {formatResultLabel(l.result)}
                          </span>
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-gs-text break-all">
                          {adminLabel}
                        </td>
                        <td className="p-3.5 font-mono text-[11px] text-gs-muted whitespace-nowrap">
                          {l.targetAccountCode || '—'}
                        </td>
                        <td className="p-3.5 text-gs-text break-words">{l.reason || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {hasMore && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void onLoadMore()}
            className="min-h-11 px-6 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-field text-xs font-semibold text-gs-text disabled:opacity-50 transition"
          >
            {loadingMore ? t('admin.system.logs.loadingMore') : t('admin.system.logs.loadMore')}
          </button>
        </div>
      )}

      {/* Filters Bottom Sheet matching AuditFilters.dc.html */}
      {filtersSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-filters-sheet-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={() => setFiltersSheetOpen(false)}
        >
          <form
            onSubmit={handleApplySheet}
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4 shadow-xl max-h-[90dvh] overflow-y-auto"
          >
            <div
              aria-hidden="true"
              className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden"
            />

            <div className="flex items-center justify-between gap-2">
              <h3 id="audit-filters-sheet-title" className="text-lg font-bold text-gs-text">
                {t('admin.system.logs.filters')}
              </h3>
              <button
                type="button"
                onClick={() => setFiltersSheetOpen(false)}
                aria-label={t('admin.system.logs.closeFiltersAria')}
                className="min-h-11 min-w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Action input */}
            <div>
              <label
                htmlFor="audit-filter-action"
                className="block text-xs font-semibold text-gs-text mb-1.5"
              >
                {t('admin.system.logs.filterActionLabel')}
              </label>
              <input
                id="audit-filter-action"
                type="text"
                value={draftAction}
                onChange={(e) => setDraftAction(e.target.value)}
                placeholder={t('admin.system.logs.filterActionPlaceholder')}
                className="w-full min-h-11 px-3 py-2 text-[13px] bg-gs-field border border-transparent focus:border-gs-green text-gs-text placeholder:text-gs-muted rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green/25"
              />
            </div>

            {/* Result pill selector (2-column grid at 390px) */}
            <div>
              <span className="block text-xs font-semibold text-gs-text mb-1.5">
                {t('admin.system.logs.filterResultLabel')}
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'ALL' as const, label: t('admin.system.logs.filterResultAll') },
                    { id: 'SUCCESS' as const, label: t('admin.system.logs.filterResultSuccess') },
                    { id: 'DENIED' as const, label: t('admin.system.logs.filterResultDenied') },
                    { id: 'ERROR' as const, label: t('admin.system.logs.filterResultError') },
                  ] as const
                ).map((opt) => {
                  const selected = draftResult === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDraftResult(opt.id)}
                      className={`min-h-11 px-3 rounded-full text-xs font-semibold border transition ${
                        selected
                          ? 'bg-gs-green text-gs-surface border-gs-green'
                          : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-field'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Date range: From & To */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="min-w-0">
                <label
                  htmlFor="audit-filter-from"
                  className="block text-xs font-semibold text-gs-text mb-1.5"
                >
                  {t('admin.system.logs.filterFrom')}
                </label>
                <input
                  id="audit-filter-from"
                  type="date"
                  value={draftFrom}
                  onChange={(e) => setDraftFrom(e.target.value)}
                  className="w-full min-w-0 min-h-11 px-3 py-2 text-[13px] bg-gs-field border border-transparent focus:border-gs-green text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green/25"
                />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor="audit-filter-to"
                  className="block text-xs font-semibold text-gs-text mb-1.5"
                >
                  {t('admin.system.logs.filterTo')}
                </label>
                <input
                  id="audit-filter-to"
                  type="date"
                  value={draftTo}
                  onChange={(e) => setDraftTo(e.target.value)}
                  className="w-full min-w-0 min-h-11 px-3 py-2 text-[13px] bg-gs-field border border-transparent focus:border-gs-green text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green/25"
                />
              </div>
            </div>

            {/* Footer actions: Clear + Show results */}
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleClearFilters}
                className="flex-1 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-sm font-bold text-gs-text hover:bg-gs-field transition"
              >
                {t('admin.system.logs.clear')}
              </button>
              <button
                type="submit"
                disabled={loadingMore}
                className="flex-[2] min-h-11 px-5 rounded-full bg-gs-green text-gs-surface text-sm font-bold hover:opacity-95 disabled:opacity-60 transition"
              >
                {t('admin.system.logs.showResults')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
