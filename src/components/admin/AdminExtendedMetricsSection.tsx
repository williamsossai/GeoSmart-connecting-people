import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, Trash2 } from 'lucide-react';
import type { InternalMetricsOverview, SystemErrorRecord } from '../../types.ts';
import { adminClearSystemErrorsFs } from '../../lib/admin-repo.ts';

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
  const [clearingErrors, setClearingErrors] = useState(false);
  const [errorStatusMsg, setErrorStatusMsg] = useState<string | null>(null);

  const s = internalMetrics?.summary;
  const w = internalMetrics?.currentWeek;

  const handleClearErrors = async () => {
    setClearingErrors(true);
    setErrorStatusMsg(null);
    try {
      const removed = await adminClearSystemErrorsFs();
      setErrorStatusMsg(`Cleared ${removed} error record${removed === 1 ? '' : 's'}.`);
      await onRefresh();
    } catch {
      setErrorStatusMsg("Couldn't clear error records right now. Try again.");
    } finally {
      setClearingErrors(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Places, Opportunities & Community Engagement (Counts Only) */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-5">
        <div className="border-b border-gs-border pb-3">
          <h2 className="text-base font-bold text-gs-text">
            Places, Resources &amp; Community Activity (Counts Only)
          </h2>
          <p className="text-xs text-gs-muted mt-0.5">
            Server-side collection totals and cumulative count-only counters across places, opportunities, and active communities.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 tabular-nums">
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Public Places</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.placesCount ?? s?.placesCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {s?.placeFactsApprovedCount ?? 0} approved · {s?.placeFactsPendingCount ?? 0} pending facts
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Resources &amp; Opportunities</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.publicOpportunitiesCount ?? s?.publicOpportunitiesCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {s?.communityResourcesPendingCount ?? 0} pending · {s?.opportunityEnquiriesCount ?? 0} enquiries
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Notices &amp; Polls</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {s?.communityNoticesCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {w?.communityNoticesCount ?? 0} notices this week · {s?.communityPollsOpenCount ?? 0} open polls
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Open Safety Reports</p>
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
              Awaiting review in Approvals &amp; Moderation
            </p>
          </div>
        </div>
      </div>

      {/* Family, Connections, Messaging & Privacy Actions (Strictly Counts Only — Zero Content) */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-5">
        <div className="border-b border-gs-border pb-3">
          <h2 className="text-base font-bold text-gs-text">
            Family, Connections &amp; Privacy Actions (Counts Only)
          </h2>
          <p className="text-xs text-gs-muted mt-0.5">
            Privacy-safe totals only. Platform administrators never see private stories, messages, connection labels, or family records.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 tabular-nums">
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Stories &amp; Prompt Answers</p>
            <p className="text-2xl font-bold text-gs-text mt-1">{s?.storiesCount ?? 0}</p>
            <p className="text-[11px] text-gs-muted mt-1">
              {w?.storiesCount ?? 0} this week · {s?.sharedStoriesCount ?? 0} shared with family
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Wall Posts &amp; Events</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {(s?.wallPostsCount ?? 0) + (s?.familyEventsCount ?? 0)}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {s?.wallPostsCount ?? 0} wall posts · {s?.familyEventsCount ?? 0} family events
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Groups &amp; Child Profiles</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {s?.familyGroupsCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              {s?.childProfilesCount ?? 0} child profiles · {s?.childHandoversCount ?? 0} handovers
            </p>
          </div>

          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Connections &amp; Discovery</p>
            <p className="text-2xl font-bold text-gs-text mt-1">
              {topLevelCounts?.discoverableProfilesCount ?? s?.discoverableProfilesCount ?? 0}
            </p>
            <p className="text-[11px] text-gs-muted mt-1">
              Discoverable · {s?.connectionsActiveCount ?? 0} connections · {s?.conversationsCount ?? 0} chats
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 tabular-nums pt-1">
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Data Exports Completed</p>
            <p className="text-xl font-bold text-gs-text mt-1">{s?.dataExportsCount ?? 0}</p>
            <p className="text-[11px] text-gs-muted mt-0.5">{w?.dataExportsCount ?? 0} this week</p>
          </div>
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Consent Revocations</p>
            <p className="text-xl font-bold text-gs-text mt-1">{s?.consentRevocationsCount ?? 0}</p>
            <p className="text-[11px] text-gs-muted mt-0.5">All-time revoked permissions</p>
          </div>
          <div className="p-4 rounded-xl bg-gs-bg border border-gs-border">
            <p className="text-xs text-gs-muted font-medium">Account Deletions</p>
            <p className="text-xl font-bold text-gs-text mt-1">{s?.accountDeletionsCount ?? 0}</p>
            <p className="text-[11px] text-gs-muted mt-0.5">{w?.accountDeletionsCount ?? 0} this week</p>
          </div>
        </div>
      </div>

      {/* PII-Free System Error Telemetry */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gs-border pb-3">
          <div>
            <h2 className="text-base font-bold text-gs-text flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-gs-green shrink-0" />
              <span>System Error Telemetry (PII-Free)</span>
            </h2>
            <p className="text-xs text-gs-muted mt-0.5 tabular-nums">
              {errorCount24h} in the last 24 hours · {errorCount7d} in the last 7 days · stores error code, operation, and module only.
            </p>
          </div>
          {recentErrors.length > 0 && (
            <button
              type="button"
              onClick={handleClearErrors}
              disabled={clearingErrors}
              className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-bg inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{clearingErrors ? 'Clearing...' : 'Clear telemetry'}</span>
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
            <CheckCircle2 className="w-4 h-4 text-gs-success-fg shrink-0" />
            <span>No recent system errors recorded.</span>
          </div>
        ) : (
          <div className="divide-y divide-gs-border rounded-xl border border-gs-border overflow-hidden">
            {recentErrors.map((err) => (
              <div
                key={err.id}
                className="p-3 bg-gs-surface flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 text-gs-warning-fg shrink-0" />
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
