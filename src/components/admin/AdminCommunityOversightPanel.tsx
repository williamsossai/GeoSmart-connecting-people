import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  RefreshCw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { adminGetActiveCommunitiesOversightFs } from '../../lib/admin-repo.ts';
import type {
  AdminActiveCommunityDisputeSummary,
  AdminActiveCommunityVerificationSummary,
} from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

interface AdminCommunityOversightPanelProps {
  refreshNonce?: number;
}

export const AdminCommunityOversightPanel: React.FC<AdminCommunityOversightPanelProps> = ({
  refreshNonce = 0,
}) => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [formingMasked, setFormingMasked] = useState(0);
  const [communities, setCommunities] = useState<AdminActiveCommunityVerificationSummary[]>([]);
  const [disputes, setDisputes] = useState<AdminActiveCommunityDisputeSummary[]>([]);
  const [disputeFilter, setDisputeFilter] = useState<'all' | 'open' | 'closed'>('open');

  const loadOversight = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await adminGetActiveCommunitiesOversightFs();
      setFormingMasked(res.formingCommunitiesMaskedCount);
      setCommunities(res.activeCommunities);
      setDisputes(res.disputes);
    } catch {
      setErrorMsg(t('admin.oversight.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadOversight();
  }, [loadOversight, refreshNonce]);

  const filteredDisputes = disputes.filter((d) => {
    const isClosed = d.status === 'resolved' || d.status === 'closed' || d.status === 'dismissed';
    if (disputeFilter === 'open') return !isClosed;
    if (disputeFilter === 'closed') return isClosed;
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Privacy Rule 14 notice */}
      <div className="rounded-2xl border border-gs-border bg-gs-green-tint p-4 flex items-start gap-3 text-xs text-gs-text">
        <Lock className="w-4 h-4 text-gs-green shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1 min-w-0">
          <p className="font-semibold text-gs-text">{t('admin.oversight.privacyHeading')}</p>
          <p className="text-gs-muted leading-relaxed">
            {t(
              formingMasked === 1
                ? 'admin.oversight.privacyBodySingular'
                : 'admin.oversight.privacyBodyPlural',
              { count: formingMasked },
            )}
          </p>
        </div>
      </div>

      {/* Verification Tiers & Steward Action Overview */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gs-border pb-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gs-text flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
              <span>{t('admin.oversight.verificationHeading')}</span>
            </h2>
            <p className="text-xs text-gs-muted mt-0.5">
              {t('admin.oversight.verificationSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOversight()}
            disabled={loading}
            className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs font-semibold text-gs-text hover:bg-gs-bg inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{t('admin.oversight.refresh')}</span>
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-gs-border bg-gs-error-bg px-4 py-3 text-xs font-medium text-gs-error-fg flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-gs-border bg-gs-bg p-6 text-center text-xs text-gs-muted">
            {t('admin.oversight.loadingRecords')}
          </div>
        ) : communities.length === 0 ? (
          <div className="rounded-xl border border-gs-border bg-gs-bg p-6 text-center text-xs text-gs-muted">
            {t('admin.oversight.noActiveCommunities')}
          </div>
        ) : (
          <div className="space-y-4">
            {communities.map((comm) => (
              <div
                key={comm.communityId}
                className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gs-border">
                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                    <span className="text-sm font-bold text-gs-text break-words">
                      {comm.communityName}
                    </span>
                    <span className="rounded-md border border-gs-border bg-gs-surface px-2 py-0.5 text-[10px] font-semibold uppercase text-gs-muted">
                      {comm.communityKind}
                    </span>
                  </div>
                  <span className="text-xs text-gs-muted tabular-nums">
                    {t('admin.oversight.disputesCount', {
                      open: comm.openDisputesCount,
                      closed: comm.closedDisputesCount,
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5 tabular-nums text-xs">
                  <div className="min-w-0 rounded-lg border border-gs-border bg-gs-surface p-3">
                    <p className="text-[11px] text-gs-muted break-words">
                      {t('admin.oversight.tierSelfReported')}
                    </p>
                    <p className="text-lg font-bold text-gs-text mt-0.5">
                      {comm.selfReportedCount}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-gs-border bg-gs-surface p-3">
                    <p className="text-[11px] text-gs-muted break-words">
                      {t('admin.oversight.tierCommunityConfirmed')}
                    </p>
                    <p className="text-lg font-bold text-gs-text mt-0.5">
                      {comm.communityConfirmedCount}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-gs-border bg-gs-surface p-3">
                    <p className="text-[11px] text-gs-muted break-words">
                      {t('admin.oversight.tierVerified')}
                    </p>
                    <p className="text-lg font-bold text-gs-success-fg mt-0.5">
                      {comm.verifiedCount}
                    </p>
                  </div>
                </div>

                {comm.recentStewardActions.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-gs-muted">
                      {t('admin.oversight.recentActions')}
                    </p>
                    <div className="divide-y divide-gs-border rounded-lg border border-gs-border bg-gs-surface overflow-hidden">
                      {comm.recentStewardActions.slice(0, 5).map((act) => (
                        <div
                          key={act.id}
                          className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-gs-text">
                              {act.actionType.replace(/_/g, ' ')}
                            </span>
                            {act.targetLabel && (
                              <span className="text-gs-muted"> · {act.targetLabel}</span>
                            )}
                            {act.reason && (
                              <p className="text-[11px] text-gs-muted break-words">{act.reason}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0 text-[11px] text-gs-muted tabular-nums">
                            <span className="uppercase font-semibold text-gs-text">
                              {act.status}
                            </span>
                            <span>{new Date(act.createdAt).toLocaleDateString()}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Contested Records & Disputes Oversight */}
      <div className="bg-gs-surface rounded-2xl border border-gs-border p-5 sm:p-7 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gs-border pb-4">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gs-text flex items-center gap-2">
              <Scale className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
              <span>
                {t('admin.oversight.disputesHeading', { count: filteredDisputes.length })}
              </span>
            </h2>
            <p className="text-xs text-gs-muted mt-0.5">
              {t('admin.oversight.disputesSubtitle')}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'open' as const, label: t('admin.oversight.filterOpen') },
                { id: 'closed' as const, label: t('admin.oversight.filterClosed') },
                { id: 'all' as const, label: t('admin.oversight.filterAll') },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setDisputeFilter(f.id)}
                className={`min-h-11 px-4 py-2 rounded-full border text-xs font-semibold transition ${
                  disputeFilter === f.id
                    ? 'bg-gs-green border-gs-green text-gs-surface'
                    : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-bg'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="rounded-xl border border-gs-border bg-gs-bg p-6 text-center text-xs text-gs-muted">
            {t('admin.oversight.loadingDisputes')}
          </div>
        ) : filteredDisputes.length === 0 ? (
          <div className="rounded-xl border border-gs-border bg-gs-bg p-5 text-xs text-gs-muted flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-gs-success-fg shrink-0" aria-hidden="true" />
            <span>
              {disputeFilter === 'open'
                ? t('admin.oversight.noDisputesOpen')
                : disputeFilter === 'closed'
                  ? t('admin.oversight.noDisputesClosed')
                  : t('admin.oversight.noDisputesAll')}
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredDisputes.map((d) => (
              <div
                key={`${d.communityId}_${d.id}`}
                className="rounded-xl border border-gs-border bg-gs-bg p-4 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-gs-text break-words">{d.targetLabel}</p>
                    <p className="text-xs text-gs-muted break-words">
                      {d.communityName} · {d.targetKind} ·{' '}
                      {t(
                        d.alternativeAccountsCount === 1
                          ? 'admin.oversight.alternativeAccountsSingular'
                          : 'admin.oversight.alternativeAccountsPlural',
                        { count: d.alternativeAccountsCount },
                      )}
                    </p>
                  </div>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase shrink-0 ${
                      d.status === 'resolved' || d.status === 'closed' || d.status === 'dismissed'
                        ? 'bg-gs-success-bg border-gs-border text-gs-success-fg'
                        : 'bg-gs-warning-bg border-gs-border text-gs-warning-fg'
                    }`}
                  >
                    {d.status}
                  </span>
                </div>
                {d.reason && (
                  <p className="text-xs text-gs-text leading-relaxed break-words">{d.reason}</p>
                )}
                {d.decisionSummary && (
                  <p className="text-xs text-gs-muted border-t border-gs-border pt-2 break-words">
                    {t('admin.oversight.stewardDecision', { summary: d.decisionSummary })}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
