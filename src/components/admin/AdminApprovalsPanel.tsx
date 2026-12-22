import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Filter,
  X,
} from 'lucide-react';
import {
  adminListModerationReportsFs,
  adminListPendingPlaceFactsFs,
  adminListPendingResourcesAndOpportunitiesFs,
  adminResolveModerationReportFs,
  adminReviewQueuedPlaceFactFs,
  adminReviewQueuedResourceFs,
} from '../../lib/admin-repo.ts';
import type {
  AdminPendingOpportunityItem,
  AdminPendingPlaceFactItem,
  AdminPendingResourceItem,
  ModerationReportRecord,
  ModerationReportStatus,
} from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

interface AdminApprovalsPanelProps {
  refreshNonce?: number;
  onQueueMutated?: () => Promise<void> | void;
}

function formatShortTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export const AdminApprovalsPanel: React.FC<AdminApprovalsPanelProps> = ({
  refreshNonce = 0,
  onQueueMutated,
}) => {
  const { t } = useTranslation();
  const [subView, setSubView] = useState<'reports' | 'facts' | 'resources'>('reports');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [facts, setFacts] = useState<AdminPendingPlaceFactItem[]>([]);
  const [resources, setResources] = useState<AdminPendingResourceItem[]>([]);
  const [opportunities, setOpportunities] = useState<AdminPendingOpportunityItem[]>([]);
  const [reports, setReports] = useState<ModerationReportRecord[]>([]);
  const [openReportsCount, setOpenReportsCount] = useState(0);
  const [reportFilter, setReportFilter] = useState<'all' | ModerationReportStatus>('open');
  const [reportFiltersOpen, setReportFiltersOpen] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [verifyFactById, setVerifyFactById] = useState<Record<string, boolean>>({});

  const loadAllQueues = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [factsRes, resOppRes, reportsRes, openReportsRes] = await Promise.all([
        adminListPendingPlaceFactsFs().catch(() => [] as AdminPendingPlaceFactItem[]),
        adminListPendingResourcesAndOpportunitiesFs().catch(() => ({
          resources: [] as AdminPendingResourceItem[],
          opportunities: [] as AdminPendingOpportunityItem[],
        })),
        adminListModerationReportsFs(reportFilter).catch(() => [] as ModerationReportRecord[]),
        reportFilter === 'open'
          ? Promise.resolve<ModerationReportRecord[] | null>(null)
          : adminListModerationReportsFs('open').catch(() => [] as ModerationReportRecord[]),
      ]);
      setFacts(factsRes);
      setResources(resOppRes.resources);
      setOpportunities(resOppRes.opportunities);
      setReports(reportsRes);
      if (reportFilter === 'open') {
        setOpenReportsCount(reportsRes.filter((r) => r.status === 'open').length);
      } else if (openReportsRes) {
        setOpenReportsCount(openReportsRes.length);
      }
    } catch {
      setErrorMsg(t('admin.content.approvals.loadError'));
    } finally {
      setLoading(false);
    }
  }, [reportFilter, t]);

  useEffect(() => {
    void loadAllQueues();
  }, [loadAllQueues, refreshNonce]);

  const handleFactDecision = async (
    fact: AdminPendingPlaceFactItem,
    decision: 'approve' | 'reject',
  ) => {
    const awardCommunityVerified =
      decision === 'approve' ? (verifyFactById[fact.id] ?? true) : false;
    setBusyId(fact.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminReviewQueuedPlaceFactFs({
        placeId: fact.placeId,
        factId: fact.id,
        decision,
        awardCommunityVerified,
        reason: notesById[fact.id] || '',
      });
      setNoticeMsg(
        t(
          decision === 'approve'
            ? 'admin.content.approvals.factApproved'
            : 'admin.content.approvals.factRejected',
          { title: fact.title, place: fact.placeName },
        ),
      );
      await loadAllQueues();
      await onQueueMutated?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('admin.content.approvals.factError'),
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleResourceDecision = async (
    item: AdminPendingResourceItem,
    decision: 'approve' | 'return',
  ) => {
    const note = (notesById[item.id] || '').trim();
    if (decision === 'return' && note.length < 3) {
      setErrorMsg(t('admin.content.approvals.resourceReturnNoteRequired'));
      return;
    }
    setBusyId(item.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminReviewQueuedResourceFs({
        communityId: item.communityId,
        resourceId: item.id,
        decision,
        note,
      });
      setNoticeMsg(
        t(
          decision === 'approve'
            ? 'admin.content.approvals.resourcePublished'
            : 'admin.content.approvals.resourceReturned',
          { title: item.title, community: item.communityName },
        ),
      );
      await loadAllQueues();
      await onQueueMutated?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('admin.content.approvals.resourceError'),
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleResolveReport = async (
    report: ModerationReportRecord,
    status: Exclude<ModerationReportStatus, 'open'>,
  ) => {
    const note = (notesById[report.id] || '').trim();
    if (note.length < 3) {
      setErrorMsg(t('admin.content.approvals.reportNoteRequired'));
      return;
    }
    setBusyId(report.id);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await adminResolveModerationReportFs({
        reportId: report.id,
        status,
        resolutionNote: note,
      });
      setNoticeMsg(
        t('admin.content.approvals.reportUpdated', { id: report.id, status }),
      );
      await loadAllQueues();
      await onQueueMutated?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('admin.content.approvals.reportError'),
      );
    } finally {
      setBusyId(null);
    }
  };

  const reportFilterOptions: Array<{
    id: 'all' | ModerationReportStatus;
    label: string;
  }> = [
    { id: 'open', label: t('admin.content.approvals.filterOpen') },
    { id: 'reviewed', label: t('admin.content.approvals.filterReviewed') },
    { id: 'actioned', label: t('admin.content.approvals.filterActioned') },
    { id: 'dismissed', label: t('admin.content.approvals.filterDismissed') },
    { id: 'all', label: t('admin.content.approvals.filterAll') },
  ];

  const activeReportFilterOption = reportFilterOptions.find((o) => o.id === reportFilter);

  const queueTabs = [
    {
      id: 'reports' as const,
      label: t('admin.content.approvals.tabReports'),
      count: openReportsCount,
      tone: 'warning' as const,
    },
    {
      id: 'facts' as const,
      label: t('admin.content.approvals.tabPlaceFacts'),
      count: facts.length,
      tone: 'green' as const,
    },
    {
      id: 'resources' as const,
      label: t('admin.content.approvals.tabResources'),
      count: resources.length,
      tone: 'green' as const,
    },
  ];

  const reportsCountLabel =
    reports.length === 1
      ? t('admin.content.approvals.reportsCountSingular', { count: reports.length })
      : t('admin.content.approvals.reportsCountPlural', { count: reports.length });

  return (
    <div className="space-y-3">
      {/* Full-width 3-column segmented control: fits 390px cleanly without clipping */}
      <div
        role="tablist"
        aria-label={t('admin.content.approvals.tabListAria')}
        className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-gs-field border border-gs-border/60"
      >
        {queueTabs.map((item) => {
          const active = subView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubView(item.id)}
              className={`min-h-11 px-1.5 rounded-xl text-[12px] sm:text-[13px] whitespace-nowrap inline-flex items-center justify-center gap-1.5 transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gs-green ${
                active
                  ? 'bg-gs-surface text-gs-text font-bold shadow-xs border border-gs-border/70'
                  : 'text-gs-muted font-medium hover:text-gs-text border border-transparent'
              }`}
            >
              <span>{item.label}</span>
              {item.count > 0 && (
                <span
                  className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] leading-none font-bold inline-flex items-center justify-center tabular-nums shrink-0 ${
                    item.tone === 'warning'
                      ? 'bg-gs-warning-bg text-gs-warning-fg'
                      : 'bg-gs-green-tint text-gs-green'
                  }`}
                >
                  {item.count > 99 ? '99+' : item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {noticeMsg && (
        <div
          role="status"
          className="rounded-xl border border-gs-border bg-gs-success-bg px-4 py-3 text-xs font-medium text-gs-success-fg flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="break-words">{noticeMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-gs-border bg-gs-error-bg px-4 py-3 text-xs font-medium text-gs-error-fg flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="break-words">{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 sm:p-4 space-y-3 animate-pulse"
            >
              <div className="h-5 w-28 rounded-full bg-gs-field" />
              <div className="h-4 w-56 rounded bg-gs-field" />
              <div className="h-3 w-48 rounded bg-gs-field" />
              <div className="flex gap-2 pt-1">
                <div className="flex-1 h-11 rounded-full bg-gs-field" />
                <div className="flex-1 h-11 rounded-full bg-gs-field" />
              </div>
            </div>
          ))}
        </div>
      ) : subView === 'reports' ? (
        <div className="space-y-3">
          {/* Clean single-line toolbar: count on left, filter sheet button on right */}
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-gs-muted tabular-nums min-w-0 truncate">
              {reportsCountLabel}
            </p>
            <button
              type="button"
              onClick={() => setReportFiltersOpen(true)}
              aria-expanded={reportFiltersOpen}
              aria-label={t('admin.content.approvals.filterReportsAria')}
              className={`min-h-11 px-3.5 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition ${
                reportFilter !== 'open'
                  ? 'bg-gs-green-tint border-gs-green text-gs-green'
                  : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
              }`}
            >
              <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {activeReportFilterOption
                  ? activeReportFilterOption.label
                  : t('admin.content.approvals.filtersButton')}
              </span>
            </button>
          </div>

          {reports.length === 0 ? (
            <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
              <div
                aria-hidden="true"
                className="w-9 h-9 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center mx-auto"
              >
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-gs-text">
                {t('admin.content.approvals.reportsEmptyTitle')}
              </p>
              <p className="text-xs text-gs-muted">
                {t('admin.content.approvals.reportsEmpty')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((rep) => {
                const formattedDate = formatShortTimestamp(rep.createdAt);
                return (
                  <article
                    key={rep.id}
                    className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 sm:p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gs-warning-bg text-gs-warning-fg">
                        {t('admin.content.approvals.moderationReportBadge')}
                      </span>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full capitalize ${
                          rep.status === 'open'
                            ? 'bg-gs-warning-bg text-gs-warning-fg'
                            : 'bg-gs-success-bg text-gs-success-fg'
                        }`}
                      >
                        {rep.status}
                      </span>
                    </div>

                    <div className="space-y-0.5">
                      <p className="text-[15px] font-bold text-gs-text leading-snug">
                        {rep.targetKind === 'wall_post'
                          ? t('admin.content.approvals.reportWallPost')
                          : t('admin.content.approvals.reportNotice')}
                      </p>
                      <p className="text-xs text-gs-muted break-words">
                        {formattedDate
                          ? t('admin.content.approvals.reportedMeta', {
                              date: formattedDate,
                              reason: rep.reason,
                              scope: rep.scopeCode,
                            })
                          : t('admin.content.approvals.reportedMetaNoDate', {
                              reason: rep.reason,
                              scope: rep.scopeCode,
                            })}
                      </p>
                    </div>

                    {rep.reporterNote && (
                      <p className="text-xs text-gs-text bg-gs-bg border border-gs-border rounded-xl p-3 break-words">
                        {t('admin.content.approvals.reporterNote', { note: rep.reporterNote })}
                      </p>
                    )}

                    {rep.status === 'open' ? (
                      <div className="space-y-2.5 pt-3 border-t border-gs-border/70">
                        <input
                          type="text"
                          maxLength={400}
                          value={notesById[rep.id] || ''}
                          onChange={(e) =>
                            setNotesById((prev) => ({ ...prev, [rep.id]: e.target.value }))
                          }
                          placeholder={t('admin.content.approvals.resolutionPlaceholder')}
                          aria-label={t('admin.content.approvals.resolutionAria')}
                          className="w-full min-h-11 px-3 py-2 text-xs bg-gs-field border border-transparent focus:border-gs-green text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green/25"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => void handleResolveReport(rep, 'actioned')}
                            className="flex-1 min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-[13px] font-bold hover:opacity-95 disabled:opacity-60 transition"
                          >
                            {t('admin.content.approvals.approve')}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => void handleResolveReport(rep, 'dismissed')}
                            className="flex-1 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-error-fg text-[13px] font-bold hover:bg-gs-error-bg disabled:opacity-60 transition"
                          >
                            {t('admin.content.approvals.reject')}
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void handleResolveReport(rep, 'reviewed')}
                          className="w-full min-h-11 px-4 rounded-full border border-gs-border bg-gs-bg text-gs-text text-xs font-semibold hover:bg-gs-field disabled:opacity-60 transition"
                        >
                          {t('admin.content.approvals.markReviewed')}
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-gs-muted pt-2 border-t border-gs-border/70">
                        {t('admin.content.approvals.resolutionRecorded', {
                          note: rep.resolutionNote || t('admin.content.approvals.recordedFallback'),
                          time: new Date(rep.updatedAt).toLocaleString(),
                        })}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* Full-width subtle privacy note below the list so it is never squeezed */}
          <p className="text-[11px] text-gs-muted leading-relaxed px-1">
            {t('admin.content.approvals.reportsPrivacyNote')}
          </p>
        </div>
      ) : subView === 'facts' ? (
        facts.length === 0 ? (
          <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
            <div
              aria-hidden="true"
              className="w-9 h-9 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center mx-auto"
            >
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-gs-text">
              {t('admin.content.approvals.factsEmptyTitle')}
            </p>
            <p className="text-xs text-gs-muted">
              {t('admin.content.approvals.factsEmpty')}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {facts.map((fact) => {
              const awardVerified = verifyFactById[fact.id] ?? true;
              return (
                <article
                  key={`${fact.placeId}_${fact.id}`}
                  className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 sm:p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gs-green-tint text-gs-green">
                      {t('admin.content.approvals.placeFactBadge')}
                    </span>
                    <span className="text-[11px] text-gs-muted tabular-nums shrink-0">
                      {formatShortTimestamp(fact.createdAt)}
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <p className="text-[15px] font-bold text-gs-text leading-snug break-words">
                      {fact.title}
                    </p>
                    <p className="text-xs text-gs-muted break-words">
                      {fact.placeName}
                      {fact.placeCountry ? `, ${fact.placeCountry}` : ''} ·{' '}
                      {fact.category.replace(/_/g, ' ')} ·{' '}
                      {t('admin.content.approvals.submittedBy', { name: fact.submittedByName })}
                    </p>
                  </div>

                  {fact.body && (
                    <p className="text-xs text-gs-text leading-relaxed bg-gs-bg rounded-xl border border-gs-border p-3 break-words">
                      {fact.body}
                    </p>
                  )}

                  {fact.sourceLabel && (
                    <p className="text-[11px] text-gs-muted">
                      {t('admin.content.approvals.sourceLabel', { source: fact.sourceLabel })}
                    </p>
                  )}

                  <div className="space-y-2.5 pt-3 border-t border-gs-border/70">
                    <input
                      type="text"
                      maxLength={240}
                      value={notesById[fact.id] || ''}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [fact.id]: e.target.value }))
                      }
                      placeholder={t('admin.content.approvals.optionalAuditNotePlaceholder')}
                      aria-label={t('admin.content.approvals.optionalAuditNoteAria')}
                      className="w-full min-h-11 px-3 py-2 text-xs bg-gs-field border border-transparent focus:border-gs-green text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green/25"
                    />

                    <label className="flex items-center gap-2 text-xs text-gs-text cursor-pointer min-h-11 px-1">
                      <input
                        type="checkbox"
                        checked={awardVerified}
                        onChange={(e) =>
                          setVerifyFactById((prev) => ({
                            ...prev,
                            [fact.id]: e.target.checked,
                          }))
                        }
                        className="w-4 h-4 accent-gs-green"
                      />
                      <span>{t('admin.content.approvals.awardVerifiedLabel')}</span>
                    </label>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === fact.id}
                        onClick={() => void handleFactDecision(fact, 'approve')}
                        className="flex-1 min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-[13px] font-bold hover:opacity-95 disabled:opacity-60 transition"
                      >
                        {t('admin.content.approvals.approve')}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === fact.id}
                        onClick={() => void handleFactDecision(fact, 'reject')}
                        className="flex-1 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-error-fg text-[13px] font-bold hover:bg-gs-error-bg disabled:opacity-60 transition"
                      >
                        {t('admin.content.approvals.reject')}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        <div className="space-y-3">
          {resources.length === 0 ? (
            <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-2">
              <div
                aria-hidden="true"
                className="w-9 h-9 rounded-full bg-gs-green-tint text-gs-green flex items-center justify-center mx-auto"
              >
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-gs-text">
                {t('admin.content.approvals.resourcesEmptyTitle')}
              </p>
              <p className="text-xs text-gs-muted">
                {t('admin.content.approvals.resourcesEmpty')}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {resources.map((item) => (
                <article
                  key={`${item.communityId}_${item.id}`}
                  className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 sm:p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-gs-green-tint text-gs-green">
                      {t('admin.content.approvals.resourceBadge')}
                    </span>
                    <span className="text-[11px] text-gs-muted tabular-nums shrink-0">
                      {formatShortTimestamp(item.createdAt)}
                    </span>
                  </div>

                  <div className="space-y-0.5">
                    <p className="text-[15px] font-bold text-gs-text leading-snug break-words">
                      {item.title}
                    </p>
                    <p className="text-xs text-gs-muted break-words">
                      {item.communityName} · {item.kind} · {item.sensitiveKind} ·{' '}
                      {t('admin.content.approvals.resourceBy', { name: item.createdByName })}
                    </p>
                  </div>

                  {item.summary && (
                    <p className="text-xs text-gs-text bg-gs-bg border border-gs-border rounded-xl p-3 break-words">
                      {item.summary}
                    </p>
                  )}

                  <div className="space-y-2.5 pt-3 border-t border-gs-border/70">
                    <input
                      type="text"
                      maxLength={400}
                      value={notesById[item.id] || ''}
                      onChange={(e) =>
                        setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder={t('admin.content.approvals.reviewNotePlaceholder')}
                      aria-label={t('admin.content.approvals.reviewNoteAria')}
                      className="w-full min-h-11 px-3 py-2 text-xs bg-gs-field border border-transparent focus:border-gs-green text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green/25"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleResourceDecision(item, 'approve')}
                        className="flex-1 min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-[13px] font-bold hover:opacity-95 disabled:opacity-60 transition"
                      >
                        {t('admin.content.approvals.approve')}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleResourceDecision(item, 'return')}
                        className="flex-1 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-error-fg text-[13px] font-bold hover:bg-gs-error-bg disabled:opacity-60 transition"
                      >
                        {t('admin.content.approvals.reject')}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Published public opportunities list */}
          <div className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gs-muted">
              {t('admin.content.approvals.opportunitiesHeading', { count: opportunities.length })}
            </h3>
            {opportunities.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-4 text-xs text-gs-muted">
                {t('admin.content.approvals.opportunitiesEmpty')}
              </div>
            ) : (
              <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
                {opportunities.slice(0, 20).map((opp) => (
                  <div
                    key={opp.id}
                    className="p-3.5 bg-gs-bg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-gs-text break-words">{opp.title}</p>
                      <p className="text-gs-muted">
                        {opp.communityName} · {opp.askType.replace(/_/g, ' ')}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-gs-success-fg uppercase shrink-0">
                      {opp.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Report Status Filter Bottom Sheet */}
      {reportFiltersOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="approvals-report-filters-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={() => setReportFiltersOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-sm bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 shadow-xl"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />
            <div className="flex items-center justify-between gap-2">
              <h3 id="approvals-report-filters-title" className="text-base font-bold text-gs-text">
                {t('admin.content.approvals.filtersSheetTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setReportFiltersOpen(false)}
                aria-label={t('admin.content.approvals.filtersCloseAria')}
                className="h-11 w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-1.5">
              {reportFilterOptions.map((opt) => {
                const selected = reportFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setReportFilter(opt.id);
                      setReportFiltersOpen(false);
                    }}
                    className={`w-full min-h-11 px-4 rounded-xl border text-left flex items-center justify-between gap-3 text-sm transition ${
                      selected
                        ? 'bg-gs-green-tint border-gs-green text-gs-green font-bold'
                        : 'bg-gs-surface border-gs-border text-gs-text font-medium hover:bg-gs-field'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
