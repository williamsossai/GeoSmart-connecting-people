import React, { useMemo, useState } from 'react';
import {
  Sparkles,
  Compass,
  Wrench,
  Heart,
  Languages,
  Trophy,
  Shapes,
  Users,
  Palette,
  Lock,
  X,
} from 'lucide-react';
import {
  TRAIT_CATEGORY_PALETTE,
  computeCommonTreeTraits,
  summarizeTreeTraitLegend,
  type CommonTreeTraitGroup,
} from '../lib/family-tree-traits.ts';
import { getDisplayRelationshipLabel } from '../lib/family-relationships.ts';
import { UserAvatar } from './UserAvatar.tsx';
import type { FamilyTreeGraph, FamilyTreeNode, TraitCategory } from '../types.ts';

export const TraitCategoryIcon: React.FC<{
  category: TraitCategory;
  className?: string;
}> = ({ category, className = 'w-3.5 h-3.5' }) => {
  switch (category) {
    case 'talent':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'hobby':
      return <Compass className={className} aria-hidden="true" />;
    case 'skill':
      return <Wrench className={className} aria-hidden="true" />;
    case 'passion':
      return <Heart className={className} aria-hidden="true" />;
    case 'language':
      return <Languages className={className} aria-hidden="true" />;
    case 'sport':
      return <Trophy className={className} aria-hidden="true" />;
    case 'craft':
      return <Shapes className={className} aria-hidden="true" />;
  }
};

interface TreeTraitLegendProps {
  tree: FamilyTreeGraph;
  activeCategory: TraitCategory | 'none' | null;
  onSelectCategory: (category: TraitCategory | 'none' | null) => void;
  spotlightLabel?: string | null;
  onClearSpotlight?: () => void;
}

