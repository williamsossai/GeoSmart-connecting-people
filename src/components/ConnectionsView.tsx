import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Search,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  listEnrichedConnectionsFs,
  listMyConnectionRequestsFs,
} from '../lib/firestore-repo.ts';
import {
  CONNECTION_LABEL_OPTIONS,
  formatConnectionLabel,
} from '../lib/connection-labels.ts';
import type { ConnectionLabelType, EnrichedConnectionItem, OpenChatTarget } from '../types.ts';
import type { PersonProfileTarget } from './PersonProfileView.tsx';

type LabelFilterValue = 'all' | ConnectionLabelType | 'none';

interface ConnectionsViewProps {
  onOpenRequests: () => void;
  onOpenPerson?: (target: PersonProfileTarget) => void;
  onOpenMessages?: (target?: OpenChatTarget) => void;
  onOpenDiscoverPeople?: () => void;
  onConnectionsChanged?: () => void;
  refreshNonce?: number;
}

const SHOW_FILTER_OPTIONS: Array<{ id: LabelFilterValue; label: string }> = [
  { id: 'all', label: 'All' },
  ...CONNECTION_LABEL_OPTIONS,
  { id: 'none', label: 'No label' },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export const ConnectionsView: React.FC<ConnectionsViewProps> = ({
  onOpenRequests,
  onOpenPerson,
  onOpenMessages,
  onOpenDiscoverPeople,
  onConnectionsChanged,
  refreshNonce = 0,
}) => {
  const { currentUser } = useAuth();
  const [connections, setConnections] = useState<EnrichedConnectionItem[]>([]);
  const [waitingRequestsCount, setWaitingRequestsCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [labelFilter, setLabelFilter] = useState<LabelFilterValue>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const filterMenuRef = useRef<HTMLDivElement>(null);

  const loadData = useCallback(async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [items, reqs] = await Promise.all([
        listEnrichedConnectionsFs(currentUser.uid),
        listMyConnectionRequestsFs(currentUser.uid),
      ]);
      setConnections(items);
      setWaitingRequestsCount(reqs.incoming.filter((r) => r.status === 'pending').length);
      onConnectionsChanged?.();
    } catch {
      setErrorMsg("We couldn't load your connections right now. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, [currentUser?.uid, onConnectionsChanged]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshNonce]);

  useEffect(() => {
    if (!filterOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(e.target as Node)) {
        setFilterOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFilterOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [filterOpen]);

  const currentFilterLabel = useMemo(
    () => SHOW_FILTER_OPTIONS.find((o) => o.id === labelFilter)?.label || 'All',
    [labelFilter],
  );

  const filteredConnections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return connections.filter((item) => {
      if (labelFilter === 'none') {
        if (item.label !== null) return false;
      } else if (labelFilter !== 'all') {
        if (item.label !== labelFilter) return false;
      }
      if (!q) return true;
      const lbl = formatConnectionLabel(item.label).toLowerCase();
      return (
        item.otherName.toLowerCase().includes(q) ||
        item.placeName.toLowerCase().includes(q) ||
        lbl.includes(q)
      );
    });
  }, [connections, labelFilter, searchQuery]);

  const hasActiveFilter = labelFilter !== 'all' || searchQuery.trim().length > 0;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 py-3 pb-8">
      {/* Search bar */}
      <label className="flex h-12 w-full items-center gap-2 rounded-3xl bg-gs-field px-3.5 text-gs-muted focus-within:ring-2 focus-within:ring-gs-green">
        <Search className="h-5 w-5 shrink-0" aria-hidden="true" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search connections"
          aria-label="Search connections"
          className="w-full min-w-0 flex-1 bg-transparent text-[15px] text-gs-text placeholder:text-gs-muted focus:outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setSearchQuery('')}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gs-muted hover:text-gs-text"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </label>

      {/* Connection requests row */}
      <button
        type="button"
        onClick={onOpenRequests}
        className="flex min-h-[64px] w-full items-center gap-3 rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-3 text-left transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
      >
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-bold text-gs-text">Connection requests</p>
          <p className="text-[13px] text-gs-muted">People who want to connect with you.</p>
        </div>
        {waitingRequestsCount > 0 && (
          <span
            aria-label={`${waitingRequestsCount} waiting`}
            className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full bg-gs-ochre px-1.5 text-[12px] font-bold text-gs-surface"
          >
            {waitingRequestsCount}
          </span>
        )}
        <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
      </button>

      {/* Single "Show" filter button */}
      <div className="relative self-start" ref={filterMenuRef}>
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={filterOpen}
          onClick={() => setFilterOpen((prev) => !prev)}
          className="inline-flex min-h-11 items-center gap-2 rounded-[22px] border border-gs-border bg-gs-surface px-4 text-[14px] font-semibold text-gs-text transition hover:bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <span>Show: {currentFilterLabel}</span>
          <ChevronDown
            className={`h-[18px] w-[18px] text-gs-muted transition-transform ${
              filterOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {filterOpen && (
          <div
            role="listbox"
            aria-label="Filter connections by label"
            className="absolute left-0 top-12 z-30 min-w-[200px] rounded-2xl border border-gs-border bg-gs-surface p-1.5 shadow-md"
          >
            {SHOW_FILTER_OPTIONS.map((opt) => {
              const selected = labelFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    setLabelFilter(opt.id);
                    setFilterOpen(false);
                  }}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-[14px] transition ${
                    selected
                      ? 'bg-gs-green-tint font-bold text-gs-green'
                      : 'font-medium text-gs-text hover:bg-gs-bg'
                  }`}
                >
                  <span>{opt.label}</span>
                  {selected && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl bg-gs-error-bg px-4 py-3 text-[13px] font-medium text-gs-error-fg"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{errorMsg}</span>
        </div>
      )}

      {/* Connections list */}
      {loading ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 space-y-3">
          <div className="h-12 w-full animate-pulse rounded-xl bg-gs-field" />
          <div className="h-12 w-full animate-pulse rounded-xl bg-gs-field" />
          <div className="h-12 w-full animate-pulse rounded-xl bg-gs-field" />
        </div>
      ) : filteredConnections.length > 0 ? (
        <section
          aria-label="Your connections"
          className="divide-y divide-gs-border rounded-2xl border border-gs-border bg-gs-surface px-3.5"
        >
          {filteredConnections.map((item) => {
            const labelText = formatConnectionLabel(item.label);
            return (
              <div
                key={item.connection.id}
                className="flex min-h-[76px] items-center gap-2.5 py-2.5"
              >
                <button
                  type="button"
                  onClick={() =>
                    onOpenPerson?.({
                      uid: item.otherUid,
                      displayName: item.otherName,
                      avatarUrl: item.avatarUrl || undefined,
                      placeName: item.placeName || undefined,
                      suggestionReasons: item.connection.reason
                        ? [item.connection.reason]
                        : undefined,
                    })
                  }
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  {item.avatarUrl ? (
                    <img
                      src={item.avatarUrl}
                      alt={item.otherName}
                      className="h-11 w-11 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-[14px] font-bold text-gs-green">
                      {getInitials(item.otherName)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold text-gs-text">
                      {item.otherName}
                    </p>
                    {(labelText || item.placeName) && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        {labelText && (
                          <span className="inline-block rounded-xl bg-gs-field px-2 py-0.5 text-[11px] font-bold text-gs-text">
                            {labelText}
                          </span>
                        )}
                        {item.placeName && (
                          <span className="truncate text-[13px] text-gs-muted">
                            {item.placeName}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onOpenMessages?.({
                      kind: 'direct',
                      uid: item.otherUid,
                      displayName: item.otherName,
                      avatarUrl: item.avatarUrl || undefined,
                      subtitle: labelText || undefined,
                    })
                  }
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[22px] border-[1.5px] border-gs-green bg-gs-surface px-3.5 text-[14px] font-bold text-gs-green transition hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  Message
                </button>
              </div>
            );
          })}
        </section>
      ) : hasActiveFilter ? (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
          <p className="text-[14px] text-gs-muted">No connections match your filter.</p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setLabelFilter('all');
            }}
            className="min-h-11 rounded-[22px] border border-gs-border bg-gs-surface px-5 text-[14px] font-semibold text-gs-text hover:bg-gs-bg"
          >
            Show all
          </button>
        </section>
      ) : (
        <section className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Users className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="text-[14px] leading-relaxed text-gs-muted">
            Connect with friends, colleagues and neighbours who share a place or community with you.
          </p>
          {onOpenDiscoverPeople && (
            <button
              type="button"
              onClick={onOpenDiscoverPeople}
              className="min-h-11 rounded-[22px] bg-gs-green px-5 text-[14px] font-bold text-gs-surface hover:opacity-95"
            >
              Find people
            </button>
          )}
        </section>
      )}

      <p className="text-[13px] text-gs-muted">Relatives are in the Family tab, not here.</p>
    </div>
  );
};
