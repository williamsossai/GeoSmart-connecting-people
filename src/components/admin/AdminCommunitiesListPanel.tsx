import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Filter,
  Mail,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  adminActivateCommunityFs,
  adminListCommunityStewardsFs,
  adminListStewardInvitesFs,
} from '../../lib/admin-repo.ts';
import type {
  CommunityCounterLedger,
  CommunitySteward,
  Release2Community,
  StewardInviteRecord,
} from '../../types.ts';
import { useTranslation } from '../../i18n/LanguageContext.tsx';

type CommunityFilter = 'all' | 'forming' | 'active' | 'needs_steward';

interface AdminCommunitiesListPanelProps {
  communitiesList: Array<{
    community: Release2Community;
    counters: CommunityCounterLedger | null;
  }>;
  loading?: boolean;
  recentNotice?: { message: string; communityId?: string } | null;
  onDismissNotice?: () => void;
  onInviteStewardForCommunity: (communityId: string) => void;
  onOpenCreateCommunity: () => void;
  onChanged: () => Promise<void> | void;
}

function formatPlaceLine(c: Release2Community, fallbackLabel: string): string {
  const parts = [c.village, c.district, c.region, c.country]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  const unique: string[] = [];
  for (const part of parts) {
    if (!unique.some((u) => u.toLowerCase() === part.toLowerCase())) {
      unique.push(part);
    }
  }
  return unique.join(', ') || fallbackLabel;
}

