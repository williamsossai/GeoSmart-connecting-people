import { isUnder18Ymd } from './age-utils.ts';
import {
  TRAIT_CATEGORIES,
  TRAIT_CATEGORY_LABELS,
  normalizeTraitTerm,
  normalizeUserTraitsList,
} from './trait-catalog.ts';
import type {
  FamilyTreeGraph,
  FamilyTreeNode,
  TraitCategory,
  UserTraitSelection,
} from '../types.ts';

export interface TraitCategoryStyle {
  category: TraitCategory;
  label: string;
  cardBgClass: string;
  cardBorderClass: string;
  cardHoverBorderClass: string;
  textClass: string;
  mutedTextClass: string;
  swatchBgClass: string;
  swatchBorderClass: string;
  ringClass: string;
  activeButtonClass: string;
}

/**
 * Distinct, accessible category palette used by Colour-by-Trait mode,
 * the legend, and the Common Traits view. Every category is paired with
 * its explicit label and an icon in UI components so color is never the sole cue.
 */
export const TRAIT_CATEGORY_PALETTE: Record<TraitCategory, TraitCategoryStyle> = {
  talent: {
    category: 'talent',
    label: TRAIT_CATEGORY_LABELS.talent,
    cardBgClass: 'bg-amber-50/95',
    cardBorderClass: 'border-amber-300',
    cardHoverBorderClass: 'hover:border-amber-400',
    textClass: 'text-amber-950',
    mutedTextClass: 'text-amber-800',
    swatchBgClass: 'bg-amber-500',
    swatchBorderClass: 'border-amber-600',
    ringClass: 'ring-amber-400',
    activeButtonClass: 'bg-amber-100 border-amber-400 text-amber-950',
  },
  hobby: {
    category: 'hobby',
    label: TRAIT_CATEGORY_LABELS.hobby,
    cardBgClass: 'bg-sky-50/95',
    cardBorderClass: 'border-sky-300',
    cardHoverBorderClass: 'hover:border-sky-400',
    textClass: 'text-sky-950',
    mutedTextClass: 'text-sky-800',
    swatchBgClass: 'bg-sky-500',
    swatchBorderClass: 'border-sky-600',
    ringClass: 'ring-sky-400',
    activeButtonClass: 'bg-sky-100 border-sky-400 text-sky-950',
  },
  skill: {
    category: 'skill',
    label: TRAIT_CATEGORY_LABELS.skill,
    cardBgClass: 'bg-emerald-50/95',
    cardBorderClass: 'border-emerald-300',
    cardHoverBorderClass: 'hover:border-emerald-400',
    textClass: 'text-emerald-950',
    mutedTextClass: 'text-emerald-800',
    swatchBgClass: 'bg-emerald-600',
    swatchBorderClass: 'border-emerald-700',
    ringClass: 'ring-emerald-400',
    activeButtonClass: 'bg-emerald-100 border-emerald-400 text-emerald-950',
  },
  passion: {
    category: 'passion',
    label: TRAIT_CATEGORY_LABELS.passion,
    cardBgClass: 'bg-rose-50/95',
    cardBorderClass: 'border-rose-300',
    cardHoverBorderClass: 'hover:border-rose-400',
    textClass: 'text-rose-950',
    mutedTextClass: 'text-rose-800',
    swatchBgClass: 'bg-rose-500',
    swatchBorderClass: 'border-rose-600',
    ringClass: 'ring-rose-400',
    activeButtonClass: 'bg-rose-100 border-rose-400 text-rose-950',
  },
  language: {
    category: 'language',
    label: TRAIT_CATEGORY_LABELS.language,
    cardBgClass: 'bg-indigo-50/95',
    cardBorderClass: 'border-indigo-300',
    cardHoverBorderClass: 'hover:border-indigo-400',
    textClass: 'text-indigo-950',
    mutedTextClass: 'text-indigo-800',
    swatchBgClass: 'bg-indigo-500',
    swatchBorderClass: 'border-indigo-600',
    ringClass: 'ring-indigo-400',
    activeButtonClass: 'bg-indigo-100 border-indigo-400 text-indigo-950',
  },
  sport: {
    category: 'sport',
    label: TRAIT_CATEGORY_LABELS.sport,
    cardBgClass: 'bg-orange-50/95',
    cardBorderClass: 'border-orange-300',
    cardHoverBorderClass: 'hover:border-orange-400',
    textClass: 'text-orange-950',
    mutedTextClass: 'text-orange-800',
    swatchBgClass: 'bg-orange-500',
    swatchBorderClass: 'border-orange-600',
    ringClass: 'ring-orange-400',
    activeButtonClass: 'bg-orange-100 border-orange-400 text-orange-950',
  },
  craft: {
    category: 'craft',
    label: TRAIT_CATEGORY_LABELS.craft,
    cardBgClass: 'bg-purple-50/95',
    cardBorderClass: 'border-purple-300',
    cardHoverBorderClass: 'hover:border-purple-400',
    textClass: 'text-purple-950',
    mutedTextClass: 'text-purple-800',
    swatchBgClass: 'bg-purple-600',
    swatchBorderClass: 'border-purple-700',
    ringClass: 'ring-purple-400',
    activeButtonClass: 'bg-purple-100 border-purple-400 text-purple-950',
  },
};

