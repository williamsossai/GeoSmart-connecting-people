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
  Eye,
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
import { TRAIT_CATEGORIES, TRAIT_CATEGORY_LABELS } from '../lib/trait-catalog.ts';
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
      className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4 shadow-2xs space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 text-xs font-bold text-[#05224C]">
            <Palette className="w-4 h-4 text-sky-700 shrink-0" aria-hidden="true" />
            <span>Colour by dominant accepted trait</span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Shades each person by their top accepted trait category in your visible tree. Counts include only visible people who chose to share traits.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {spotlightLabel && onClearSpotlight && (
            <button
              type="button"
              onClick={onClearSpotlight}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-[#05224C] hover:bg-sky-100 transition"
            >
              <span>Showing: {spotlightLabel}</span>
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {activeCategory !== null && (
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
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
              className={`inline-flex min-h-11 sm:min-h-9 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C] ${
                isSelected
                  ? `${palette.activeButtonClass} font-semibold shadow-2xs`
                  : hasPeople
                  ? `${palette.cardBgClass} ${palette.cardBorderClass} ${palette.cardHoverBorderClass} ${palette.textClass}`
                  : 'border-slate-200 bg-slate-50/70 text-slate-400 cursor-not-allowed'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 rounded-sm border shrink-0 ${
                  hasPeople
                    ? `${palette.swatchBgClass} ${palette.swatchBorderClass}`
                    : 'bg-slate-200 border-slate-300'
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
          className={`inline-flex min-h-11 sm:min-h-9 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C] ${
            activeCategory === 'none'
              ? 'border-slate-500 bg-slate-200 text-slate-900 font-semibold'
              : summary.noTraitsCount > 0
              ? 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
              : 'border-slate-200 bg-slate-50/70 text-slate-400 cursor-not-allowed'
          }`}
        >
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm border border-slate-300 bg-white shrink-0" />
          <span>No shared traits</span>
          <span className="tabular-nums font-bold">{summary.noTraitsCount}</span>
        </button>
      </div>

      <p className="text-[11px] text-slate-500 tabular-nums">
        {summary.peopleWithTraitsCount} of {summary.totalVisiblePeople}{' '}
        {summary.totalVisiblePeople === 1 ? 'person' : 'people'} in your visible tree have shared accepted traits.
      </p>
    </section>
  );
};

interface CommonTraitsViewProps {
  tree: FamilyTreeGraph;
  onSelectNode: (node: FamilyTreeNode) => void;
  onHighlightTraitOnTree: (group: CommonTreeTraitGroup) => void;
  onReturnToTree: () => void;
}

export const CommonTraitsView: React.FC<CommonTraitsViewProps> = ({
  tree,
  onSelectNode,
  onHighlightTraitOnTree,
  onReturnToTree,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<TraitCategory | 'all'>('all');
  const groups = useMemo(() => computeCommonTreeTraits(tree, 2), [tree]);
  const legendSummary = useMemo(() => summarizeTreeTraitLegend(tree), [tree]);

  const countsByCategory = useMemo(() => {
    const map: Record<TraitCategory, number> = {
      talent: 0,
      hobby: 0,
      skill: 0,
      passion: 0,
      language: 0,
      sport: 0,
      craft: 0,
    };
    for (const g of groups) {
      map[g.category] += 1;
    }
    return map;
  }, [groups]);

  const filteredGroups = useMemo(
    () =>
      selectedCategory === 'all'
        ? groups
        : groups.filter((g) => g.category === selectedCategory),
    [groups, selectedCategory],
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-6 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <h2 className="text-base sm:text-lg font-bold text-[#05224C]">
            Common traits in your visible tree
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
            Shows accepted traits shared by two or more relatives you are allowed to see in your own family tree. Private traits, unjoined placeholders, minor profiles, and hidden or blocked relatives are never included.
          </p>
        </div>

        <button
          type="button"
          onClick={onReturnToTree}
          className="inline-flex min-h-11 sm:min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#05224C] hover:bg-slate-50 transition"
        >
          <Palette className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
          <span>View shaded tree</span>
        </button>
      </div>

      {/* Category Filter */}
      {groups.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter common traits by category">
          <button
            type="button"
            aria-pressed={selectedCategory === 'all'}
            onClick={() => setSelectedCategory('all')}
            className={`inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              selectedCategory === 'all'
                ? 'border-[#05224C] bg-[#05224C] text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span>All categories</span>
            <span className="tabular-nums">{groups.length}</span>
          </button>
          {TRAIT_CATEGORIES.map((category) => {
            const count = countsByCategory[category];
            if (count === 0) return null;
            const palette = TRAIT_CATEGORY_PALETTE[category];
            const isActive = selectedCategory === category;
            return (
              <button
                key={category}
                type="button"
                aria-pressed={isActive}
                onClick={() => setSelectedCategory(isActive ? 'all' : category)}
                className={`inline-flex min-h-11 sm:min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  isActive
                    ? palette.activeButtonClass
                    : `${palette.cardBgClass} ${palette.cardBorderClass} ${palette.textClass} ${palette.cardHoverBorderClass}`
                }`}
              >
                <TraitCategoryIcon category={category} className="w-3.5 h-3.5 shrink-0" />
                <span>{TRAIT_CATEGORY_LABELS[category]}</span>
                <span className="tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Content */}
      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-6 sm:p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
            <Users className="w-6 h-6" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-bold text-slate-900">
              No shared traits found across two or more relatives yet
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {legendSummary.peopleWithTraitsCount === 0
                ? 'No one in your visible tree has shared accepted traits yet. Add accepted traits to your profile or wait until connected relatives choose to share theirs.'
                : `Right now ${legendSummary.peopleWithTraitsCount} ${
                    legendSummary.peopleWithTraitsCount === 1 ? 'person has' : 'people have'
                  } shared accepted traits, and none match across two or more visible relatives yet.`}
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 pt-1">
            <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Only traits marked visible to family in your own tree appear here.</span>
          </div>
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center space-y-2">
          <p className="text-xs font-semibold text-slate-700">
            No common traits in the {TRAIT_CATEGORY_LABELS[selectedCategory as TraitCategory]} category yet.
          </p>
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#05224C] hover:bg-slate-50"
          >
            Show all common traits
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredGroups.map((group) => {
            const palette = TRAIT_CATEGORY_PALETTE[group.category];
            return (
              <article
                key={group.key}
                className={`rounded-xl border p-4 space-y-3 ${palette.cardBgClass} ${palette.cardBorderClass}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className={`flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${palette.mutedTextClass}`}>
                      <TraitCategoryIcon category={group.category} className="w-3.5 h-3.5 shrink-0" />
                      <span>{group.categoryLabel}</span>
                    </div>
                    <h3 className={`text-base font-bold ${palette.textClass}`}>
                      {group.trait.name}
                    </h3>
                    <p className="text-xs text-slate-700 tabular-nums">
                      Shared by <span className="font-semibold">{group.peopleCount}</span> people in your visible tree
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onHighlightTraitOnTree(group)}
                    className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#05224C] hover:bg-slate-50 transition shadow-2xs"
                  >
                    <Eye className="w-3.5 h-3.5 text-sky-700" aria-hidden="true" />
                    <span>See on tree</span>
                  </button>
                </div>

                <div className="pt-1 border-t border-slate-200/80 space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    Relatives in your tree
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.people.map(({ node }) => {
                      const fullName = `${node.firstName} ${node.lastName}`.trim();
                      const roleLabel = node.isSelf ? 'You' : getDisplayRelationshipLabel(node);
                      return (
                        <button
                          key={node.personId}
                          type="button"
                          onClick={() => onSelectNode(node)}
                          className="flex min-h-11 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-left hover:border-slate-400 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#05224C]"
                        >
                          <UserAvatar
                            firstName={node.firstName}
                            lastName={node.lastName}
                            avatarUrl={node.avatarUrl}
                            avatarStyle={node.avatarStyle}
                            size="sm"
                            fallbackClassName={
                              node.isSelf
                                ? 'bg-[#05224C] text-white'
                                : 'bg-slate-100 text-[#05224C]'
                            }
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-bold text-slate-900">
                              {fullName}
                            </span>
                            <span className="block truncate text-[11px] text-slate-600">
                              {roleLabel}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
