import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, Plus } from 'lucide-react';
import {
  adminListCommunitiesFs,
  adminUpdateCommunityThresholdFs,
} from '../../lib/firestore-repo.ts';
import type { CommunityCounterLedger, Release2Community } from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';
import { AdminCommunitiesListPanel } from './AdminCommunitiesListPanel.tsx';
import { AdminStewardRequestsPanel } from './AdminStewardRequestsPanel.tsx';
import { AdminCommunityOversightPanel } from './AdminCommunityOversightPanel.tsx';
import { AdminCreateCommunitySheet } from './AdminCreateCommunitySheet.tsx';

export type CommunitiesSubSection = 'communities' | 'stewards' | 'oversight' | 'thresholds';

export interface StewardQuickLaunchState {
  subView: 'requests' | 'invite' | 'communities';
  openCreate: boolean;
  nonce: number;
}

interface CommunitiesAreaProps {
  subSection: CommunitiesSubSection;
  onSubSectionChange: (next: CommunitiesSubSection) => void;
  pendingStewardRequestsCount: number;
  openDisputesCount: number;
  stewardRequestDeepLinkId: string | null;
  onClearStewardDeepLink: () => void;
  stewardQuickLaunch: StewardQuickLaunchState;
  onStewardQuickLaunch: (next: Omit<StewardQuickLaunchState, 'nonce'>) => void;
  preselectedInviteCommunityId: string | null;
  onPreselectInviteCommunity: (id: string | null) => void;
  createCommunityOpen: boolean;
  onCreateCommunityOpenChange: (open: boolean) => void;
  refreshNonce?: number;
  onBadgeCountsChanged: () => Promise<void> | void;
}

