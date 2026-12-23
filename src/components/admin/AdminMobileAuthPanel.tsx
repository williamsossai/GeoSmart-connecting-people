import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { auth } from '../../lib/firebase.ts';
import { adminRecordMobileAuthAuditFs } from '../../lib/admin-repo.ts';
import type { DailySmsLimitOption, SmsAdminOverview } from '../../lib/sms-quota-store.ts';

interface AdminMobileAuthPanelProps {
  refreshNonce?: number;
  onChanged?: () => Promise<void> | void;
}

const DAILY_LIMIT_OPTIONS: Array<{ value: DailySmsLimitOption; label: string }> = [
  { value: '5', label: '5 SMS / day' },
  { value: '10', label: '10 SMS / day (Default)' },
  { value: '20', label: '20 SMS / day' },
  { value: '50', label: '50 SMS / day' },
  { value: 'unlimited', label: 'Unlimited (Requires confirmation)' },
];

function formatGbp(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return 'Billing data unavailable';
  }
  return `£${amount.toFixed(2)}`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

function formatResetUtc(iso: string | null | undefined): string {
  if (!iso) return '00:00 UTC';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '00:00 UTC';
  const utc = `${d.toISOString().slice(0, 10)} 00:00 UTC`;
  const local = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${utc} (${local} local)`;
}

export const AdminMobileAuthPanel: React.FC<AdminMobileAuthPanelProps> = ({
  refreshNonce = 0,
  onChanged,
}) => {
  const [overview, setOverview] = useState<SmsAdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingBilling, setSyncingBilling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  // Edit settings sheet state
  const [editSheetOpen, setEditSheetOpen] = useState(false);
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [draftDailyLimit, setDraftDailyLimit] = useState<DailySmsLimitOption>('10');
  const [draftSpendingLimit, setDraftSpendingLimit] = useState('0');
  const [draftClearSuspension, setDraftClearSuspension] = useState(false);
  const [confirmUnlimited, setConfirmUnlimited] = useState(false);
  const [reasonInput, setReasonInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);

  const getAdminBearerToken = useCallback(async (): Promise<string> => {
    const user = auth.currentUser;
    if (!user || !user.emailVerified) {
      throw new Error('Verified administrator email sign-in is required.');
    }
    return user.getIdToken();
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = await getAdminBearerToken();
      const res = await fetch('/api/admin/mobile-auth/overview', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load Mobile Authentication overview.');
      }
      setOverview(data as SmsAdminOverview);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not load Mobile Authentication settings.',
      );
    } finally {
      setLoading(false);
    }
  }, [getAdminBearerToken]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, refreshNonce]);

  const openEditSheet = () => {
    if (!overview) return;
    setDraftEnabled(overview.config.enabled);
    setDraftDailyLimit(overview.config.dailyLimitMode);
    setDraftSpendingLimit(String(overview.config.monthlySpendingLimitGbp));
    setDraftClearSuspension(false);
    setConfirmUnlimited(false);
    setReasonInput('');
    setSheetError(null);
    setEditSheetOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overview) return;
    setSheetError(null);
    setErrorMsg(null);
    setNoticeMsg(null);

    const parsedSpend = Number(draftSpendingLimit);
    if (!Number.isFinite(parsedSpend) || parsedSpend < 0 || parsedSpend > 10000) {
      setSheetError('Enter a valid monthly GBP spending limit between £0 and £10,000.');
      return;
    }
    if (reasonInput.trim().length < 5) {
      setSheetError('Please provide a written reason (at least 5 characters) for this change.');
      return;
    }
    if (
      draftDailyLimit === 'unlimited' &&
      overview.config.dailyLimitMode !== 'unlimited' &&
      !confirmUnlimited
    ) {
      setSheetError(
        'You must explicitly acknowledge the financial warning before enabling Unlimited SMS.',
      );
      return;
    }

    setSaving(true);
    try {
      const token = await getAdminBearerToken();
      const res = await fetch('/api/admin/mobile-auth/config', {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          enabled: draftEnabled,
          dailyLimitMode: draftDailyLimit,
          confirmUnlimitedWarning:
            draftDailyLimit === 'unlimited'
              ? confirmUnlimited || overview.config.dailyLimitMode === 'unlimited'
              : false,
          monthlySpendingLimitGbp: parsedSpend,
          clearAutoSuspension: draftClearSuspension,
          reason: reasonInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to update Mobile Authentication settings.');
      }

      const change = data.change as {
        previousSummary: string;
        newSummary: string;
        changedFields: string[];
        reason: string;
      };

      // Record administrative change in Firestore Audit Logs
      await adminRecordMobileAuthAuditFs({
        action: change.changedFields.includes('enabled')
          ? draftEnabled
            ? 'MOBILE_AUTH_ENABLED'
            : 'MOBILE_AUTH_DISABLED'
          : change.changedFields.includes('monthlySpendingLimitGbp')
            ? 'MOBILE_AUTH_SPENDING_LIMIT_UPDATED'
            : 'MOBILE_AUTH_QUOTA_UPDATED',
        previousValue: change.previousSummary,
        newValue: change.newSummary,
        reason: change.reason,
        result: 'SUCCESS',
      }).catch((auditErr) => {
        console.warn('Could not mirror Mobile Auth change into Firestore adminLogs:', auditErr);
      });

      setOverview(data.overview as SmsAdminOverview);
      setEditSheetOpen(false);
      setNoticeMsg('Mobile Authentication settings updated and recorded in Audit Logs.');
      await onChanged?.();
    } catch (err) {
      setSheetError(
        err instanceof Error ? err.message : 'Failed to save Mobile Authentication settings.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSyncBilling = async () => {
    setSyncingBilling(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const token = await getAdminBearerToken();
      const res = await fetch('/api/admin/mobile-auth/billing/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not synchronise Cloud Billing.');
      }
      setOverview(data.overview as SmsAdminOverview);
      const snapshot = data.snapshot as { status?: string; note?: string };
      setNoticeMsg(
        snapshot?.status === 'ok'
          ? 'Google Cloud Billing synchronisation completed.'
          : snapshot?.note || 'Billing sync completed: billing data is currently unavailable.',
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not synchronise Google Cloud Billing.',
      );
    } finally {
      setSyncingBilling(false);
    }
  };

  if (loading && !overview) {
    return (
      <div
        className="rounded-2xl border border-gs-border bg-gs-surface p-5 space-y-3 animate-pulse"
        aria-busy="true"
      >
        <div className="h-5 w-52 rounded bg-gs-field" />
        <div className="h-3.5 w-72 rounded bg-gs-field" />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
          <div className="h-20 rounded-xl bg-gs-field" />
          <div className="h-20 rounded-xl bg-gs-field" />
          <div className="h-20 rounded-xl bg-gs-field" />
          <div className="h-20 rounded-xl bg-gs-field" />
        </div>
      </div>
    );
  }

  const cfg = overview?.config;
  const daily = overview?.daily;
  const monthly = overview?.monthly;
  const spending = overview?.spending;
  const isChangingToUnlimited =
    draftDailyLimit === 'unlimited' && cfg?.dailyLimitMode !== 'unlimited';

  return (
    <div className="space-y-3">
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

      {/* Automatic spending suspension alert */}
      {overview && (cfg?.autoSuspendedReason === 'spending_limit' || overview.unacknowledgedAlerts.length > 0) && (
        <div
          role="alert"
          className="rounded-2xl border border-gs-error-fg/30 bg-gs-error-bg p-4 text-xs text-gs-error-fg space-y-2"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-bold">Automatic SMS Suspension Active</p>
              <p className="leading-relaxed">
                Mobile verification was automatically suspended because the monthly spending
                protection threshold was reached. Google and email sign-in remain operational.
              </p>
              {overview.unacknowledgedAlerts[0] && (
                <p className="text-[11px] opacity-90">{overview.unacknowledgedAlerts[0].reason}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 1. Mobile Authentication Controls */}
      {overview && cfg && (
        <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Smartphone className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                <h3 className="text-[15px] font-bold text-gs-text">
                  Mobile Authentication &amp; Quota Controls
                </h3>
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                    cfg.enabled && overview.publicStatus.available
                      ? 'bg-gs-success-bg text-gs-success-fg'
                      : 'bg-gs-error-bg text-gs-error-fg'
                  }`}
                >
                  {!cfg.enabled
                    ? 'Disabled'
                    : overview.publicStatus.available
                      ? 'Active'
                      : 'Temporarily paused'}
                </span>
              </div>
              <p className="text-xs text-gs-muted mt-0.5">
                Server-enforced SMS quota and £0-by-default spending protection. Changes require a
                written reason and are logged in Audit Logs.
              </p>
            </div>

            <button
              type="button"
              onClick={openEditSheet}
              className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-green text-[13px] font-bold inline-flex items-center justify-center shrink-0 hover:bg-gs-field transition"
            >
              Edit controls
            </button>
          </div>

          <div className="divide-y divide-gs-border border-t border-gs-border">
            <div className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-gs-text">Master switch</div>
                <div className="text-xs text-gs-muted">
                  {cfg.enabled
                    ? 'Enabled — mobile sign-in option is visible (subject to quota & spending guard)'
                    : 'Disabled — mobile sign-in is hidden for ordinary users'}
                </div>
              </div>
              <span className="text-xs font-bold text-gs-text shrink-0">
                {cfg.enabled ? 'ON' : 'OFF'}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-gs-text">Daily SMS limit</div>
                <div className="text-xs text-gs-muted">
                  Server-side atomic limit (default 10/day). Free allowance cap: {daily?.effectiveZeroCostCap ?? 10}/day at £0 limit.
                </div>
              </div>
              <span className="text-xs font-bold text-gs-text tabular-nums shrink-0">
                {cfg.dailyLimitMode === 'unlimited' ? 'Unlimited' : `${cfg.dailyLimitValue ?? 10} / day`}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-gs-text">Reset schedule</div>
                <div className="text-xs text-gs-muted">
                  Midnight UTC (fixed, cannot be modified by users)
                </div>
              </div>
              <span className="text-xs font-medium text-gs-text tabular-nums text-right shrink-0">
                {formatResetUtc(overview.nextResetAtUtc)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-gs-text">
                  Monthly maximum expenditure (GBP)
                </div>
                <div className="text-xs text-gs-muted">
                  {cfg.monthlySpendingLimitGbp <= 0
                    ? '£0.00 — paid SMS usage is blocked (fail-closed beyond daily zero-cost allowance)'
                    : 'Automatic suspension triggers if expenditure reaches this threshold or billing is stale'}
                </div>
              </div>
              <span className="text-xs font-bold text-gs-text tabular-nums shrink-0">
                £{cfg.monthlySpendingLimitGbp.toFixed(2)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-gs-text">Quota storage backend</div>
                <div className="text-xs text-gs-muted break-words">{overview.storageNote}</div>
              </div>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                  overview.storageMode === 'supabase'
                    ? 'bg-gs-success-bg text-gs-success-fg'
                    : 'bg-gs-bg border border-gs-border text-gs-text'
                }`}
              >
                {overview.storageMode === 'supabase'
                  ? 'Supabase'
                  : overview.storageMode === 'local_dev_fallback'
                    ? 'Dev local'
                    : 'Offline'}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* 2. SMS Usage Dashboard */}
      {overview && daily && monthly && (
        <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-3.5">
          <div>
            <h3 className="text-[15px] font-bold text-gs-text">SMS Usage Monitoring</h3>
            <p className="text-xs text-gs-muted mt-0.5">
              UTC date <span className="tabular-nums font-medium">{overview.utcDate}</span> ·
              Initiated counts reflect requests accepted by Firebase (carrier delivery is not
              claimed).
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <div className="text-[11px] font-semibold text-gs-muted">Today&apos;s SMS requests</div>
              <div className="text-xl font-bold text-gs-text tabular-nums mt-1">
                {daily.requestsConsumingQuota}
              </div>
              <div className="text-[11px] text-gs-muted mt-0.5 tabular-nums">
                Allowance: {daily.allowance === null ? 'Unlimited' : daily.allowance}
              </div>
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <div className="text-[11px] font-semibold text-gs-muted">Remaining today</div>
              <div className="text-xl font-bold text-gs-green tabular-nums mt-1">
                {daily.remaining === null ? '∞' : daily.remaining}
              </div>
              <div className="text-[11px] text-gs-muted mt-0.5 tabular-nums">
                Resets 00:00 UTC
              </div>
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <div className="text-[11px] font-semibold text-gs-muted">Monthly requests</div>
              <div className="text-xl font-bold text-gs-text tabular-nums mt-1">
                {monthly.totalConsumingQuota}
              </div>
              <div className="text-[11px] text-gs-muted mt-0.5 tabular-nums">
                Month: {overview.utcMonth}
              </div>
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <div className="text-[11px] font-semibold text-gs-muted">Failed / Released today</div>
              <div className="text-xl font-bold text-gs-text tabular-nums mt-1">
                {daily.failedCount} / {daily.releasedCount + daily.expiredCount}
              </div>
              <div className="text-[11px] text-gs-muted mt-0.5">
                Do not consume quota
              </div>
            </div>
          </div>

          {/* Request state breakdown */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-gs-border px-2.5 py-2">
              <div className="text-[11px] text-gs-muted">Initiated (today)</div>
              <div className="text-sm font-bold text-gs-text tabular-nums">{daily.initiatedCount}</div>
            </div>
            <div className="rounded-xl border border-gs-border px-2.5 py-2">
              <div className="text-[11px] text-gs-muted">Reserved (in-flight)</div>
              <div className="text-sm font-bold text-gs-text tabular-nums">{daily.reservedCount}</div>
            </div>
            <div className="rounded-xl border border-gs-border px-2.5 py-2">
              <div className="text-[11px] text-gs-muted">Failed (month)</div>
              <div className="text-sm font-bold text-gs-text tabular-nums">{monthly.failedCount}</div>
            </div>
          </div>

          {/* Usage by destination country */}
          <div className="pt-1 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-gs-text">
              <Globe className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
              <span>Monthly SMS Usage by Destination Country</span>
            </div>
            {monthly.byCountry.length === 0 ? (
              <div className="rounded-xl border border-gs-border bg-gs-bg px-3.5 py-3 text-xs text-gs-muted">
                No SMS verification requests recorded this month yet.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-gs-border">
                <table className="w-full text-left text-xs text-gs-muted">
                  <thead className="bg-gs-bg text-gs-text font-semibold text-[11px] uppercase border-b border-gs-border">
                    <tr>
                      <th className="p-2.5">Country</th>
                      <th className="p-2.5 text-right">Initiated</th>
                      <th className="p-2.5 text-right">Reserved</th>
                      <th className="p-2.5 text-right">Failed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gs-border">
                    {monthly.byCountry.map((row) => (
                      <tr key={row.countryIso}>
                        <td className="p-2.5 font-medium text-gs-text">
                          {row.countryName} ({row.countryIso})
                        </td>
                        <td className="p-2.5 text-right tabular-nums text-gs-text font-semibold">
                          {row.initiated}
                        </td>
                        <td className="p-2.5 text-right tabular-nums">{row.reserved}</td>
                        <td className="p-2.5 text-right tabular-nums">{row.failed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3. Expenditure & Google Cloud Billing Sync */}
      {overview && spending && (
        <section className="bg-gs-surface rounded-2xl border border-gs-border p-3.5 sm:p-5 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Wallet className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
                <h3 className="text-[15px] font-bold text-gs-text">
                  Expenditure &amp; Spending Protection
                </h3>
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                    spending.spendingStatus === 'suspended_limit_reached'
                      ? 'bg-gs-error-bg text-gs-error-fg'
                      : spending.spendingStatus === 'protected_zero_cost' ||
                          spending.spendingStatus === 'within_budget'
                        ? 'bg-gs-success-bg text-gs-success-fg'
                        : 'bg-gs-bg border border-gs-border text-gs-text'
                  }`}
                >
                  {spending.spendingStatus === 'protected_zero_cost'
                    ? '£0 Zero-cost protected'
                    : spending.spendingStatus === 'within_budget'
                      ? 'Within budget'
                      : spending.spendingStatus === 'suspended_limit_reached'
                        ? 'Suspended — limit reached'
                        : 'Billing unavailable (fail-closed)'}
                </span>
              </div>
              <p className="text-xs text-gs-muted mt-0.5">
                Authoritative expenditure is read from Google Cloud Billing (BigQuery export).
                Actual billing is strictly separated from local estimates.
              </p>
            </div>

            <button
              type="button"
              disabled={syncingBilling}
              onClick={() => void handleSyncBilling()}
              className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-green text-[13px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0 hover:bg-gs-field transition disabled:opacity-60"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${syncingBilling ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncingBilling ? 'Syncing…' : 'Sync Cloud Billing'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <div className="text-[11px] font-semibold text-gs-muted">
                Actual monthly expenditure
              </div>
              <div className="text-base font-bold text-gs-text tabular-nums mt-1">
                {spending.actualExpenditureGbp === null
                  ? 'Billing data unavailable'
                  : formatGbp(spending.actualExpenditureGbp)}
              </div>
              <div className="text-[11px] text-gs-muted mt-0.5">
                Source: Google Cloud Billing
              </div>
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <div className="text-[11px] font-semibold text-gs-muted">
                Estimated pending expenditure
              </div>
              <div className="text-base font-bold text-gs-text tabular-nums mt-1">
                {spending.estimatedPendingGbp === null
                  ? 'None above free tier'
                  : `~£${spending.estimatedPendingGbp.toFixed(2)} (est.)`}
              </div>
              <div className="text-[11px] text-gs-muted mt-0.5">
                Estimate only — not invoiced cost
              </div>
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <div className="text-[11px] font-semibold text-gs-muted">
                Configured spending limit
              </div>
              <div className="text-base font-bold text-gs-text tabular-nums mt-1">
                £{spending.configuredLimitGbp.toFixed(2)} / month
              </div>
              <div className="text-[11px] text-gs-muted mt-0.5">
                {spending.configuredLimitGbp <= 0 ? 'Paid SMS blocked' : 'Auto-suspends at cap'}
              </div>
            </div>

            <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
              <div className="text-[11px] font-semibold text-gs-muted">
                Remaining spending allowance
              </div>
              <div className="text-base font-bold text-gs-text tabular-nums mt-1">
                {spending.configuredLimitGbp <= 0
                  ? '£0.00 (free tier only)'
                  : spending.remainingAllowanceGbp === null
                    ? 'Billing data unavailable'
                    : formatGbp(spending.remainingAllowanceGbp)}
              </div>
              <div className="text-[11px] text-gs-muted mt-0.5">
                Fails closed if billing is stale
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-gs-border bg-gs-bg p-3 text-xs text-gs-muted space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-gs-text">
                <Clock className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
                <span>Billing freshness: {spending.billingFreshnessLabel}</span>
              </span>
              <span className="tabular-nums text-[11px]">
                Last sync: {formatDateTime(spending.lastBillingSyncAt)}
              </span>
            </div>
            <p className="leading-relaxed">{spending.billingNote}</p>
          </div>
        </section>
      )}

      {/* Edit Controls Sheet */}
      {editSheetOpen && cfg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-auth-edit-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={() => !saving && setEditSheetOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-lg bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4 shadow-xl max-h-[90dvh] overflow-y-auto"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />
            <div className="flex items-center justify-between gap-2">
              <h3 id="mobile-auth-edit-title" className="text-lg font-bold text-gs-text">
                Edit Mobile Authentication Controls
              </h3>
              <button
                type="button"
                disabled={saving}
                onClick={() => setEditSheetOpen(false)}
                aria-label="Close"
                className="min-h-11 min-w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {sheetError && (
              <div
                role="alert"
                className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{sheetError}</span>
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="space-y-4">
              {/* Master switch */}
              <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gs-text">Mobile authentication</p>
                  <p className="text-xs text-gs-muted mt-0.5">
                    When disabled, mobile sign-in is hidden for ordinary users while Google and
                    email stay active.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draftEnabled}
                  onClick={() => setDraftEnabled((prev) => !prev)}
                  className={`min-h-11 px-4 py-2 rounded-full text-xs font-semibold border transition shrink-0 ${
                    draftEnabled
                      ? 'bg-gs-green text-gs-surface border-gs-green'
                      : 'bg-gs-surface text-gs-text border-gs-border'
                  }`}
                >
                  {draftEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              {/* Daily SMS limit */}
              <div>
                <label
                  htmlFor="mobile-cfg-daily-limit"
                  className="block text-xs font-semibold text-gs-text mb-1"
                >
                  Daily SMS allowance (resets Midnight UTC)
                </label>
                <select
                  id="mobile-cfg-daily-limit"
                  value={draftDailyLimit}
                  onChange={(e) => {
                    setDraftDailyLimit(e.target.value as DailySmsLimitOption);
                    setConfirmUnlimited(false);
                  }}
                  className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  {DAILY_LIMIT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Financial warning for Unlimited mode */}
              {isChangingToUnlimited && (
                <div className="rounded-xl border border-gs-error-fg/35 bg-gs-error-bg p-3.5 space-y-2.5 text-xs text-gs-error-fg">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-bold">Financial Warning: Unlimited Daily SMS</p>
                      <p className="leading-relaxed">
                        Removing the daily SMS cap can incur direct Firebase Identity Platform SMS
                        charges per message above the free allowance, especially for international
                        destinations. Paid requests still fail closed unless your monthly GBP
                        spending limit is above £0 and Cloud Billing data is fresh.
                      </p>
                    </div>
                  </div>
                  <label className="flex items-start gap-2.5 min-h-11 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmUnlimited}
                      onChange={(e) => setConfirmUnlimited(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-gs-green shrink-0"
                    />
                    <span className="font-semibold">
                      I understand the SMS cost risk and explicitly confirm enabling Unlimited daily
                      SMS mode.
                    </span>
                  </label>
                </div>
              )}

              {/* Monthly GBP spending limit */}
              <div>
                <label
                  htmlFor="mobile-cfg-spending-limit"
                  className="block text-xs font-semibold text-gs-text mb-1"
                >
                  Monthly maximum expenditure (GBP)
                </label>
                <div className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-gs-muted"
                  >
                    £
                  </span>
                  <input
                    id="mobile-cfg-spending-limit"
                    type="number"
                    min={0}
                    max={10000}
                    step="0.50"
                    required
                    value={draftSpendingLimit}
                    onChange={(e) => setDraftSpendingLimit(e.target.value)}
                    className="w-full min-h-11 pl-8 pr-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green tabular-nums"
                  />
                </div>
                <p className="text-[11px] text-gs-muted mt-1">
                  Keep at £0 to prevent paid SMS usage completely.
                </p>
              </div>

              {/* Optional clear automatic suspension checkbox */}
              {cfg.autoSuspendedReason === 'spending_limit' && (
                <label className="flex items-start gap-2.5 rounded-xl border border-gs-border bg-gs-bg p-3 text-xs text-gs-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftClearSuspension}
                    onChange={(e) => setDraftClearSuspension(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-gs-green shrink-0"
                  />
                  <span>
                    Clear automatic spending suspension after reviewing Cloud Billing and monthly
                    budget.
                  </span>
                </label>
              )}

              {/* Mandatory written reason */}
              <div>
                <label
                  htmlFor="mobile-cfg-reason"
                  className="block text-xs font-semibold text-gs-text mb-1"
                >
                  Reason for change (required for Audit Logs)
                </label>
                <input
                  id="mobile-cfg-reason"
                  type="text"
                  required
                  minLength={5}
                  maxLength={240}
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder="Explain why this setting is being changed…"
                  className="w-full min-h-11 px-3 py-2 text-sm bg-gs-field border border-gs-border text-gs-text rounded-xl focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </div>

              <div className="flex items-center gap-2 text-[11px] text-gs-muted">
                <ShieldCheck className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
                <span>
                  This change will be recorded in Audit Logs with your administrator account,
                  previous value, new value, timestamp, and reason.
                </span>
              </div>

              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setEditSheetOpen(false)}
                  className="flex-1 min-h-11 px-4 rounded-full border border-gs-border bg-gs-surface text-gs-text text-sm font-semibold hover:bg-gs-field transition disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    saving ||
                    reasonInput.trim().length < 5 ||
                    (isChangingToUnlimited && !confirmUnlimited)
                  }
                  className="flex-1 min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-sm font-bold hover:opacity-95 transition disabled:opacity-60 inline-flex items-center justify-center gap-2"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>{saving ? 'Saving…' : 'Save & log change'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
