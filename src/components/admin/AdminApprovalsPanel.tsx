import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Flag,
  MapPin,
  RefreshCw,
  XCircle,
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

interface AdminApprovalsPanelProps {
  onQueueMutated?: () => Promise<void> | void;
}

export const AdminApprovalsPanel: React.FC<AdminApprovalsPanelProps> = ({ onQueueMutated }) => {
  const [subView, setSubView] = useState<'facts' | 'resources' | 'reports'>('facts');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const [facts, setFacts] = useState<AdminPendingPlaceFactItem[]>([]);
  const [resources, setResources] = useState<AdminPendingResourceItem[]>([]);
  const [opportunities, setOpportunities] = useState<AdminPendingOpportunityItem[]>([]);
  const [reports, setReports] = useState<ModerationReportRecord[]>([]);
  const [reportFilter, setReportFilter] = useState<'all' | ModerationReportStatus>('open');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [notesById, setNotesById] = useState<Record<string, string>>({});

  const loadAllQueues = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [factsRes, resOppRes, reportsRes] = await Promise.all([
        adminListPendingPlaceFactsFs().catch(() => [] as AdminPendingPlaceFactItem[]),
        adminListPendingResourcesAndOpportunitiesFs().catch(() => ({
          resources: [] as AdminPendingResourceItem[],
          opportunities: [] as AdminPendingOpportunityItem[],
        })),
        adminListModerationReportsFs(reportFilter).catch(() => [] as ModerationReportRecord[]),
      ]);
      setFacts(factsRes);
      setResources(resOppRes.resources);
      setOpportunities(resOppRes.opportunities);
      setReports(reportsRes);
    } catch {
      setErrorMsg("We couldn't load the approval queues right now. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [reportFilter]);

  useEffect(() => {
    void loadAllQueues();
  }, [loadAllQueues]);

  const handleFactDecision = async (
    fact: AdminPendingPlaceFactItem,
    decision: 'approve' | 'reject',
    awardCommunityVerified = false,
  ) => {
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
        decision === 'approve'
          ? `Approved fact "${fact.title}" for ${fact.placeName}.`
          : `Rejected fact "${fact.title}" for ${fact.placeName}.`,
      );
      await loadAllQueues();
      await onQueueMutated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't save that fact decision.");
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
      setErrorMsg('Add a short note explaining what needs to change before sending a resource back.');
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
        decision === 'approve'
          ? `Published "${item.title}" for ${item.communityName}.`
          : `Sent "${item.title}" back to ${item.communityName} stewards with your note.`,
      );
      await loadAllQueues();
      await onQueueMutated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't update that resource.");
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
      setErrorMsg('Enter a brief resolution note (at least 3 characters) for the audit log.');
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
      setNoticeMsg(`Marked report ${report.id} as ${status}.`);
      await loadAllQueues();
      await onQueueMutated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Couldn't update that report.");
    } finally {
      setBusyId(null);
    }
  };

  const openReportCount = reports.filter((r) => r.status === 'open').length;

  return (
    <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gs-border pb-4">
        <div>
          <h2 className="text-base font-bold text-gs-text">Central Approvals &amp; Moderation</h2>
          <p className="text-xs text-gs-muted mt-0.5">
            Review pending place facts, sensitive community resources, and user-submitted safety reports in one place.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAllQueues()}
          disabled={loading}
          className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-bg inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh queues</span>
        </button>
      </div>

      {/* Sub-view switcher */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'facts' as const, label: `Place Facts (${facts.length})`, icon: MapPin },
          { id: 'resources' as const, label: `Resources & Opportunities (${resources.length})`, icon: FileCheck2 },
          { id: 'reports' as const, label: `Reported Content (${openReportCount})`, icon: Flag },
        ].map((item) => {
          const Icon = item.icon;
          const active = subView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubView(item.id)}
              className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 transition tabular-nums ${
                active
                  ? 'bg-gs-green border-gs-green text-gs-surface'
                  : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-bg'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {noticeMsg && (
        <div className="rounded-xl border border-gs-border bg-gs-success-bg px-4 py-3 text-xs font-medium text-gs-success-fg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-gs-border bg-gs-error-bg px-4 py-3 text-xs font-medium text-gs-error-fg flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-gs-border bg-gs-bg p-6 text-center text-xs text-gs-muted">
          Loading moderation and approval queues...
        </div>
      ) : subView === 'facts' ? (
        facts.length === 0 ? (
          <div className="rounded-xl border border-gs-border bg-gs-bg p-6 text-center text-xs text-gs-muted">
            No pending place facts waiting for approval right now.
          </div>
        ) : (
          <div className="space-y-3">
            {facts.map((fact) => (
              <div
                key={`${fact.placeId}_${fact.id}`}
                className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-bold text-gs-text break-words">{fact.title}</p>
                    <p className="text-xs text-gs-muted">
                      {fact.placeName}
                      {fact.placeCountry ? `, ${fact.placeCountry}` : ''} · {fact.category.replace(/_/g, ' ')} · submitted by {fact.submittedByName}
                    </p>
                  </div>
                  <span className="text-[11px] text-gs-muted tabular-nums shrink-0">
                    {new Date(fact.createdAt).toLocaleDateString()}
                  </span>
                </div>

                {fact.body && (
                  <p className="text-xs text-gs-text leading-relaxed bg-gs-surface rounded-lg border border-gs-border p-3 break-words">
                    {fact.body}
                  </p>
                )}

                {fact.sourceLabel && (
                  <p className="text-[11px] text-gs-muted">Source: {fact.sourceLabel}</p>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                  <input
                    type="text"
                    maxLength={240}
                    value={notesById[fact.id] || ''}
                    onChange={(e) => setNotesById((prev) => ({ ...prev, [fact.id]: e.target.value }))}
                    placeholder="Optional audit note..."
                    className="flex-1 min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === fact.id}
                      onClick={() => void handleFactDecision(fact, 'approve', true)}
                      className="min-h-11 px-4 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                    >
                      Approve (Verified)
                    </button>
                    <button
                      type="button"
                      disabled={busyId === fact.id}
                      onClick={() => void handleFactDecision(fact, 'approve', false)}
                      className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-gs-text text-xs font-semibold hover:bg-gs-field disabled:opacity-60"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={busyId === fact.id}
                      onClick={() => void handleFactDecision(fact, 'reject', false)}
                      className="min-h-11 px-4 py-2 rounded-full border border-gs-error-fg text-gs-error-fg bg-gs-surface text-xs font-semibold hover:bg-gs-error-bg disabled:opacity-60"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : subView === 'resources' ? (
        <div className="space-y-6">
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gs-muted">
              Community Resources Waiting for Approval ({resources.length})
            </h3>
            {resources.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-5 text-center text-xs text-gs-muted">
                No community resources are waiting for approval right now.
              </div>
            ) : (
              resources.map((item) => (
                <div
                  key={`${item.communityId}_${item.id}`}
                  className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-bold text-gs-text break-words">{item.title}</p>
                      <p className="text-xs text-gs-muted">
                        {item.communityName} · {item.kind} · {item.sensitiveKind} · by {item.createdByName}
                      </p>
                    </div>
                    <span className="text-[11px] text-gs-muted tabular-nums shrink-0">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  {item.summary && (
                    <p className="text-xs text-gs-text bg-gs-surface border border-gs-border rounded-lg p-3 break-words">
                      {item.summary}
                    </p>
                  )}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="text"
                      maxLength={400}
                      value={notesById[item.id] || ''}
                      onChange={(e) => setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      placeholder="Review note (required to send back)..."
                      className="flex-1 min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleResourceDecision(item, 'approve')}
                        className="min-h-11 px-4 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                      >
                        Approve &amp; Publish
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleResourceDecision(item, 'return')}
                        className="min-h-11 px-4 py-2 rounded-full border border-gs-error-fg text-gs-error-fg bg-gs-surface text-xs font-semibold hover:bg-gs-error-bg disabled:opacity-60"
                      >
                        Send Back
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-3 pt-3 border-t border-gs-border">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gs-muted">
              Published Public Opportunities ({opportunities.length})
            </h3>
            {opportunities.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg p-4 text-xs text-gs-muted">
                No public opportunities are published yet.
              </div>
            ) : (
              <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
                {opportunities.slice(0, 20).map((opp) => (
                  <div key={opp.id} className="p-3.5 bg-gs-surface flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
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
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-gs-muted">
              Privacy-safe safety tickets only. Unreported private family posts and community notices remain inaccessible.
            </p>
            <select
              value={reportFilter}
              onChange={(e) => setReportFilter(e.target.value as 'all' | ModerationReportStatus)}
              aria-label="Filter moderation reports by status"
              className="min-h-11 px-3 py-2 rounded-xl border border-gs-border bg-gs-field text-xs text-gs-text"
            >
              <option value="open">Open reports</option>
              <option value="reviewed">Reviewed</option>
              <option value="actioned">Actioned</option>
              <option value="dismissed">Dismissed</option>
              <option value="all">All reports</option>
            </select>
          </div>

          {reports.length === 0 ? (
            <div className="rounded-xl border border-gs-border bg-gs-bg p-6 text-center text-xs text-gs-muted">
              No moderation reports match this filter.
            </div>
          ) : (
            <div className="space-y-3">
              {reports.map((rep) => (
                <div key={rep.id} className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-bold text-gs-text">
                        {rep.targetKind === 'wall_post' ? 'Reported Family Wall Post' : 'Reported Community Notice'}
                      </p>
                      <p className="text-xs text-gs-muted font-mono break-all">
                        Scope {rep.scopeCode} · Target {rep.targetId} · Reason: {rep.reason}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-md border ${
                        rep.status === 'open'
                          ? 'bg-gs-warning-bg text-gs-warning-fg border-gs-border'
                          : 'bg-gs-success-bg text-gs-success-fg border-gs-border'
                      }`}
                    >
                      {rep.status}
                    </span>
                  </div>

                  {rep.reporterNote && (
                    <p className="text-xs text-gs-text bg-gs-surface border border-gs-border rounded-lg p-3 break-words">
                      Reporter note: {rep.reporterNote}
                    </p>
                  )}

                  {rep.status === 'open' ? (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <input
                        type="text"
                        maxLength={400}
                        value={notesById[rep.id] || ''}
                        onChange={(e) => setNotesById((prev) => ({ ...prev, [rep.id]: e.target.value }))}
                        placeholder="Resolution note for audit log (required)..."
                        className="flex-1 min-h-11 px-3 py-2 text-xs bg-gs-surface border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void handleResolveReport(rep, 'actioned')}
                          className="min-h-11 px-4 py-2 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                        >
                          Mark Actioned
                        </button>
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void handleResolveReport(rep, 'reviewed')}
                          className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-gs-text text-xs font-semibold hover:bg-gs-field disabled:opacity-60"
                        >
                          Mark Reviewed
                        </button>
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void handleResolveReport(rep, 'dismissed')}
                          className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-gs-muted text-xs font-semibold hover:text-gs-text disabled:opacity-60 inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Dismiss</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-gs-muted">
                      Resolution: {rep.resolutionNote || 'Recorded'} · Updated {new Date(rep.updatedAt).toLocaleString()}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
