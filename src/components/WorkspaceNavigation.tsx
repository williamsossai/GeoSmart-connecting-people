import React from 'react';
import { Compass, GitFork, Home, Users } from 'lucide-react';
import { GeoSmartBrandMark } from './GeoSmartBrandMark.tsx';
import {
  getWorkspacePath,
  primaryTabSections,
  PrimaryTabSection,
  WorkspaceRoute,
  WorkspaceSection,
} from '../lib/workspace-routes.ts';

interface WorkspaceNavigationProps {
  route: WorkspaceRoute;
  onNavigate: (section: WorkspaceSection) => void;
  variant: 'sidebar' | 'bottomBar';
  hidden?: boolean;
}

const TAB_ICONS: Record<PrimaryTabSection, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  overview: Home,
  family: GitFork,
  community: Users,
  discover: Compass,
};

const followLink = (
  event: React.MouseEvent<HTMLAnchorElement>,
  onNavigate: () => void,
) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  onNavigate();
};

export const WorkspaceNavigation: React.FC<WorkspaceNavigationProps> = ({
  route,
  onNavigate,
  variant,
  hidden = false,
}) => {
  if (hidden) return null;

  if (variant === 'sidebar') {
    return (
      <aside className="hidden md:flex w-56 shrink-0 flex-col border-r border-gs-border bg-gs-surface px-3 py-4">
        <nav aria-label="Main" className="flex flex-col gap-1">
          {primaryTabSections.map((tab) => {
            const Icon = TAB_ICONS[tab.id];
            const selected = route.section === tab.id;
            const href = getWorkspacePath(tab.id);
            return (
              <a
                key={tab.id}
                href={href}
                aria-current={selected ? 'page' : undefined}
                onClick={(event) => followLink(event, () => onNavigate(tab.id))}
                className={`flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                  selected
                    ? 'bg-gs-green-tint font-bold text-gs-green'
                    : 'font-medium text-gs-muted hover:bg-gs-bg hover:text-gs-text'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" strokeWidth={selected ? 2.2 : 1.8} aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </a>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-gs-border pt-3 px-2">
          <GeoSmartBrandMark size="sm" />
        </div>
      </aside>
    );
  }

  return (
    <nav
      aria-label="Main"
      className="md:hidden shrink-0 border-t border-gs-border bg-gs-surface px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]"
    >
      <div className="flex h-16 items-center">
        {primaryTabSections.map((tab) => {
          const Icon = TAB_ICONS[tab.id];
          const selected = route.section === tab.id;
          const href = getWorkspacePath(tab.id);
          return (
            <a
              key={tab.id}
              href={href}
              aria-current={selected ? 'page' : undefined}
              onClick={(event) => followLink(event, () => onNavigate(tab.id))}
              className={`flex h-16 flex-1 min-w-0 flex-col items-center justify-center gap-[3px] px-1 text-[12px] transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                selected ? 'font-bold text-gs-green' : 'font-medium text-gs-muted hover:text-gs-text'
              }`}
            >
              <Icon className="h-6 w-6 shrink-0" strokeWidth={selected ? 2.2 : 1.8} aria-hidden="true" />
              <span className="truncate max-w-full">{tab.label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
};
