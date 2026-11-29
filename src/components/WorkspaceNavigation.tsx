import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Compass, Home, MapPin, UserRound, Users } from 'lucide-react';
import { useInvitationNotifications } from './InvitationNotificationsContext.tsx';
import {
  FamilySubView,
  getWorkspacePath,
  WorkspaceRoute,
  WorkspaceSection,
  workspaceSections,
} from '../lib/workspace-routes.ts';

interface WorkspaceNavigationProps {
  route: WorkspaceRoute;
  onNavigate: (section: WorkspaceSection, familyView?: FamilySubView) => void;
}

const icons = {
  overview: Home,
  profile: UserRound,
  family: Users,
  community: Compass,
  place: MapPin,
};

const sectionTabs: Record<WorkspaceSection, Array<{ id: FamilySubView; label: string; shortLabel: string; hint: string }>> = {
  overview: [{ id: 'overview', label: 'Summary', shortLabel: 'Summary', hint: 'Your relationship overview' }],
  profile: [{ id: 'overview', label: 'Profile details', shortLabel: 'Profile', hint: 'Your personal profile' }],
  family: [
    { id: 'overview', label: 'Family overview', shortLabel: 'Overview', hint: 'Connections and relatives' },
    { id: 'tree', label: 'Family tree', shortLabel: 'Tree', hint: 'Explore your family tree' },
    { id: 'groups', label: 'Groups', shortLabel: 'Groups', hint: 'Organise relatives into family groups' },
    { id: 'invitations', label: 'Invitations', shortLabel: 'Invites', hint: 'Pending invitations and recent activity' },
    { id: 'stories', label: 'Family stories', shortLabel: 'Stories', hint: 'Private voice and video memories' },
  ],
  community: [{ id: 'overview', label: 'Communities', shortLabel: 'Communities', hint: 'Your connected communities' }],
  place: [{ id: 'overview', label: 'Places', shortLabel: 'Places', hint: 'Your geographic story' }],
};

const followLink = (
  event: React.MouseEvent<HTMLAnchorElement>,
  onNavigate: () => void,
) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  onNavigate();
};

