import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, GitBranch, Search, Shield, X } from 'lucide-react';
import type { AccessibleWallBranch } from '../types.ts';

interface BranchPickerMenuProps {
  branches: AccessibleWallBranch[];
  selectedBranchKey: string;
  onSelect: (branchKey: string) => void;
}

function formatCompactActivityTime(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Active just now';
  if (diffSec < 3600) return `Active ${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `Active ${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `Active ${Math.floor(diffSec / 86400)}d ago`;
  return `Active ${new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

function buildBranchSubline(branch: AccessibleWallBranch): string {
  const parts: string[] = [];
  const activity = formatCompactActivityTime(branch.lastActivityAt);
  if (activity) parts.push(activity);

  if (branch.accessRole !== 'owner') {
    parts.push(`Shared by ${branch.branchOwnerName}`);
  } else if ((branch.invitedCount || 0) > 0) {
    const n = branch.invitedCount || 0;
    parts.push(`Shared with ${n} ${n === 1 ? 'person' : 'people'}`);
  }

  if (branch.memberCount > 0) {
    parts.push(`${branch.memberCount} ${branch.memberCount === 1 ? 'relative' : 'relatives'}`);
  } else if (parts.length === 0) {
    parts.push('No relatives yet');
  }

  return parts.join(' · ');
}

export const BranchPickerMenu: React.FC<BranchPickerMenuProps> = ({
  branches,
  selectedBranchKey,
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showMoreBranches, setShowMoreBranches] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedBranch = useMemo(
    () => branches.find((b) => b.branchKey === selectedBranchKey) || branches[0] || null,
    [branches, selectedBranchKey],
  );

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const showSearch = branches.length > 5;

  const grouped = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matches = q
      ? branches.filter((b) =>
          `${b.branchLabel} ${b.branchOwnerName} ${b.description}`.toLowerCase().includes(q),
        )
      : branches;

    const recentOwned: AccessibleWallBranch[] = [];
    const sharedWithYou: AccessibleWallBranch[] = [];
    const mainGroups: AccessibleWallBranch[] = [];
    const moreBranches: AccessibleWallBranch[] = [];

    for (const b of matches) {
      if (b.accessRole !== 'owner') {
        sharedWithYou.push(b);
      } else if (b.isSharedOrActive) {
        recentOwned.push(b);
      } else if (b.branchScope !== 'person' && b.memberCount > 0) {
        mainGroups.push(b);
      } else {
        moreBranches.push(b);
      }
    }

    return {
      totalMatches: matches.length,
      recentOwned,
      sharedWithYou,
      mainGroups,
      moreBranches,
    };
  }, [branches, searchQuery]);

  if (!selectedBranch) {
    return <span className="text-[13px] font-semibold text-gs-text">Family updates</span>;
  }

  if (branches.length <= 1) {
    return (
      <span className="inline-flex min-h-10 max-w-full items-center gap-1.5 text-[13px] font-semibold text-gs-text">
        <Shield className="h-3.5 w-3.5 shrink-0 text-gs-green" aria-hidden="true" />
        <span className="break-words">{selectedBranch.branchLabel}</span>
      </span>
    );
  }

  const handleChoose = (branchKey: string) => {
    onSelect(branchKey);
    setOpen(false);
    setSearchQuery('');
  };

  const renderBranchRow = (branch: AccessibleWallBranch) => {
    const isSelected = branch.branchKey === selectedBranchKey;
    return (
      <button
        key={branch.branchKey}
        type="button"
        role="option"
        aria-selected={isSelected}
        onClick={() => handleChoose(branch.branchKey)}
        className={`flex min-h-11 w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gs-green ${
          isSelected ? 'bg-gs-green-tint text-gs-green' : 'text-gs-text hover:bg-gs-field'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold leading-snug">{branch.branchLabel}</div>
          <div className="truncate text-[12px] text-gs-muted">{buildBranchSubline(branch)}</div>
        </div>
        {isSelected && <Check className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />}
      </button>
    );
  };

  const isSearching = Boolean(searchQuery.trim());
  const hasPrimaryGroups =
    grouped.recentOwned.length > 0 ||
    grouped.sharedWithYou.length > 0 ||
    grouped.mainGroups.length > 0;

  return (
    <div ref={containerRef} className="relative min-w-0 max-w-full">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Choose family branch. Currently ${selectedBranch.branchLabel}`}
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (!next) setSearchQuery('');
            return next;
          });
        }}
        className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-gs-border bg-gs-surface px-3.5 py-2 text-left text-[14px] font-semibold text-gs-text transition hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
      >
        <GitBranch className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
        <span className="truncate max-w-[180px] sm:max-w-[260px]">{selectedBranch.branchLabel}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-gs-muted transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Family branches"
          className="absolute left-0 top-full z-40 mt-2 flex max-h-[70vh] w-[min(calc(100vw-2rem),360px)] flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-xl"
        >
          {showSearch && (
            <div className="shrink-0 border-b border-gs-border p-2.5">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3 h-4 w-4 text-gs-muted"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search branches…"
                  aria-label="Search family branches"
                  className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg pl-9 pr-9 py-2 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear branch search"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-1 flex h-9 w-9 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-3">
            {grouped.totalMatches === 0 ? (
              <p className="px-3 py-6 text-center text-[13px] text-gs-muted">
                No branches match &ldquo;{searchQuery.trim()}&rdquo;.
              </p>
            ) : (
              <>
                {grouped.recentOwned.length > 0 && (
                  <div className="space-y-0.5">
                    <p className="px-3 pt-1 pb-1 text-[12px] font-semibold text-gs-muted">
                      Recent &amp; active
                    </p>
                    {grouped.recentOwned.map(renderBranchRow)}
                  </div>
                )}

                {grouped.sharedWithYou.length > 0 && (
                  <div className="space-y-0.5">
                    <p className="px-3 pt-1 pb-1 text-[12px] font-semibold text-gs-muted">
                      Shared with you
                    </p>
                    {grouped.sharedWithYou.map(renderBranchRow)}
                  </div>
                )}

                {grouped.mainGroups.length > 0 && (
                  <div className="space-y-0.5">
                    <p className="px-3 pt-1 pb-1 text-[12px] font-semibold text-gs-muted">
                      Your family groups
                    </p>
                    {grouped.mainGroups.map(renderBranchRow)}
                  </div>
                )}

                {grouped.moreBranches.length > 0 && (
                  <div className="space-y-0.5">
                    {isSearching || !hasPrimaryGroups ? (
                      <>
                        {hasPrimaryGroups && (
                          <p className="px-3 pt-1 pb-1 text-[12px] font-semibold text-gs-muted">
                            Other branches
                          </p>
                        )}
                        {grouped.moreBranches.map(renderBranchRow)}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowMoreBranches((v) => !v)}
                          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold text-gs-green hover:bg-gs-field"
                        >
                          <span>
                            {showMoreBranches
                              ? 'Hide individual branches'
                              : `More branches (${grouped.moreBranches.length})`}
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 transition-transform duration-150 ${
                              showMoreBranches ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                        {showMoreBranches && grouped.moreBranches.map(renderBranchRow)}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