export const TreeTraitLegend: React.FC<TreeTraitLegendProps> = ({
  tree,
  activeCategory,
  onSelectCategory,
  spotlightLabel,
  onClearSpotlight,
}) => {
  const summary = useMemo(() => summarizeTreeTraitLegend(tree), [tree]);

  return (
    <section
      aria-label="Colour by trait legend"
      className="rounded-2xl border border-gs-border bg-gs-surface p-3 sm:p-4 space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 text-xs font-bold text-gs-text">
            <Palette className="w-4 h-4 text-gs-green shrink-0" aria-hidden="true" />
            <span>Colour by dominant accepted trait</span>
          </div>
          <p className="text-[11px] text-gs-muted leading-relaxed">
            Shades each person by their top accepted trait category in your visible tree. Counts include only visible people who chose to share traits.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {spotlightLabel && onClearSpotlight && (
            <button
              type="button"
              onClick={onClearSpotlight}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[22px] border border-gs-border bg-gs-green-tint px-3 py-1.5 text-xs font-semibold text-gs-green hover:opacity-90 transition"
            >
              <span>Showing: {spotlightLabel}</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {activeCategory !== null && (
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="inline-flex min-h-10 items-center gap-1 rounded-[22px] border border-gs-border bg-gs-surface px-3 py-1.5 text-xs font-semibold text-gs-text hover:bg-gs-field transition"
            >
              <span>Show all</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter tree highlight by trait category">
        {summary.categories.map((entry) => {
          const palette = TRAIT_CATEGORY_PALETTE[entry.category];
          const isSelected = activeCategory === entry.category;
          const hasPeople = entry.personCount > 0;
          return (
            <button
              key={entry.category}
              type="button"
              aria-pressed={isSelected}
              disabled={!hasPeople}
              onClick={() => onSelectCategory(isSelected ? null : entry.category)}
              className={`inline-flex min-h-11 sm:min-h-9 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gs-green ${
                isSelected
                  ? `${palette.activeButtonClass} font-semibold`
                  : hasPeople
                  ? `${palette.cardBgClass} ${palette.cardBorderClass} ${palette.cardHoverBorderClass} ${palette.textClass}`
                  : 'border-gs-border bg-gs-field text-gs-muted cursor-not-allowed'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 rounded-sm border shrink-0 ${
                  hasPeople
                    ? `${palette.swatchBgClass} ${palette.swatchBorderClass}`
                    : 'bg-gs-field border-gs-border'
                }`}
              />
              <TraitCategoryIcon category={entry.category} className="w-3.5 h-3.5 shrink-0" />
              <span>{entry.label}</span>
              <span className="tabular-nums font-bold">{entry.personCount}</span>
            </button>
          );
        })}

        <button
          type="button"
          aria-pressed={activeCategory === 'none'}
          disabled={summary.noTraitsCount === 0}
          onClick={() => onSelectCategory(activeCategory === 'none' ? null : 'none')}
          className={`inline-flex min-h-11 sm:min-h-9 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gs-green ${
            activeCategory === 'none'
              ? 'border-gs-text bg-gs-field text-gs-text font-semibold'
              : summary.noTraitsCount > 0
              ? 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
              : 'border-gs-border bg-gs-field text-gs-muted cursor-not-allowed'
          }`}
        >
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm border border-gs-border bg-gs-surface shrink-0" />
          <span>No shared traits</span>
          <span className="tabular-nums font-bold">{summary.noTraitsCount}</span>
        </button>
      </div>

      <p className="text-[11px] text-gs-muted tabular-nums">
        {summary.peopleWithTraitsCount} of {summary.totalVisiblePeople}{' '}
        {summary.totalVisiblePeople === 1 ? 'person' : 'people'} in your visible tree have shared accepted traits.
      </p>
    </section>
  );
};

const formatSharedBySummary = (people: CommonTreeTraitGroup['people']) => {
  const nonSelfNames = people
    .filter((p) => !p.node.isSelf)
    .map((p) => p.node.firstName || p.node.lastName || 'Relative')
    .filter(Boolean);
  const includesSelf = people.some((p) => p.node.isSelf);

  if (nonSelfNames.length === 0 && includesSelf) {
    return 'Shared by you';
  }
  if (nonSelfNames.length === 1 && includesSelf) {
    return `Shared by ${nonSelfNames[0]} and you`;
  }
  if (nonSelfNames.length === 1) {
    return `Shared by ${nonSelfNames[0]}`;
  }
  if (nonSelfNames.length === 2 && !includesSelf) {
    return `Shared by ${nonSelfNames[0]} and ${nonSelfNames[1]}`;
  }
  const restCount = nonSelfNames.length - 2 + (includesSelf ? 1 : 0);
  if (restCount <= 0) {
    return `Shared by ${nonSelfNames.slice(0, 2).join(', ')}`;
  }
  return `Shared by ${nonSelfNames[0]}, ${nonSelfNames[1]} and ${restCount} ${
    restCount === 1 ? 'other' : 'others'
  }`;
};

interface CommonTraitsViewProps {
  tree: FamilyTreeGraph;
  onSelectNode: (node: FamilyTreeNode) => void;
  onHighlightTraitOnTree?: (group: CommonTreeTraitGroup) => void;
  onReturnToTree?: () => void;
  onAddMyTraits?: () => void;
}

export const CommonTraitsView: React.FC<CommonTraitsViewProps> = ({
  tree,
  onSelectNode,
  onAddMyTraits,
}) => {
  const [expandedGroupKey, setExpandedGroupKey] = useState<string | null>(null);
  const groups = useMemo(() => computeCommonTreeTraits(tree, 2), [tree]);
  const singleTraits = useMemo(() => computeCommonTreeTraits(tree, 1), [tree]);

  // Prefer shared traits across 2+ relatives; if none match across 2+ yet, still show
  // traits that relatives chose to share individually so the screen shows real chosen traits.
  const displayedGroups = groups.length > 0 ? groups : singleTraits;

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-gs-muted">
        What your family has in common, from traits relatives chose to share.
      </p>

      {displayedGroups.length === 0 ? (
        <div className="bg-gs-surface border border-gs-border rounded-2xl p-6 text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Users className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-[15px] font-bold text-gs-text">
            No shared traits yet
          </p>
          <p className="text-[13px] text-gs-muted max-w-md mx-auto leading-relaxed">
            Traits chosen by you and your connected family members will appear here so you can see what you have in common.
          </p>
        </div>
      ) : (
        <div className="bg-gs-surface border border-gs-border rounded-2xl px-3.5 divide-y divide-gs-border">
          {displayedGroups.map((group) => {
            const youShareThis = group.people.some(({ node }) => Boolean(node.isSelf));
            const isExpanded = expandedGroupKey === group.key;
            const visibleAvatars = group.people.slice(0, 3);
            return (
              <div key={group.key} className="py-2.5">
                <div className="flex items-center gap-3 min-h-[60px]">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedGroupKey((prev) => (prev === group.key ? null : group.key))
                    }
                    aria-expanded={isExpanded}
                    className="flex-1 min-w-0 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green rounded-lg py-0.5"
                  >
                    <div className="text-[15px] font-bold text-gs-text truncate">
                      {group.trait.name}
                    </div>
                    <div className="text-[13px] text-gs-muted leading-snug">
                      {formatSharedBySummary(group.people)}
                    </div>
                    {youShareThis && (
                      <span className="inline-block rounded-xl bg-gs-green-tint text-gs-green text-[11px] font-bold px-2 py-0.5 mt-1">
                        You share this
                      </span>
                    )}
                  </button>

                  <div className="shrink-0 flex items-center -space-x-2 pl-2">
                    {visibleAvatars.map(({ node }) => {
                      const fullName = `${node.firstName} ${node.lastName}`.trim();
                      return (
                        <button
                          key={node.personId}
                          type="button"
                          onClick={() => onSelectNode(node)}
                          aria-label={`Open profile for ${fullName}`}
                          title={fullName}
                          className="relative rounded-full border-2 border-gs-surface bg-gs-surface focus-visible:outline-2 focus-visible:outline-gs-green transition hover:z-10"
                        >
                          <UserAvatar
                            firstName={node.firstName}
                            lastName={node.lastName}
                            avatarUrl={node.avatarUrl}
                            avatarStyle={node.avatarStyle}
                            size="xs"
                            fallbackClassName={
                              node.isSelf
                                ? 'bg-gs-green text-white font-bold'
                                : 'bg-gs-green-tint text-gs-green font-bold'
                            }
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-2 pt-2 border-t border-gs-border grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.people.map(({ node }) => {
                      const fullName = `${node.firstName} ${node.lastName}`.trim();
                      const roleLabel = node.isSelf ? 'You' : getDisplayRelationshipLabel(node);
                      return (
                        <button
                          key={node.personId}
                          type="button"
                          onClick={() => onSelectNode(node)}
                          className="flex min-h-11 items-center gap-2.5 rounded-xl border border-gs-border bg-gs-bg px-2.5 py-2 text-left hover:bg-gs-field transition"
                        >
                          <UserAvatar
                            firstName={node.firstName}
                            lastName={node.lastName}
                            avatarUrl={node.avatarUrl}
                            avatarStyle={node.avatarStyle}
                            size="sm"
                            fallbackClassName={
                              node.isSelf
                                ? 'bg-gs-green text-white font-bold'
                                : 'bg-gs-green-tint text-gs-green font-bold'
                            }
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-gs-text">
                              {fullName}
                            </span>
                            <span className="block truncate text-[12px] text-gs-muted">
                              {roleLabel}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Privacy notice banner */}
      <div className="flex items-center gap-2.5 rounded-xl bg-gs-green-tint px-3.5 py-2.5 text-[13px] leading-snug text-gs-text">
        <Lock className="w-5 h-5 text-gs-green shrink-0" aria-hidden="true" />
        <span>Only traits that relatives chose to share with family appear here.</span>
      </div>

      {/* Add my traits action card */}
      <div className="bg-gs-surface border border-gs-border rounded-2xl px-3.5 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-bold text-gs-text">Your traits</div>
          <div className="text-[13px] text-gs-muted leading-snug">
            Add or change the traits you share.
          </div>
        </div>
        <button
          type="button"
          onClick={() => onAddMyTraits?.()}
          className="min-h-11 rounded-[22px] bg-gs-green text-white px-4.5 text-[15px] font-bold whitespace-nowrap shrink-0 hover:opacity-95 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          Add my traits
        </button>
      </div>
    </div>
  );
};
