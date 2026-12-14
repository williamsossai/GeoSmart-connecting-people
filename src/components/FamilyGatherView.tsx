import React from 'react';
import { CalendarDays, FolderHeart } from 'lucide-react';
import { FamilyGroupsView } from './FamilyGroupsView.tsx';
import { FamilyEventsView } from './FamilyEventsView.tsx';
import { useInvitationNotifications } from './InvitationNotificationsContext.tsx';

interface FamilyGatherViewProps {
  mode: 'groups' | 'events';
  onModeChange: (mode: 'groups' | 'events') => void;
  headerAction?: React.ReactNode;
}

export const FamilyGatherView: React.FC<FamilyGatherViewProps> = ({
  mode,
  onModeChange,
  headerAction,
}) => {
  const { groupsPendingCount } = useInvitationNotifications();

  const modeSwitcher = (
    <div
      role="tablist"
      aria-label="Groups and events"
      className="flex items-stretch border-b border-slate-200"
    >
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'groups'}
        onClick={() => onModeChange('groups')}
        className={`flex min-h-11 flex-1 sm:flex-initial items-center justify-center gap-2 whitespace-nowrap border-b-2 px-4 text-xs transition ${
          mode === 'groups'
            ? 'border-[#05224C] font-semibold text-[#05224C]'
            : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
        }`}
      >
        <FolderHeart className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Groups</span>
        {groupsPendingCount > 0 && (
          <span className="min-w-5 rounded-full bg-amber-100 px-1.5 py-0.5 text-center text-[10px] font-bold leading-4 text-amber-900 tabular-nums">
            {groupsPendingCount > 99 ? '99+' : groupsPendingCount}
          </span>
        )}
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={mode === 'events'}
        onClick={() => onModeChange('events')}
        className={`flex min-h-11 flex-1 sm:flex-initial items-center justify-center gap-2 whitespace-nowrap border-b-2 px-4 text-xs transition ${
          mode === 'events'
            ? 'border-[#05224C] font-semibold text-[#05224C]'
            : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
        }`}
      >
        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Events</span>
      </button>
    </div>
  );

  return mode === 'events' ? (
    <FamilyEventsView headerAction={headerAction} topSlot={modeSwitcher} />
  ) : (
    <FamilyGroupsView headerAction={headerAction} topSlot={modeSwitcher} />
  );
};