export interface DominantTraitCategoryResult {
  category: TraitCategory | null;
  dominantCount: number;
  totalTraits: number;
  counts: Record<TraitCategory, number>;
  isTie: boolean;
  tiedCategories: TraitCategory[];
}

export interface TreeTraitLegendEntry {
  category: TraitCategory;
  label: string;
  personCount: number;
}

export interface TreeTraitLegendSummary {
  totalVisiblePeople: number;
  peopleWithTraitsCount: number;
  noTraitsCount: number;
  categories: TreeTraitLegendEntry[];
}

export interface CommonTreeTraitPerson {
  personId: number;
  node: FamilyTreeNode;
}

export interface CommonTreeTraitGroup {
  key: string;
  trait: UserTraitSelection;
  category: TraitCategory;
  categoryLabel: string;
  peopleCount: number;
  people: CommonTreeTraitPerson[];
}

function emptyCategoryCounts(): Record<TraitCategory, number> {
  return {
    talent: 0,
    hobby: 0,
    skill: 0,
    passion: 0,
    language: 0,
    sport: 0,
    craft: 0,
  };
}

/**
 * Returns accepted traits that the viewer is allowed to see for a tree person.
 * Strictly excludes:
 * - Relatives hidden/blocked by the viewer
 * - Minor children (under 18)
 * - Unjoined living placeholders (minimal placeholder rule)
 * - Relatives whose profile or traits visibility is private
 * - Non-accepted or disallowed-category items (via normalizeUserTraitsList)
 */
export function getVisibleAcceptedTraitsForNode(node: FamilyTreeNode): UserTraitSelection[] {
  if (!node) return [];
  if (node.isBlockedByViewer) return [];

  if (!node.isSelf) {
    if (node.isMinorChild || isUnder18Ymd(node.birthDate)) return [];
    if (node.isLiving && !node.hasAccount) return [];
    if (node.visibility === 'private') return [];
    if (node.fieldVisibility && node.fieldVisibility.traits === 'private') return [];
  }

  return normalizeUserTraitsList(node.traits);
}

/**
 * Returns deduplicated people strictly inside the viewer's own visible family tree.
 * Relatives blocked by the viewer are excluded from trait summaries and counts.
 */
export function getVisibleTreePeople(tree: FamilyTreeGraph): FamilyTreeNode[] {
  const seenPersonIds = new Set<number>();
  const seenLinkedUids = new Set<string>();
  const visible: FamilyTreeNode[] = [];

  const candidates = [tree.self, ...tree.nodes];
  for (const node of candidates) {
    if (!node || typeof node.personId !== 'number') continue;
    if (node.isBlockedByViewer) continue;
    if (seenPersonIds.has(node.personId)) continue;
    if (!node.isSelf && node.linkedUid) {
      if (seenLinkedUids.has(node.linkedUid)) continue;
      seenLinkedUids.add(node.linkedUid);
    }
    seenPersonIds.add(node.personId);
    visible.push(node);
  }

  return visible;
}

/**
 * Computes a person's dominant accepted trait category from their visible accepted traits.
 * Ties are broken deterministically in TRAIT_CATEGORIES order and flagged in `isTie`.
 */