export const WorkspaceNavigation: React.FC<WorkspaceNavigationProps> = ({ route, onNavigate }) => {
  const [isSecondaryOpen, setIsSecondaryOpen] = useState(false);
  const { pendingCount, groupsPendingCount, hasUnreadActivity, alertsEnabled } = useInvitationNotifications();
  const showInvitationActivity = alertsEnabled && hasUnreadActivity;
  const tabs = sectionTabs[route.section];
  const activeSectionLabel = workspaceSections.find((item) => item.id === route.section)?.label || 'Section';
  const activeFamilyView = route.section === 'family' ? route.familyView : 'overview';

  const navigateFromPrimary = (section: WorkspaceSection) => {
    const sameSection = section === route.section;
    onNavigate(section);
    setIsSecondaryOpen((isOpen) => (sameSection ? !isOpen : true));
  };

  const renderDesktopPrimaryLinks = () => (
    <nav aria-label="Primary menu" className="space-y-1">
      {workspaceSections.map((section) => {
        const Icon = icons[section.id];
        const selected = route.section === section.id;
        const href = getWorkspacePath(section.id);
        return (
          <a
            key={section.id}
            href={href}
            aria-current={selected ? 'page' : undefined}
            aria-expanded={selected ? isSecondaryOpen : undefined}
            aria-controls={selected && isSecondaryOpen ? 'secondary-menu-desktop' : undefined}
            onClick={(event) => followLink(event, () => navigateFromPrimary(section.id))}
            className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
              selected ? 'bg-[#05224C] text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="relative inline-flex items-center gap-1.5">
              {section.label}
              {section.id === 'family' && showInvitationActivity && (
                <>
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-300 ring-2 ring-current/20" />
                  <span className="sr-only">New invitation activity</span>
                </>
              )}
            </span>
          </a>
        );
      })}
    </nav>
  );

  const renderDesktopSecondaryLinks = () => (
    <nav
      id="secondary-menu-desktop"
      aria-label={`${activeSectionLabel} menu`}
      className="space-y-1"
    >
      {tabs.map((tab) => {
        const selected = activeFamilyView === tab.id;
        const href = getWorkspacePath(route.section, tab.id);
        return (
          <a
            key={tab.id}
            href={href}
            aria-current={selected ? 'page' : undefined}
            onClick={(event) => followLink(event, () => onNavigate(route.section, tab.id))}
            className={`block rounded-xl px-3 py-3 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#05224C] ${
              selected ? 'bg-sky-50 text-[#05224C] ring-1 ring-sky-200' : 'text-slate-700 hover:bg-white'
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="block text-sm font-semibold">{tab.label}</span>
              {tab.id === 'invitations' && (
                <span className="inline-flex items-center gap-1.5">
                  {showInvitationActivity && <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-500" />}
                  {pendingCount > 0 && (
                    <span aria-label={`${pendingCount} pending invitations`} className="min-w-5 rounded-full bg-sky-100 px-1.5 py-0.5 text-center text-[10px] font-bold leading-4 text-sky-900">
                      {pendingCount > 99 ? '99+' : pendingCount}
                    </span>
                  )}
                  {(showInvitationActivity || pendingCount > 0) && (
                    <span className="sr-only">
                      {showInvitationActivity ? 'New invitation activity. ' : ''}
                      {pendingCount > 0 ? `${pendingCount} pending invitations.` : ''}
                    </span>
                  )}
                </span>
              )}
              {tab.id === 'groups' && groupsPendingCount > 0 && (
                <span aria-label={`${groupsPendingCount} pending group invitations`} className="min-w-5 rounded-full bg-amber-100 px-1.5 py-0.5 text-center text-[10px] font-bold leading-4 text-amber-900">
                  {groupsPendingCount > 99 ? '99+' : groupsPendingCount}
                </span>
              )}
            </span>
            <span className="mt-1 block text-xs text-slate-500">{tab.hint}</span>
          </a>
        );
      })}
    </nav>
  );

  return (
    <>
      {/* Mobile contextual sub-navigation: only shown for multi-view sections (Family), using a clean underline strip instead of pill buttons */}
      {tabs.length > 1 && (
        <div className="border-b border-slate-200 bg-white lg:hidden">
          <nav
            id="secondary-menu-compact"
            aria-label={`${activeSectionLabel} menu`}
            className="flex overflow-x-auto overscroll-x-contain px-3"
          >
            {tabs.map((tab) => {
              const selected = activeFamilyView === tab.id;
              const href = getWorkspacePath(route.section, tab.id);
              const badgeCount =
                tab.id === 'invitations'
                  ? pendingCount
                  : tab.id === 'groups'
                    ? groupsPendingCount
                    : 0;
              return (
                <a
                  key={tab.id}
                  href={href}
                  aria-current={selected ? 'page' : undefined}
                  onClick={(event) => followLink(event, () => onNavigate(route.section, tab.id))}
                  className={`relative inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 text-xs transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#05224C] ${
                    selected
                      ? 'border-[#05224C] font-semibold text-[#05224C]'
                      : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span>{tab.shortLabel}</span>
                  {tab.id === 'invitations' && showInvitationActivity && (
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                  )}
                  {badgeCount > 0 && (
                    <span className="text-[11px] font-semibold text-sky-700">
                      {badgeCount > 99 ? '99+' : badgeCount}
                    </span>
                  )}
                </a>
              );
            })}
          </nav>
        </div>
      )}

      {/* Mobile thumb-first bottom navigation bar */}
      <nav
        aria-label="Primary menu"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/90 bg-white/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        <div className="mx-auto flex h-15 max-w-lg items-stretch justify-around px-1">
          {workspaceSections.map((section) => {
            const Icon = icons[section.id];
            const selected = route.section === section.id;
            const href = getWorkspacePath(section.id);
            return (
              <a
                key={section.id}
                href={href}
                aria-current={selected ? 'page' : undefined}
                onClick={(event) => followLink(event, () => onNavigate(section.id))}
                className={`relative flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#05224C] ${
                  selected ? 'font-semibold text-[#05224C]' : 'font-medium text-slate-500 hover:text-slate-800'
                }`}
              >
                {selected && (
                  <span aria-hidden="true" className="absolute top-0 h-0.5 w-7 rounded-full bg-[#05224C]" />
                )}
                <span className="relative">
                  <Icon className="h-5 w-5" strokeWidth={selected ? 2.2 : 1.8} aria-hidden="true" />
                  {section.id === 'family' && showInvitationActivity && (
                    <>
                      <span aria-hidden="true" className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />
                      <span className="sr-only">New invitation activity</span>
                    </>
                  )}
                </span>
                <span className="truncate">{section.label}</span>
              </a>
            );
          })}
        </div>
      </nav>

      {/* Desktop workspace sidebar: primary menu stays visible while the contextual secondary pane expands beside it. */}
      <div className="hidden shrink-0 lg:flex">
        <aside className="w-56 border-r border-slate-200 bg-white px-4 py-6">
          <div className="mb-4 flex items-center justify-between px-3">
            <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Primary menu</h2>
            <button
              type="button"
              aria-label={isSecondaryOpen ? 'Collapse secondary menu' : 'Expand secondary menu'}
              aria-expanded={isSecondaryOpen}
              aria-controls={isSecondaryOpen ? 'secondary-menu-desktop' : undefined}
              onClick={() => setIsSecondaryOpen((isOpen) => !isOpen)}
              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-[#05224C] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#05224C]"
            >
              {isSecondaryOpen ? <ChevronLeft className="h-4 w-4" aria-hidden="true" /> : <ChevronRight className="h-4 w-4" aria-hidden="true" />}
            </button>
          </div>
          {renderDesktopPrimaryLinks()}
        </aside>
        {isSecondaryOpen && (
          <aside className="w-56 border-r border-slate-200 bg-slate-50/80 px-4 py-6">
            <div className="mb-1 flex items-center justify-between px-3">
              <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{activeSectionLabel}</h2>
              <button
                type="button"
                aria-label="Collapse secondary menu"
                onClick={() => setIsSecondaryOpen(false)}
                className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-[#05224C] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#05224C]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mb-4 px-3 text-xs text-slate-500">Choose a view</p>
            {renderDesktopSecondaryLinks()}
          </aside>
        )}
      </div>
    </>
  );
};
