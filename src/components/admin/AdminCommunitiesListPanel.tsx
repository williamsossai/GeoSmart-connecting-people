import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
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
  // Deduplicate adjacent identical segments (e.g. village == district)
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
  const [stewardsByCommunity, setStewardsByCommunity] = useState<
    Record<string, CommunitySteward[]>
  >({});
  const [pendingInvitesByCommunity, setPendingInvitesByCommunity] = useState<
    Record<string, StewardInviteRecord[]>
  >({});
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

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
  }, [communitiesList, searchQuery, filter, stewardsByCommunity]);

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

      {/* Search bar matching Communities.dc.html */}
      <div className="relative flex items-center">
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

      {/* Filter chips matching Communities.dc.html (scrollable, no clipping) */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 -mx-4 px-4 sm:mx-0 sm:px-0">
        {(
          [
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
          ] as const
        ).map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setFilter(chip.id)}
            className={`min-h-11 px-4 rounded-full text-[13px] font-semibold border whitespace-nowrap shrink-0 transition tabular-nums ${
              filter === chip.id
                ? 'bg-gs-green text-gs-surface border-gs-green'
                : 'bg-gs-surface text-gs-text border-gs-border hover:bg-gs-field'
            }`}
          >
            {chip.label}
            {chip.count > 0 && chip.id !== 'all' ? ` (${chip.count})` : ''}
          </button>
        ))}
      </div>

      {/* Community cards */}
      {loading && communitiesList.length === 0 ? (
        <div className="space-y-2.5">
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
        <div className="space-y-2.5">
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
            const activeStewards = stewardsByCommunity[community.id] || [];
            const pendingInvites = pendingInvitesByCommunity[community.id] || [];
            const hasSteward =
              activeStewards.length > 0 ||
              community.stewardCount > 0 ||
              Boolean(community.hasVettedSteward);

            let stewardLabel = t('admin.communities.noStewardYet');
            let stewardToneClass = 'text-gs-warning-fg font-semibold';
            if (activeStewards.length === 1) {
              stewardLabel =
                activeStewards[0].personDisplayName || t('admin.communities.stewardAppointed');
              stewardToneClass = 'text-gs-text font-semibold';
            } else if (activeStewards.length > 1) {
              stewardLabel = `${activeStewards[0].personDisplayName} +${activeStewards.length - 1}`;
              stewardToneClass = 'text-gs-text font-semibold';
            } else if (hasSteward) {
              stewardLabel = t('admin.communities.stewardAppointed');
              stewardToneClass = 'text-gs-text font-semibold';
            } else if (pendingInvites.length > 0) {
              stewardLabel = t('admin.communities.stewardInvited');
              stewardToneClass = 'text-gs-text font-semibold';
            }

            const isActive = community.status === 'active';
            const progressLabel = t('admin.communities.confirmedProgress', {
              confirmed: confirmedCount,
              threshold,
            });

            return (
              <div
                key={community.id}
                className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5"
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

                {/* Inline quick actions when steward is needed or community is ready to activate */}
                {(!hasSteward || !isActive) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-gs-border/70">
                    <button
                      type="button"
                      onClick={() => onInviteStewardForCommunity(community.id)}
                      className="min-h-11 px-3.5 rounded-full border border-gs-border bg-gs-bg hover:bg-gs-field text-xs font-semibold text-gs-text inline-flex items-center gap-1.5 transition"
                    >
                      <Mail className="w-3.5 h-3.5 text-gs-green shrink-0" aria-hidden="true" />
                      <span>{t('admin.communities.inviteSteward')}</span>
                    </button>
                    {!isActive && (
                      <button
                        type="button"
                        disabled={activatingId === community.id}
                        onClick={() => void handleActivate(community)}
                        className="min-h-11 px-3.5 rounded-full bg-gs-green-tint text-gs-green hover:opacity-90 text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-60"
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
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