export function getDominantTraitCategory(node: FamilyTreeNode): DominantTraitCategoryResult {
  const accepted = getVisibleAcceptedTraitsForNode(node);
  const counts = emptyCategoryCounts();

  for (const trait of accepted) {
    counts[trait.category] += 1;
  }

  let bestCategory: TraitCategory | null = null;
  let bestCount = 0;

  for (const cat of TRAIT_CATEGORIES) {
    if (counts[cat] > bestCount) {
      bestCount = counts[cat];
      bestCategory = cat;
    }
  }

  const tiedCategories =
    bestCount > 0 ? TRAIT_CATEGORIES.filter((cat) => counts[cat] === bestCount) : [];

  return {
    category: bestCategory,
    dominantCount: bestCount,
    totalTraits: accepted.length,
    counts,
    isTie: tiedCategories.length > 1,
    tiedCategories,
  };
}

/**
 * Summarizes dominant-category shading counts strictly across the viewer's visible tree.
 */
export function summarizeTreeTraitLegend(tree: FamilyTreeGraph): TreeTraitLegendSummary {
  const people = getVisibleTreePeople(tree);
  const counts = emptyCategoryCounts();
  let peopleWithTraitsCount = 0;
  let noTraitsCount = 0;

  for (const person of people) {
    const dominant = getDominantTraitCategory(person);
    if (dominant.category) {
      counts[dominant.category] += 1;
      peopleWithTraitsCount += 1;
    } else {
      noTraitsCount += 1;
    }
  }

  const categories: TreeTraitLegendEntry[] = TRAIT_CATEGORIES.map((category) => ({
    category,
    label: TRAIT_CATEGORY_LABELS[category],
    personCount: counts[category],
  }));

  return {
    totalVisiblePeople: people.length,
    peopleWithTraitsCount,
    noTraitsCount,
    categories,
  };
}

/**
 * Finds accepted traits shared by two or more visible people in the viewer's own family tree.
 * Never returns ranks, scores, or counts outside the viewer's visible tree.
 */
export function computeCommonTreeTraits(
  tree: FamilyTreeGraph,
  minSharedPeople = 2,
): CommonTreeTraitGroup[] {
  const people = getVisibleTreePeople(tree);
  const groups = new Map<
    string,
    {
      trait: UserTraitSelection;
      peopleById: Map<number, FamilyTreeNode>;
    }
  >();

  for (const person of people) {
    const accepted = getVisibleAcceptedTraitsForNode(person);
    for (const trait of accepted) {
      const normalizedName = normalizeTraitTerm(trait.name);
      if (!normalizedName) continue;
      const key = `${trait.category}::${normalizedName}`;
      const existing = groups.get(key);
      if (existing) {
        if (!existing.peopleById.has(person.personId)) {
          existing.peopleById.set(person.personId, person);
        }
      } else {
        const peopleById = new Map<number, FamilyTreeNode>();
        peopleById.set(person.personId, person);
        groups.set(key, { trait, peopleById });
      }
    }
  }

  const results: CommonTreeTraitGroup[] = [];
  for (const [key, entry] of groups.entries()) {
    if (entry.peopleById.size < minSharedPeople) continue;
    const holders = Array.from(entry.peopleById.values())
      .sort((a, b) => {
        if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
        return `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`);
      })
      .map((node) => ({
        personId: node.personId,
        node,
      }));

    results.push({
      key,
      trait: entry.trait,
      category: entry.trait.category,
      categoryLabel: TRAIT_CATEGORY_LABELS[entry.trait.category],
      peopleCount: holders.length,
      people: holders,
    });
  }

  return results.sort((a, b) => {
    if (b.peopleCount !== a.peopleCount) return b.peopleCount - a.peopleCount;
    return a.trait.name.localeCompare(b.trait.name);
  });
}

export function getNodeTraitHighlightState(
  node: FamilyTreeNode,
  options: {
    activeCategory?: TraitCategory | 'none' | null;
    spotlightPersonIds?: Set<number> | null;
  },
): { highlighted: boolean; dimmed: boolean } {
  const { activeCategory = null, spotlightPersonIds = null } = options;

  if (spotlightPersonIds && spotlightPersonIds.size > 0) {
    const matched = !node.isBlockedByViewer && spotlightPersonIds.has(node.personId);
    return { highlighted: matched, dimmed: !matched };
  }

  if (activeCategory !== null) {
    if (node.isBlockedByViewer) {
      return { highlighted: false, dimmed: true };
    }
    const dominant = getDominantTraitCategory(node);
    const matched =
      activeCategory === 'none'
        ? dominant.category === null
        : dominant.category === activeCategory;
    return { highlighted: matched, dimmed: !matched };
  }

  return { highlighted: false, dimmed: false };
}
