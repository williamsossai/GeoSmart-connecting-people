import React, { useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  MessageSquare,
  Search,
  Settings,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import type { CommunityMembershipSummary } from '../types.ts';
import type { WorkspaceSection } from '../lib/workspace-routes.ts';

interface NavigationProps {
  section: WorkspaceSection;
  isDeeperScreen: boolean;
  screenTitle: string;
  screenSubtitle?: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSearchSubmit?: () => void;
  onBack: () => void;
  onNavigateProfile: () => void;
  onNavigateConnections: () => void;
  onNavigateSettings: () => void;
  onNavigateMessages: () => void;
  onNavigateNotifications: () => void;
  onNavigateManagedCommunities: (communityId?: string) => void;
  onNavigateAdmin: () => void;
  isProfileMenuOpen: boolean;
  onProfileMenuOpenChange: (open: boolean) => void;
  managedCommunities: CommunityMembershipSummary[];
  notificationsCount: number;
  messagesCount?: number;
  connectionsWaitingCount?: number;
  isPlatformAdmin: boolean;
}

const SEARCH_PLACEHOLDERS: Partial<Record<WorkspaceSection, string>> = {
  overview: 'Search GeoSmart',
  family: 'Search your family',
  community: 'Search communities',
};

export const Navigation: React.FC<NavigationProps> = ({
  section,
  isDeeperScreen,
  screenTitle,
  screenSubtitle,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onBack,
  onNavigateProfile,
  onNavigateConnections,
  onNavigateSettings,
  onNavigateMessages,
  onNavigateNotifications,
  onNavigateManagedCommunities,
  onNavigateAdmin,
  isProfileMenuOpen,
  onProfileMenuOpenChange,
  managedCommunities,
  notificationsCount,
  messagesCount = 0,
  connectionsWaitingCount = 0,
  isPlatformAdmin,
}) => {
  const { currentUser, userOverview } = useAuth();
  const avatarButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  const firstName = userOverview?.person?.firstName || '';
  const lastName = userOverview?.person?.lastName || '';
  const displayName =
    userOverview?.user.displayName ||
    (firstName ? `${firstName} ${lastName}`.trim() : currentUser?.email?.split('@')[0] || 'Member');

  useEffect(() => {
    if (isProfileMenuOpen) {
      wasOpenRef.current = true;
      const timer = window.setTimeout(() => {
        closeButtonRef.current?.focus();
      }, 0);
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onProfileMenuOpenChange(false);
        }
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        window.clearTimeout(timer);
        document.removeEventListener('keydown', handleKeyDown);
      };
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      avatarButtonRef.current?.focus();
    }
    return undefined;
  }, [isProfileMenuOpen, onProfileMenuOpenChange]);

  const searchPlaceholder = !isDeeperScreen ? SEARCH_PLACEHOLDERS[section] : undefined;
  const managedSummaryText =
    managedCommunities.length === 1
      ? managedCommunities[0].community.name
      : managedCommunities.length > 1
        ? `${managedCommunities.length} communities`
        : '';

  const closeMenuAnd = (action: () => void) => {
    onProfileMenuOpenChange(false);
    action();
  };

  return (
    <>
      <header className="relative z-30 h-16 shrink-0 bg-gs-bg border-b border-gs-border/60">
        <div className="flex h-full items-center gap-1 px-2 pl-3 sm:px-4">
          {/* Left slot: Avatar on top-level tabs, Back button on deeper screens */}
          {isDeeperScreen ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-text transition hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <ArrowLeft className="h-6 w-6" strokeWidth={1.9} aria-hidden="true" />
            </button>
          ) : (
            <button
              ref={avatarButtonRef}
              type="button"
              onClick={() => onProfileMenuOpenChange(true)}
              aria-label="Open your profile menu"
              aria-expanded={isProfileMenuOpen}
              aria-haspopup="dialog"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full p-0 transition hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <UserAvatar
                firstName={firstName}
                lastName={lastName}
                displayName={displayName}
                avatarUrl={userOverview?.profile?.avatarUrl}
                avatarStyle={userOverview?.profile?.avatarStyle}
                size="md"
                showFrame={false}
                showFlair={false}
                fallbackClassName="bg-gs-green text-white font-bold text-[15px]"
                className="h-11! w-11! text-[15px]"
              />
            </button>
          )}

          {/* Centre slot: Search bar (Home, Family, Community) or Title (Discover / deeper screens) */}
          <div className="flex min-w-0 flex-1 items-center px-1 sm:px-1.5">
            {searchPlaceholder ? (
              <form
                role="search"
                className="flex min-w-0 flex-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  onSearchSubmit?.();
                }}
              >
                <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-[22px] bg-gs-field px-3 sm:px-3.5 text-gs-muted focus-within:ring-2 focus-within:ring-gs-green">
                  <Search className="h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder={searchPlaceholder}
                    aria-label={searchPlaceholder}
                    className="min-w-0 flex-1 border-0 bg-transparent text-[14px] sm:text-[15px] text-gs-text outline-none"
                  />
                  {searchQuery.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      aria-label="Clear search"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-gs-muted hover:text-gs-text"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </label>
              </form>
            ) : screenSubtitle ? (
              <div className="min-w-0">
                <h1 className="m-0 truncate text-[16px] font-bold leading-tight text-gs-text">
                  {screenTitle}
                </h1>
                <div className="truncate text-[12px] leading-tight text-gs-muted">
                  {screenSubtitle}
                </div>
              </div>
            ) : (
              <h1 className="m-0 truncate text-[20px] sm:text-[22px] font-bold text-gs-text">
                {screenTitle}
              </h1>
            )}
          </div>

          {/* Right slot: Messages & Notifications */}
          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={onNavigateMessages}
              aria-label={messagesCount > 0 ? `Messages, ${messagesCount} new` : 'Messages'}
              className={`relative flex h-11 w-11 items-center justify-center rounded-full transition hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                section === 'messages' ? 'text-gs-green' : 'text-gs-text'
              }`}
            >
              <MessageSquare className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
              {messagesCount > 0 && (
                <span className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-[9px] bg-gs-ochre px-1 text-[11px] font-bold text-white tabular-nums">
                  {messagesCount > 99 ? '99+' : messagesCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onNavigateNotifications}
              aria-label={
                notificationsCount > 0 ? `Notifications, ${notificationsCount} new` : 'Notifications'
              }
              className={`relative flex h-11 w-11 items-center justify-center rounded-full transition hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                section === 'notifications' ? 'text-gs-green' : 'text-gs-text'
              }`}
            >
              <Bell className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
              {notificationsCount > 0 && (
                <span className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-[9px] bg-gs-ochre px-1 text-[11px] font-bold text-white tabular-nums">
                  {notificationsCount > 99 ? '99+' : notificationsCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Left-slide Profile Menu Drawer */}
      {isProfileMenuOpen && (
        <div className="fixed inset-0 z-50 flex">
          {/* Dimmed backdrop */}
          <div
            aria-hidden="true"
            onClick={() => onProfileMenuOpenChange(false)}
            className="fixed inset-0 bg-gs-text/45"
          />

          {/* Sliding drawer */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Profile menu"
            className="relative z-10 flex h-full w-[310px] max-w-[85vw] flex-col gap-2 bg-gs-surface px-4 py-6 text-gs-text shadow-[2px_0_12px_rgba(0,0,0,0.2)] overflow-y-auto"
          >
            <button
              ref={closeButtonRef}
              type="button"
              onClick={() => onProfileMenuOpenChange(false)}
              aria-label="Close menu"
              className="absolute right-1 top-3 flex h-11 w-11 items-center justify-center rounded-full text-gs-text transition hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
            >
              <X className="h-[22px] w-[22px]" strokeWidth={2} aria-hidden="true" />
            </button>

            {/* User identity header */}
            <div className="flex items-center gap-3 border-b border-gs-border pt-2 pb-4 pr-8">
              <UserAvatar
                firstName={firstName}
                lastName={lastName}
                displayName={displayName}
                avatarUrl={userOverview?.profile?.avatarUrl}
                avatarStyle={userOverview?.profile?.avatarStyle}
                size="lg"
                showFrame={false}
                showFlair={false}
                fallbackClassName="bg-gs-green text-white font-bold text-[18px]"
                className="h-14 w-14 text-[18px]"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[17px] font-bold text-gs-text">
                  {displayName}
                </div>
                <button
                  type="button"
                  onClick={() => closeMenuAnd(onNavigateProfile)}
                  className="mt-0.5 inline-flex min-h-[32px] items-center text-left text-[14px] font-bold text-gs-green hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  View profile
                </button>
              </div>
            </div>

            {/* Menu items (<= 5 entries) */}
            <nav aria-label="Profile menu options" className="flex flex-col">
              <button
                type="button"
                onClick={() => closeMenuAnd(onNavigateConnections)}
                className="flex min-h-[60px] w-full items-center gap-3 rounded-xl px-1 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                  <UserCheck className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold text-gs-text">
                    Connections
                  </span>
                  {connectionsWaitingCount > 0 && (
                    <span className="block text-[13px] text-gs-muted">
                      {connectionsWaitingCount}{' '}
                      {connectionsWaitingCount === 1 ? 'request waiting' : 'requests waiting'}
                    </span>
                  )}
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => closeMenuAnd(onNavigateSettings)}
                className="flex min-h-[60px] w-full items-center gap-3 rounded-xl px-1 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                  <Settings className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold text-gs-text">
                    Settings
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
              </button>

              {managedCommunities.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    closeMenuAnd(() =>
                      onNavigateManagedCommunities(
                        managedCommunities.length === 1
                          ? managedCommunities[0].communityId
                          : undefined,
                      ),
                    )
                  }
                  className="flex min-h-[60px] w-full items-center gap-3 rounded-xl px-1 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                    <Users className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold text-gs-text">
                      Communities I manage
                    </span>
                    {managedSummaryText && (
                      <span className="block truncate text-[13px] text-gs-muted">
                        {managedSummaryText}
                      </span>
                    )}
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
                </button>
              )}

              {isPlatformAdmin && (
                <button
                  type="button"
                  onClick={() => closeMenuAnd(onNavigateAdmin)}
                  className="flex min-h-[60px] w-full items-center gap-3 rounded-xl px-1 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
                    <Shield className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold text-gs-text">
                      Admin tools
                    </span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" strokeWidth={1.8} aria-hidden="true" />
                </button>
              )}
            </nav>
          </div>
        </div>
      )}
    </>
  );
};