export const CommunitiesArea: React.FC<CommunitiesAreaProps> = ({
  subSection,
  onSubSectionChange,
  pendingStewardRequestsCount,
  openDisputesCount,
  stewardRequestDeepLinkId,
  onClearStewardDeepLink,
  stewardQuickLaunch,
  onStewardQuickLaunch,
  preselectedInviteCommunityId,
  onPreselectInviteCommunity,
  createCommunityOpen,
  onCreateCommunityOpenChange,
  refreshNonce = 0,
  onBadgeCountsChanged,
}) => {
  const { t } = useTranslation();

  const [communitiesList, setCommunitiesList] = useState<
    Array<{ community: Release2Community; counters: CommunityCounterLedger | null }>
  >([]);
  const [communitiesLoading, setCommunitiesLoading] = useState(true);
  const [stewardsRefreshNonce, setStewardsRefreshNonce] = useState(0);
  const [oversightRefreshNonce, setOversightRefreshNonce] = useState(0);
  const [recentNotice, setRecentNotice] = useState<{
    message: string;
    communityId?: string;
  } | null>(null);

  // Threshold editor state
  const [editingCommunityId, setEditingCommunityId] = useState<string | null>(null);
  const [thresholdDraft, setThresholdDraft] = useState<string>('');
  const [thresholdReason, setThresholdReason] = useState<string>('');
  const [thresholdSaving, setThresholdSaving] = useState(false);
  const [thresholdNotice, setThresholdNotice] = useState<string | null>(null);
  const [thresholdError, setThresholdError] = useState<string | null>(null);

  const loadCommunities = useCallback(async () => {
    try {
      const rows = await adminListCommunitiesFs();
      setCommunitiesList(rows);
    } catch (err) {
      console.error('Failed to fetch communities:', err);
    } finally {
      setCommunitiesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCommunities();
  }, [loadCommunities]);

  // Refresh only the currently active Communities sub-section when the shared top-bar refresh runs
  useEffect(() => {
    if (!refreshNonce) return;
    if (subSection === 'stewards') {
      setStewardsRefreshNonce((n) => n + 1);
    } else if (subSection === 'oversight') {
      setOversightRefreshNonce((n) => n + 1);
    } else {
      void loadCommunities();
    }
    // Trigger strictly on refreshNonce increments
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshNonce]);

  const handleCommunitiesChanged = useCallback(async () => {
    await Promise.allSettled([loadCommunities(), Promise.resolve(onBadgeCountsChanged())]);
  }, [loadCommunities, onBadgeCountsChanged]);

  const countLabel =
    communitiesList.length === 1
      ? t('admin.communities.countSingular', { count: communitiesList.length })
      : t('admin.communities.countPlural', { count: communitiesList.length });

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3 pb-6 space-y-3">
      {/* Header: title with count and Create button only */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[24px] sm:text-[26px] font-bold leading-tight text-gs-text tracking-tight">
            {t('admin.communities.title')}
          </h2>
          <p className="text-[13px] text-gs-muted mt-0.5 tabular-nums">{countLabel}</p>
        </div>
        <button
          type="button"
          onClick={() => onCreateCommunityOpenChange(true)}
          className="min-h-11 px-4 rounded-full bg-gs-green text-gs-surface text-[13px] font-bold inline-flex items-center justify-center gap-1.5 shrink-0 hover:opacity-95 transition"
        >
          <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('admin.communities.createButton')}</span>
        </button>
      </div>

      {/* Text-only underline tabs with hidden scrollbars */}
      <div
        role="tablist"
        aria-label={t('admin.communities.title')}
        className="flex items-center gap-5 overflow-x-auto gs-no-scrollbar border-b border-gs-border -mx-4 px-4 sm:mx-0 sm:px-0"
      >
        {(
          [
            {
              id: 'communities' as const,
              label: t('admin.communities.chip.communities'),
              count: 0,
              showDot: false,
            },
            {
              id: 'stewards' as const,
              label: t('admin.communities.chip.stewards'),
              count: pendingStewardRequestsCount,
              showDot: false,
            },
            {
              id: 'oversight' as const,
              label: t('admin.communities.chip.oversight'),
              count: openDisputesCount,
              showDot: openDisputesCount > 0,
            },
            {
              id: 'thresholds' as const,
              label: t('admin.communities.chip.thresholds'),
              count: 0,
              showDot: false,
            },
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
              <span>
                {sub.id === 'stewards' && sub.count > 0
                  ? `${sub.label} (${sub.count})`
                  : sub.label}
              </span>
              {sub.showDot && (
                <>
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-gs-error-fg shrink-0"
                  />
                  <span className="sr-only">
                    {t('admin.communities.oversightDotAria', { count: sub.count })}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {subSection === 'communities' && (
        <AdminCommunitiesListPanel
          communitiesList={communitiesList}
          loading={communitiesLoading}
          recentNotice={recentNotice}
          onDismissNotice={() => setRecentNotice(null)}
          onInviteStewardForCommunity={(communityId) => {
            onClearStewardDeepLink();
            onPreselectInviteCommunity(communityId);
            onStewardQuickLaunch({ subView: 'invite', openCreate: false });
            onSubSectionChange('stewards');
          }}
          onOpenCreateCommunity={() => onCreateCommunityOpenChange(true)}
          onChanged={handleCommunitiesChanged}
        />
      )}

      {subSection === 'stewards' && (
        <AdminStewardRequestsPanel
          initialRequestId={stewardRequestDeepLinkId}
          initialSubView={stewardQuickLaunch.subView}
          openCreateCommunity={stewardQuickLaunch.openCreate}
          preselectedCommunityId={preselectedInviteCommunityId}
          launchNonce={stewardQuickLaunch.nonce}
          refreshNonce={stewardsRefreshNonce}
          onChanged={handleCommunitiesChanged}
        />
      )}

      {subSection === 'oversight' && (
        <AdminCommunityOversightPanel refreshNonce={oversightRefreshNonce} />
      )}

      {subSection === 'thresholds' && (
        <div className="bg-gs-surface rounded-2xl border border-gs-border p-4 sm:p-6 space-y-5">
          <div>
            <h3 className="text-base font-bold text-gs-text">
              {t('admin.communities.thresholdsTitle')}
            </h3>
            <p className="text-xs text-gs-muted mt-0.5">{t('admin.communities.thresholdsDesc')}</p>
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
              {t('admin.communities.thresholdsEmpty')}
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
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-gs-text break-words">
                            {community.name}
                          </span>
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
                        <p className="text-xs text-gs-muted break-words">
                          {[
                            community.village,
                            community.district,
                            community.region,
                            community.country,
                          ]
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
                        {isEditing ? t('common.close') : t('admin.communities.editThreshold')}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs tabular-nums">
                      <div className="min-w-0 rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted break-words">
                          {t('admin.communities.statThreshold')}
                        </p>
                        <p className="text-sm font-bold text-gs-text">
                          {community.activationThreshold}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted break-words">
                          {t('admin.communities.statMinGroup')}
                        </p>
                        <p className="text-sm font-bold text-gs-text">{community.minGroupSize}</p>
                      </div>
                      <div className="min-w-0 rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted break-words">
                          {t('admin.communities.statProgress')}
                        </p>
                        <p className="text-sm font-bold text-gs-green">
                          {community.activationProgressPercent}%
                        </p>
                      </div>
                      <div className="min-w-0 rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted break-words">
                          {t('admin.communities.statResidents')}
                        </p>
                        <p className="text-sm font-bold text-gs-text break-words">
                          {resCnt}
                          {!bothMeetMin && (
                            <span className="ml-1 text-[10px] font-normal text-gs-muted">
                              {t('admin.communities.hiddenToMembers')}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-xl bg-gs-surface border border-gs-border p-2.5">
                        <p className="text-[11px] text-gs-muted break-words">
                          {t('admin.communities.statExtended')}
                        </p>
                        <p className="text-sm font-bold text-gs-text break-words">
                          {extCnt}
                          {!bothMeetMin && (
                            <span className="ml-1 text-[10px] font-normal text-gs-muted">
                              {t('admin.communities.hiddenToMembers')}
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
                          if (
                            !Number.isFinite(parsed) ||
                            parsed < community.minGroupSize ||
                            parsed > 10000
                          ) {
                            setThresholdError(
                              t('admin.communities.thresholdRangeError', {
                                min: community.minGroupSize,
                              }),
                            );
                            return;
                          }
                          if (thresholdReason.trim().length < 3) {
                            setThresholdError(t('admin.communities.thresholdReasonError'));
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
                              t('admin.communities.thresholdUpdatedNotice', {
                                name: updated.name,
                                threshold: updated.activationThreshold,
                                status: updated.status,
                              }),
                            );
                            setEditingCommunityId(null);
                            setThresholdReason('');
                            await handleCommunitiesChanged();
                          } catch (err) {
                            console.error('Could not update community threshold:', err);
                            setThresholdError(t('admin.communities.thresholdUpdateError'));
                          } finally {
                            setThresholdSaving(false);
                          }
                        }}
                        className="rounded-xl border border-gs-border bg-gs-surface p-3.5 space-y-3"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="block space-y-1">
                            <span className="text-[11px] font-semibold uppercase text-gs-muted">
                              {t('admin.communities.newThresholdLabel', {
                                min: community.minGroupSize,
                              })}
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
                              {t('admin.communities.auditReasonLabel')}
                            </span>
                            <input
                              type="text"
                              required
                              minLength={3}
                              value={thresholdReason}
                              onChange={(e) => setThresholdReason(e.target.value)}
                              placeholder={t('admin.communities.auditReasonPlaceholder')}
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
                            {t('common.cancel')}
                          </button>
                          <button
                            type="submit"
                            disabled={thresholdSaving}
                            className="min-h-11 px-5 rounded-full bg-gs-green text-gs-surface text-xs font-semibold hover:opacity-95 disabled:opacity-50 transition"
                          >
                            {thresholdSaving
                              ? t('common.saving')
                              : t('admin.communities.saveThreshold')}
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

      {/* Create community full-screen sheet */}
      <AdminCreateCommunitySheet
        open={createCommunityOpen}
        onClose={() => onCreateCommunityOpenChange(false)}
        onCreated={async (created) => {
          onCreateCommunityOpenChange(false);
          onSubSectionChange('communities');
          setRecentNotice({
            message: t('admin.communities.createdNotice', { name: created.name }),
            communityId: created.communityId,
          });
          await handleCommunitiesChanged();
        }}
      />
    </div>
  );
};