export const AdminCommunitiesListPanel: React.FC<AdminCommunitiesListPanelProps> = ({
  communitiesList,
  loading = false,
  recentNotice = null,
  onDismissNotice,
  onInviteStewardForCommunity,
  onOpenCreateCommunity,
  onChanged,
}) => {
  const { t } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<CommunityFilter>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(null);
  const [stewardsByCommunity, setStewardsByCommunity] = useState<
    Record<string, CommunitySteward[]>
  >({});
  const [pendingInvitesByCommunity, setPendingInvitesByCommunity] = useState<
    Record<string, StewardInviteRecord[]>
  >({});
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const showSearchAndFilters = communitiesList.length >= 6;

  // Load steward names & pending steward invitations for displayed communities
  useEffect(() => {
    let cancelled = false;

    const loadStewardMetadata = async () => {
      try {
        const invites = await adminListStewardInvitesFs();
        if (!cancelled) {
          const grouped: Record<string, StewardInviteRecord[]> = {};
          for (const inv of invites) {
            if (inv.status !== 'pending') continue;
            if (!grouped[inv.communityId]) grouped[inv.communityId] = [];
            grouped[inv.communityId].push(inv);
          }
          setPendingInvitesByCommunity(grouped);
        }
      } catch {
        // Non-fatal
      }

      const withStewards = communitiesList.filter(
        ({ community }) => community.stewardCount > 0 || community.hasVettedSteward,
      );
      if (withStewards.length === 0) return;

      const results = await Promise.allSettled(
        withStewards.map(async ({ community }) => {
          const list = await adminListCommunityStewardsFs(community.id);
          return { communityId: community.id, list };
        }),
      );

      if (cancelled) return;
      const map: Record<string, CommunitySteward[]> = {};
      for (const res of results) {
        if (res.status === 'fulfilled') {
          map[res.value.communityId] = res.value.list.filter((s) => s.status === 'active');
        }
      }
      setStewardsByCommunity(map);
    };

    void loadStewardMetadata();
    return () => {
      cancelled = true;
    };
  }, [communitiesList]);

  const filterCounts = useMemo(() => {
    let forming = 0;
    let active = 0;
    let needsSteward = 0;
    for (const { community } of communitiesList) {
      if (community.status === 'active') active++;
      else forming++;
      const activeStewards = stewardsByCommunity[community.id] || [];
      const hasSteward =
        activeStewards.length > 0 ||
        community.stewardCount > 0 ||
        Boolean(community.hasVettedSteward);
      if (!hasSteward) needsSteward++;
    }
    return {
      all: communitiesList.length,
      forming,
      active,
      needsSteward,
    };
  }, [communitiesList, stewardsByCommunity]);

  const filteredCommunities = useMemo(() => {
    if (!showSearchAndFilters) return communitiesList;

    const q = searchQuery.trim().toLowerCase();
    return communitiesList.filter(({ community }) => {
      const activeStewards = stewardsByCommunity[community.id] || [];
      const hasSteward =
        activeStewards.length > 0 ||
        community.stewardCount > 0 ||
        Boolean(community.hasVettedSteward);

      if (filter === 'forming' && community.status === 'active') return false;
      if (filter === 'active' && community.status !== 'active') return false;
      if (filter === 'needs_steward' && hasSteward) return false;

      if (q) {
        const stewardNames = activeStewards.map((s) => s.personDisplayName).join(' ');
        const haystack = [
          community.name,
          community.village,
          community.district,
          community.region,
          community.country,
          stewardNames,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [showSearchAndFilters, communitiesList, searchQuery, filter, stewardsByCommunity]);

  const selectedEntry = useMemo(
    () => communitiesList.find(({ community }) => community.id === selectedCommunityId) || null,
    [communitiesList, selectedCommunityId],
  );

  const handleActivate = async (community: Release2Community) => {
    setActivatingId(community.id);
    setActionErr(null);
    setActionMsg(null);
    try {
      await adminActivateCommunityFs(
        community.id,
        `Activated "${community.name}" from Admin tools`,
      );
      setActionMsg(t('admin.communities.activatedNotice', { name: community.name }));
      await onChanged();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : t('admin.communities.activateError'));
    } finally {
      setActivatingId(null);
    }
  };

  const filterOptions = [
    { id: 'all' as const, label: t('admin.communities.filterAll'), count: filterCounts.all },
    {
      id: 'forming' as const,
      label: t('admin.communities.filterForming'),
      count: filterCounts.forming,
    },
    {
      id: 'active' as const,
      label: t('admin.communities.filterActive'),
      count: filterCounts.active,
    },
    {
      id: 'needs_steward' as const,
      label: t('admin.communities.filterNeedsSteward'),
      count: filterCounts.needsSteward,
    },
  ];

  const activeFilterOption = filterOptions.find((o) => o.id === filter);

  return (
    <div className="space-y-3">
      {/* Notice banner (e.g. right after creating a community) */}
      {recentNotice && (
        <div
          role="status"
          className="rounded-2xl border border-gs-border bg-gs-success-bg px-4 py-3 text-xs text-gs-success-fg flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="font-medium break-words">{recentNotice.message}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {recentNotice.communityId && (
              <button
                type="button"
                onClick={() => onInviteStewardForCommunity(recentNotice.communityId!)}
                className="min-h-11 px-3.5 rounded-full bg-gs-green text-gs-surface text-xs font-bold inline-flex items-center gap-1.5 hover:opacity-95 transition"
              >
                <Mail className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('admin.communities.inviteSteward')}</span>
              </button>
            )}
            {onDismissNotice && (
              <button
                type="button"
                onClick={onDismissNotice}
                aria-label={t('admin.communities.dismissMessage')}
                className="h-11 w-11 rounded-full text-gs-success-fg hover:bg-gs-surface/40 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {actionMsg && (
        <div
          role="status"
          className="rounded-xl border border-gs-border bg-gs-success-bg px-3.5 py-2.5 text-xs font-medium text-gs-success-fg flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{actionMsg}</span>
        </div>
      )}

      {actionErr && (
        <div
          role="alert"
          className="rounded-xl border border-gs-border bg-gs-error-bg px-3.5 py-2.5 text-xs font-medium text-gs-error-fg flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{actionErr}</span>
        </div>
      )}

      {/* Search bar + single Filters button (shown only when there are 6+ communities) */}
      {showSearchAndFilters && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0 flex items-center">
            <Search
              className="w-[18px] h-[18px] text-gs-muted absolute left-4 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('admin.communities.searchPlaceholder')}
              aria-label={t('admin.communities.searchAria')}
              className="w-full min-h-11 pl-11 pr-11 rounded-full bg-gs-field border border-transparent text-sm text-gs-text placeholder:text-gs-muted focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={t('admin.communities.clearSearchAria')}
                className="absolute right-0 h-11 w-11 rounded-full text-gs-muted hover:text-gs-text flex items-center justify-center"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen(true)}
            aria-expanded={filtersOpen}
            className={`min-h-11 px-3.5 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition ${
              filter !== 'all'
                ? 'bg-gs-green-tint border-gs-green text-gs-green'
                : 'bg-gs-surface border-gs-border text-gs-text hover:bg-gs-field'
            }`}
          >
            <Filter className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {filter !== 'all' && activeFilterOption
                ? activeFilterOption.label
                : t('admin.communities.filtersButton')}
            </span>
          </button>
        </div>
      )}

      {/* Community cards */}
      {loading && communitiesList.length === 0 ? (
        <div className="space-y-3">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 animate-pulse space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="h-4 w-36 rounded bg-gs-field" />
                <div className="h-5 w-16 rounded-full bg-gs-field" />
              </div>
              <div className="h-3 w-28 rounded bg-gs-field" />
              <div className="h-1.5 w-full rounded bg-gs-field" />
              <div className="flex items-center justify-between">
                <div className="h-3 w-36 rounded bg-gs-field" />
                <div className="h-3 w-24 rounded bg-gs-field" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredCommunities.length === 0 ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
          <p className="text-sm font-semibold text-gs-text">
            {communitiesList.length === 0
              ? t('admin.communities.emptyTitle')
              : t('admin.communities.emptyFilteredTitle')}
          </p>
          <p className="text-xs text-gs-muted">
            {communitiesList.length === 0
              ? t('admin.communities.emptyBody')
              : t('admin.communities.emptyFilteredBody')}
          </p>
          {communitiesList.length === 0 && (
            <button
              type="button"
              onClick={onOpenCreateCommunity}
              className="min-h-11 px-5 rounded-full bg-gs-green text-gs-surface text-xs font-bold hover:opacity-95 transition"
            >
              {t('admin.communities.createFull')}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredCommunities.map(({ community, counters }) => {
            const confirmedCount =
              (counters?.residentConfirmedCount ?? 0) + (counters?.extendedConfirmedCount ?? 0);
            const threshold = Math.max(1, community.activationThreshold || 20);
            const progressPct = Math.min(
              100,
              Math.max(
                0,
                confirmedCount > 0
                  ? Math.round((confirmedCount / threshold) * 100)
                  : community.activationProgressPercent || 0,
              ),
            );
            const thresholdMet = confirmedCount >= threshold;
            const activeStewards = stewardsByCommunity[community.id] || [];
            const hasSteward =
              activeStewards.length > 0 ||
              community.stewardCount > 0 ||
              Boolean(community.hasVettedSteward);

            let stewardLabel = t('admin.communities.noStewardYet');
            let stewardToneClass = 'text-gs-warning-fg font-semibold';
            if (activeStewards.length === 1) {
              const name =
                activeStewards[0].personDisplayName || t('admin.communities.stewardAppointed');
              stewardLabel = t('admin.communities.stewardLine', { name });
              stewardToneClass = 'text-gs-text font-medium';
            } else if (activeStewards.length > 1) {
              const name = `${activeStewards[0].personDisplayName} +${activeStewards.length - 1}`;
              stewardLabel = t('admin.communities.stewardLine', { name });
              stewardToneClass = 'text-gs-text font-medium';
            } else if (hasSteward) {
              stewardLabel = t('admin.communities.stewardLine', {
                name: t('admin.communities.stewardAppointed'),
              });
              stewardToneClass = 'text-gs-text font-medium';
            }

            const isActive = community.status === 'active';
            const progressLabel = t('admin.communities.confirmedProgress', {
              confirmed: confirmedCount,
              threshold,
            });

            // Show only the single action that applies:
            // - "Invite a steward" when there is no steward
            // - "Activate" only once the member threshold is met (and not already active)
            // - Otherwise no action buttons on the card
            const singleAction: 'invite' | 'activate' | null = !hasSteward
              ? 'invite'
              : !isActive && thresholdMet
                ? 'activate'
                : null;

            return (
              <article
                key={community.id}
                className="rounded-2xl border border-gs-border bg-gs-surface overflow-hidden hover:border-gs-green/40 transition"
              >
                <button
                  type="button"
                  onClick={() => setSelectedCommunityId(community.id)}
                  aria-label={t('admin.communities.openDetailAria', { name: community.name })}
                  className="w-full text-left p-3.5 space-y-2.5 block hover:bg-gs-field/40 transition focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gs-green"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-[15px] font-bold text-gs-text leading-snug break-words">
                        {community.name}
                      </h3>
                      <p className="text-xs text-gs-muted mt-0.5 break-words">
                        {formatPlaceLine(community, t('admin.communities.locationNotSet'))}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        isActive
                          ? 'bg-gs-success-bg text-gs-success-fg'
                          : 'bg-gs-warning-bg text-gs-warning-fg'
                      }`}
                    >
                      {isActive
                        ? t('admin.communities.statusActive')
                        : t('admin.communities.statusForming')}
                    </span>
                  </div>

                  {/* Confirmed members progress bar */}
                  <div className="space-y-1.5 pt-0.5">
                    <div
                      className="h-1.5 w-full rounded-full bg-gs-field overflow-hidden"
                      role="progressbar"
                      aria-valuenow={confirmedCount}
                      aria-valuemin={0}
                      aria-valuemax={threshold}
                      aria-label={progressLabel}
                    >
                      <div
                        className="h-full rounded-full bg-gs-green transition-all"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs tabular-nums">
                      <span className="text-gs-muted">{progressLabel}</span>
                      <span className={stewardToneClass}>{stewardLabel}</span>
                    </div>
                  </div>
                </button>

                {singleAction === 'invite' && (
                  <div className="px-3.5 pb-3 pt-2 border-t border-gs-border/70">
                    <button
                      type="button"
                      onClick={() => onInviteStewardForCommunity(community.id)}
                      className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-bg hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center gap-1.5 transition"
                    >
                      <Mail className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
                      <span>{t('admin.communities.inviteSteward')}</span>
                    </button>
                  </div>
                )}

                {singleAction === 'activate' && (
                  <div className="px-3.5 pb-3 pt-2 border-t border-gs-border/70">
                    <button
                      type="button"
                      disabled={activatingId === community.id}
                      onClick={() => void handleActivate(community)}
                      className="min-h-11 px-4 rounded-full bg-gs-green-tint text-gs-green hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {activatingId === community.id
                          ? t('admin.communities.activating')
                          : t('admin.communities.activate')}
                      </span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Status Filter Bottom Sheet (shown when 6+ communities & Filters tapped) */}
      {filtersOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="communities-filters-sheet-title"
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
          onClick={() => setFiltersOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-sm bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 shadow-xl"
          >
            <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />
            <div className="flex items-center justify-between gap-2">
              <h3
                id="communities-filters-sheet-title"
                className="text-base font-bold text-gs-text"
              >
                {t('admin.communities.filtersSheetTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                aria-label={t('admin.communities.filtersCloseAria')}
                className="h-11 w-11 -mr-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-1.5">
              {filterOptions.map((opt) => {
                const selected = filter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setFilter(opt.id);
                      setFiltersOpen(false);
                    }}
                    className={`w-full min-h-11 px-4 rounded-xl border text-left flex items-center justify-between gap-3 text-sm transition tabular-nums ${
                      selected
                        ? 'bg-gs-green-tint border-gs-green text-gs-green font-bold'
                        : 'bg-gs-surface border-gs-border text-gs-text font-medium hover:bg-gs-field'
                    }`}
                  >
                    <span>
                      {opt.label}
                      {opt.count > 0 && opt.id !== 'all' ? ` (${opt.count})` : ''}
                    </span>
                    {selected && <Check className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Community Detail Sheet (opened by tapping a community card) */}
      {selectedEntry && (() => {
        const { community, counters } = selectedEntry;
        const confirmedCount =
          (counters?.residentConfirmedCount ?? 0) + (counters?.extendedConfirmedCount ?? 0);
        const resCnt = counters?.residentConfirmedCount ?? 0;
        const extCnt = counters?.extendedConfirmedCount ?? 0;
        const threshold = Math.max(1, community.activationThreshold || 20);
        const progressPct = Math.min(
          100,
          Math.max(
            0,
            confirmedCount > 0
              ? Math.round((confirmedCount / threshold) * 100)
              : community.activationProgressPercent || 0,
          ),
        );
        const isActive = community.status === 'active';
        const activeStewards = stewardsByCommunity[community.id] || [];
        const pendingInvites = pendingInvitesByCommunity[community.id] || [];

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="community-detail-sheet-title"
            className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-gs-text/45 backdrop-blur-[1px]"
            onClick={() => setSelectedCommunityId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full md:max-w-lg bg-gs-surface rounded-t-3xl md:rounded-2xl border-t md:border border-gs-border p-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-4 shadow-xl max-h-[88dvh] overflow-y-auto"
            >
              <div aria-hidden="true" className="w-10 h-1 rounded-full bg-gs-border mx-auto md:hidden" />

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      id="community-detail-sheet-title"
                      className="text-lg font-bold text-gs-text break-words"
                    >
                      {community.name}
                    </h3>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                        isActive
                          ? 'bg-gs-success-bg text-gs-success-fg'
                          : 'bg-gs-warning-bg text-gs-warning-fg'
                      }`}
                    >
                      {isActive
                        ? t('admin.communities.statusActive')
                        : t('admin.communities.statusForming')}
                    </span>
                  </div>
                  <p className="text-xs text-gs-muted break-words">
                    {formatPlaceLine(community, t('admin.communities.locationNotSet'))}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCommunityId(null)}
                  aria-label={t('admin.communities.detailCloseAria')}
                  className="h-11 w-11 -mr-2 -mt-2 rounded-full flex items-center justify-center text-gs-muted hover:text-gs-text hover:bg-gs-field transition shrink-0"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              {/* Members & Progress */}
              <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-2 tabular-nums">
                <div className="text-xs font-bold uppercase tracking-wide text-gs-muted">
                  {t('admin.communities.detailMembersHeading')}
                </div>
                <div className="h-1.5 w-full rounded-full bg-gs-field overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gs-green transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="text-xs font-semibold text-gs-text">
                  {t('admin.communities.confirmedProgress', {
                    confirmed: confirmedCount,
                    threshold,
                  })}
                </div>
                <div className="text-xs text-gs-muted flex flex-wrap gap-x-3 gap-y-1">
                  <span>
                    {t('admin.communities.detailResidentsExtended', {
                      residents: resCnt,
                      extended: extCnt,
                    })}
                  </span>
                  <span>
                    {t('admin.communities.detailMinGroup', { count: community.minGroupSize })}
                  </span>
                </div>
              </div>

              {/* Stewards */}
              <div className="rounded-xl border border-gs-border bg-gs-bg p-3.5 space-y-2">
                <div className="text-xs font-bold uppercase tracking-wide text-gs-muted">
                  {t('admin.communities.detailStewardsHeading')}
                </div>
                {activeStewards.length > 0 ? (
                  <ul className="space-y-1.5">
                    {activeStewards.map((stew) => (
                      <li
                        key={stew.id}
                        className="text-xs font-semibold text-gs-text flex items-center justify-between gap-2"
                      >
                        <span className="break-words">{stew.personDisplayName}</span>
                        <span className="text-[11px] font-medium text-gs-muted capitalize shrink-0">
                          {stew.role.replace('_', ' ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : community.stewardCount > 0 || community.hasVettedSteward ? (
                  <p className="text-xs font-medium text-gs-text">
                    {t('admin.communities.stewardAppointed')}
                  </p>
                ) : (
                  <p className="text-xs font-semibold text-gs-warning-fg">
                    {t('admin.communities.noStewardYet')}
                  </p>
                )}
                {pendingInvites.length > 0 && (
                  <p className="text-xs text-gs-muted">
                    {t(
                      pendingInvites.length === 1
                        ? 'admin.communities.detailPendingInviteSingular'
                        : 'admin.communities.detailPendingInvitePlural',
                      { count: pendingInvites.length },
                    )}
                  </p>
                )}
              </div>

              {community.description?.trim() && (
                <div className="space-y-1">
                  <div className="text-xs font-bold uppercase tracking-wide text-gs-muted">
                    {t('admin.communities.detailDescriptionHeading')}
                  </div>
                  <p className="text-xs text-gs-text whitespace-pre-wrap break-words leading-relaxed">
                    {community.description}
                  </p>
                </div>
              )}

              {community.rulesText?.trim() && (
                <div className="space-y-1">
                  <div className="text-xs font-bold uppercase tracking-wide text-gs-muted">
                    {t('admin.communities.detailRulesHeading')}
                  </div>
                  <p className="text-xs text-gs-text whitespace-pre-wrap break-words leading-relaxed">
                    {community.rulesText}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const id = community.id;
                    setSelectedCommunityId(null);
                    onInviteStewardForCommunity(id);
                  }}
                  className="min-h-11 px-4 rounded-full border border-gs-border bg-gs-bg hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center gap-1.5 transition"
                >
                  <Mail className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
                  <span>{t('admin.communities.inviteSteward')}</span>
                </button>
                {!isActive && (
                  <button
                    type="button"
                    disabled={activatingId === community.id}
                    onClick={async () => {
                      await handleActivate(community);
                      setSelectedCommunityId(null);
                    }}
                    className="min-h-11 px-4 rounded-full bg-gs-green text-gs-surface hover:opacity-95 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      {activatingId === community.id
                        ? t('admin.communities.activating')
                        : t('admin.communities.activate')}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
