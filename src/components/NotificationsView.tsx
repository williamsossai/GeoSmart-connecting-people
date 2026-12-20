import React from 'react';
import {
  AlertCircle,
  Bell,
  Briefcase,
  ChevronRight,
  FileEdit,
  MapPin,
  Megaphone,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import type { AppNotificationItem, AppNotificationKind } from '../lib/notifications-repo.ts';

interface NotificationsViewProps {
  items: AppNotificationItem[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onSelectItem: (item: AppNotificationItem) => void;
  onMarkAnnouncementsRead: () => void;
  onOpenDiscover: () => void;
  onOpenNotificationSettings: () => void;
}

function formatRelativeTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function getNotificationIcon(kind: AppNotificationKind): {
  icon: React.ReactNode;
  toneClass: string;
} {
  switch (kind) {
    case 'connection_request':
      return {
        icon: <UserPlus className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-green-tint text-gs-green',
      };
    case 'suggested_edit':
      return {
        icon: <FileEdit className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-warning-bg text-gs-warning-fg',
      };
    case 'family_invitation':
    case 'family_group_invitation':
      return {
        icon: <Users className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-green-tint text-gs-green',
      };
    case 'community_announcement':
      return {
        icon: <Megaphone className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-green-tint text-gs-green',
      };
    case 'steward_invite':
    case 'steward_request_update':
      return {
        icon: <ShieldCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-green-tint text-gs-green',
      };
    case 'admin_steward_request':
      return {
        icon: <ShieldCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-warning-bg text-gs-warning-fg',
      };
    case 'admin_join_request':
      return {
        icon: <UserCheck className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-warning-bg text-gs-warning-fg',
      };
    case 'admin_resource_approval':
      return {
        icon: <Briefcase className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-warning-bg text-gs-warning-fg',
      };
    case 'admin_place_fact_approval':
      return {
        icon: <MapPin className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />,
        toneClass: 'bg-gs-warning-bg text-gs-warning-fg',
      };
  }
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  items,
  loading,
  error,
  onRefresh,
  onSelectItem,
  onMarkAnnouncementsRead,
  onOpenDiscover,
  onOpenNotificationSettings,
}) => {
  const hasUnreadAnnouncements = items.some(
    (item) => item.kind === 'community_announcement' && item.isUnread,
  );

  if (loading && items.length === 0) {
    return (
      <div
        aria-label="Loading notifications"
        className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-2.5"
      >
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="flex items-center gap-3 rounded-2xl border border-gs-border bg-gs-surface p-3.5"
          >
            <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-gs-field" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-4 w-3/4 animate-pulse rounded bg-gs-field" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-gs-field" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-3 pb-8 space-y-3">
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-gs-error-bg px-4 py-3 text-[13px] font-medium text-gs-error-fg"
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-9 shrink-0 rounded-full border border-gs-error-fg/30 bg-gs-surface px-3 text-[12px] font-bold text-gs-error-fg"
          >
            Try again
          </button>
        </div>
      )}

      {/* Subtle top row for marking announcements read / adjusting preferences */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <button
          type="button"
          onClick={onOpenNotificationSettings}
          className="inline-flex min-h-10 items-center text-[13px] font-bold text-gs-green hover:underline"
        >
          Notification settings
        </button>

        {hasUnreadAnnouncements && (
          <button
            type="button"
            onClick={onMarkAnnouncementsRead}
            className="inline-flex min-h-10 items-center text-[13px] font-semibold text-gs-muted hover:text-gs-text"
          >
            Mark announcements read
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface px-6 py-10 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Bell className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[17px] font-bold text-gs-text">You&apos;re all caught up</h2>
            <p className="mx-auto max-w-sm text-[14px] leading-relaxed text-gs-muted">
              Connection requests, suggested edits and community updates will appear here.
            </p>
          </div>
          <div className="pt-1">
            <button
              type="button"
              onClick={onOpenDiscover}
              className="inline-flex min-h-[48px] items-center justify-center rounded-[24px] bg-gs-green px-6 text-[15px] font-bold text-gs-surface transition hover:opacity-95"
            >
              Explore Discover
            </button>
          </div>
        </div>
      ) : (
        <ul
          aria-label="Notifications"
          className="rounded-2xl border border-gs-border bg-gs-surface divide-y divide-gs-border overflow-hidden"
        >
          {items.map((item) => {
            const { icon, toneClass } = getNotificationIcon(item.kind);
            const timeText = formatRelativeTime(item.createdAtMs);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelectItem(item)}
                  className="flex min-h-[72px] w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-gs-green"
                >
                  <span
                    className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${toneClass}`}
                  >
                    {icon}
                    {item.isUnread && (
                      <span
                        aria-label="New"
                        className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-gs-surface bg-gs-ochre"
                      />
                    )}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 flex-1 text-[15px] font-semibold leading-snug text-gs-text break-words">
                        {item.title}
                      </span>
                      {timeText && (
                        <span className="shrink-0 text-[12px] text-gs-muted whitespace-nowrap">
                          {timeText}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-snug text-gs-muted break-words">
                      {item.subtitle}
                    </span>
                  </span>

                  <ChevronRight
                    className="h-5 w-5 shrink-0 text-gs-muted"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
