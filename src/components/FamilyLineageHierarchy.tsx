import React, { useState } from 'react';
import {
  GitBranch,
  ChevronDown,
  ChevronRight,
  Search,
} from 'lucide-react';
import { FamilyTreeNodeCard } from './FamilyTreeNodeCard.tsx';
import { getDisplayRelationshipLabel, getGenerationTitle } from '../lib/family-relationships.ts';
import { getNodeTraitHighlightState } from '../lib/family-tree-traits.ts';
import type { FamilyTreeGraph, FamilyTreeNode, TraitCategory } from '../types.ts';

interface FamilyLineageHierarchyProps {
  tree: FamilyTreeGraph;
  onSelectNode: (node: FamilyTreeNode) => void;
  colorByTrait?: boolean;
  activeTraitCategory?: TraitCategory | 'none' | null;
  spotlightPersonIds?: Set<number> | null;
}

export const FamilyLineageHierarchy: React.FC<FamilyLineageHierarchyProps> = ({
  tree,
  onSelectNode,
  colorByTrait = false,
  activeTraitCategory = null,
  spotlightPersonIds = null,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedTiers, setExpandedTiers] = useState<Record<string, boolean>>({});
  const getHighlight = (node: FamilyTreeNode) =>
    colorByTrait
      ? getNodeTraitHighlightState(node, {
          activeCategory: activeTraitCategory,
          spotlightPersonIds,
        })
      : { highlighted: false, dimmed: false };

  const isExpanded = (key: string) => expandedTiers[key] !== false;
  const toggleTier = (key: string) => {
    setExpandedTiers((prev) => ({ ...prev, [key]: prev[key] === false }));
  };

  // Group nodes dynamically into generational tiers
  const selfNode = tree.self;
  const extended = tree.nodes.filter((n) => Boolean(n.isExtended));
  const spouses = tree.nodes.filter(
    (n) =>
      !n.isSelf &&
      !n.isExtended &&
      n.generation === 0 &&
      (n.anchorRelationshipType || n.relationshipType) === 'spouse' &&
      (!n.anchorPersonNumericId || n.anchorPersonNumericId === 0),
  );
  const spouseIds = new Set(spouses.map((n) => n.personId));
  const siblings = tree.nodes.filter(
    (n) => !n.isSelf && !n.isExtended && n.generation === 0 && !spouseIds.has(n.personId),
  );
  const ancestorGenerations = Array.from(
    new Set<number>(tree.nodes.filter((n) => !n.isExtended && n.generation > 0).map((n) => n.generation)),
  ).sort((a, b) => b - a);
  const descendantGenerations = Array.from(
    new Set<number>(tree.nodes.filter((n) => !n.isExtended && n.generation < 0).map((n) => n.generation)),
  ).sort((a, b) => b - a);

  const matchesSearch = (node: FamilyTreeNode) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    const name = `${node.firstName} ${node.lastName} ${node.otherNames || ''} ${node.anchorName || ''} ${node.coAnchorName || ''}`.toLowerCase();
    const rel = getDisplayRelationshipLabel(node).toLowerCase();
    const origin = (node.placeOfOrigin || '').toLowerCase();
    return name.includes(q) || rel.includes(q) || origin.includes(q);
  };

  return (
    <div className="space-y-5">
      {/* Compact filter bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1 border-b border-slate-100">
        <div className="hidden sm:flex items-center space-x-2 text-xs text-slate-600">
          <GitBranch className="w-4 h-4 text-[#05224C] shrink-0" />
          <span className="font-semibold text-slate-800">Generational Lineage</span>
          <span className="text-slate-400">·</span>
          <span>{tree.summary.totalMembers} members across {tree.summary.generationsCount} generations</span>
        </div>

        <div className="relative sm:w-60">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter lineage by name or origin..."
            aria-label="Filter lineage"
            className="w-full pl-8 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-[#05224C] min-h-10"
          />
        </div>
      </div>

      {/* Vertical Generational Hierarchy Timeline */}
      <div className="relative pl-4 sm:pl-6 border-l-2 border-slate-200 space-y-6 sm:space-y-8 ml-2 sm:ml-4">
        {/* DYNAMIC ANCESTOR TIERS (+N ... +2, +1) */}
        {ancestorGenerations.map((gen) => {
          const tierNodes = tree.nodes
            .filter((n) => !n.isExtended && n.generation === gen)
            .filter(matchesSearch);
          if (tierNodes.length === 0 && searchQuery.trim()) return null;
          const tierKey = `gen_${gen}`;
          const expanded = isExpanded(tierKey);
          const isImmediateParent = gen === 1;

          return (
            <div key={tierKey} className="relative space-y-3">
              <div
                className={`absolute -left-[23px] sm:-left-[31px] top-1 w-4 h-4 rounded-full border-2 border-white flex items-center justify-center ${
                  isImmediateParent ? 'bg-sky-300' : 'bg-slate-300'
                }`}
              >
                <div className={`w-1.5 h-1.5 rounded-full ${isImmediateParent ? 'bg-sky-700' : 'bg-slate-600'}`} />
              </div>

              <button
                type="button"
                onClick={() => toggleTier(tierKey)}
                className="flex min-h-9 items-center space-x-2 text-left group"
              >
                {expanded ? (
                  <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
                )}
                <span
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isImmediateParent ? 'text-sky-900' : 'text-slate-700'
                  }`}
                >
                  Generation +{gen} ·{' '}
                  {gen === 1 && tierNodes.some((n) => n.relationshipType !== 'parent')
                    ? 'Parents, Aunts & Uncles'
                    : getGenerationTitle(gen)}{' '}
                  · {tierNodes.length}
                </span>
              </button>

              {expanded && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                  {tierNodes.map((node) => {
                    const hl = getHighlight(node);
                    return (
                      <FamilyTreeNodeCard
                        key={node.personId}
                        node={node}
                        onClick={onSelectNode}
                        colorByTrait={colorByTrait}
                        highlighted={hl.highlighted}
                        dimmed={hl.dimmed}
                        className="w-full"
                      />
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* TIER 0: YOU & SPOUSE / PARTNER (THE ROOT ANCHOR) */}
        <div className="relative space-y-3">
          <div className="absolute -left-[23px] sm:-left-[31px] top-1 w-4 h-4 rounded-full bg-[#05224C] border-2 border-white flex items-center justify-center ring-2 ring-sky-200">
            <div className="w-1.5 h-1.5 rounded-full bg-white"></div>
          </div>

          <div className="flex items-center space-x-2 min-h-7">
            <span className="text-xs font-extrabold text-[#05224C] uppercase tracking-wider">
              Generation 0 · You & Immediate Household
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
            {matchesSearch(selfNode) && (() => {
              const hl = getHighlight(selfNode);
              return (
                <FamilyTreeNodeCard
                  node={selfNode}
                  onClick={onSelectNode}
                  isFocused
                  colorByTrait={colorByTrait}
                  highlighted={hl.highlighted}
                  dimmed={hl.dimmed}
                  className="w-full"
                />
              );
            })()}

            {spouses.filter(matchesSearch).map((node) => {
              const hl = getHighlight(node);
              return (
                <FamilyTreeNodeCard
                  key={node.personId}
                  node={node}
                  onClick={onSelectNode}
                  colorByTrait={colorByTrait}
                  highlighted={hl.highlighted}
                  dimmed={hl.dimmed}
                  className="w-full"
                />
              );
            })}
          </div>
        </div>

        {/* TIER 0 (B): SIBLINGS & SAME-GENERATION PEERS */}
        {siblings.length > 0 && (
          <div className="relative space-y-3">
            <div className="absolute -left-[23px] sm:-left-[31px] top-1 w-4 h-4 rounded-full bg-indigo-300 border-2 border-white flex items-center justify-center">
              <div className="w-1.5 h-1.5 rounded-full bg-indigo-700"></div>
            </div>

            <button
              type="button"
              onClick={() => toggleTier('siblings')}
              className="flex min-h-9 items-center space-x-2 text-left group"
            >
              {isExpanded('siblings') ? (
                <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
              )}
              <span className="text-xs font-bold text-indigo-900 uppercase tracking-wider">
                Generation 0 · {siblings.every((s) => s.relationshipType === 'sibling') ? 'Siblings' : 'Siblings & Peers'} · {siblings.length}
              </span>
            </button>

            {isExpanded('siblings') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                {siblings.filter(matchesSearch).map((node) => {
                  const hl = getHighlight(node);
                  return (
                    <FamilyTreeNodeCard
                      key={node.personId}
                      node={node}
                      onClick={onSelectNode}
                      colorByTrait={colorByTrait}
                      highlighted={hl.highlighted}
                      dimmed={hl.dimmed}
                      className="w-full"
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* DYNAMIC DESCENDANT TIERS (-1, -2, -3 ... -N) */}
        {descendantGenerations.map((gen) => {
          const tierNodes = tree.nodes
            .filter((n) => !n.isExtended && n.generation === gen)
            .filter(matchesSearch);
          if (tierNodes.length === 0 && searchQuery.trim()) return null;
          const tierKey = `gen_${gen}`;
          const expanded = isExpanded(tierKey);
          const isChildTier = gen === -1;

          return (
            <div key={tierKey} className="relative space-y-3">
              <div
                className={`absolute -left-[23px] sm:-left-[31px] top-1 w-4 h-4 rounded-full border-2 border-white flex items-center justify-center ${
                  isChildTier ? 'bg-emerald-400' : 'bg-teal-400'
                }`}
              >
                <div className={`w-1.5 h-1.5 rounded-full ${isChildTier ? 'bg-emerald-800' : 'bg-teal-800'}`} />
              </div>

              <button
                type="button"
                onClick={() => toggleTier(tierKey)}
                className="flex min-h-9 items-center space-x-2 text-left group"
              >
                {expanded ? (
                  <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
                )}
                <span
                  className={`text-xs font-bold uppercase tracking-wider ${
                    isChildTier ? 'text-emerald-900' : 'text-teal-900'
                  }`}
                >
                  Generation {gen} ·{' '}
                  {gen === -1 && tierNodes.some((n) => n.relationshipType !== 'child')
                    ? 'Children, Nieces & Nephews'
                    : getGenerationTitle(gen)}{' '}
                  · {tierNodes.length}
                </span>
              </button>

              {expanded && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                  {tierNodes.map((node) => {
                    const hl = getHighlight(node);
                    return (
                      <FamilyTreeNodeCard
                        key={node.personId}
                        node={node}
                        onClick={onSelectNode}
                        colorByTrait={colorByTrait}
                        highlighted={hl.highlighted}
                        dimmed={hl.dimmed}
                        className="w-full"
                      />
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {/* EXTENDED FAMILY */}
        {extended.length > 0 && (
          <div className="relative space-y-3">
            <div className="absolute -left-[23px] sm:-left-[31px] top-1 w-4 h-4 rounded-full bg-purple-300 border-2 border-white flex items-center justify-center">
              <div className="w-1.5 h-1.5 rounded-full bg-purple-700"></div>
            </div>

            <button
              type="button"
              onClick={() => toggleTier('extended')}
              className="flex min-h-9 items-center space-x-2 text-left group"
            >
              {isExpanded('extended') ? (
                <ChevronDown className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600" />
              )}
              <span className="text-xs font-bold text-purple-900 uppercase tracking-wider">
                Extended Family · {extended.length}
              </span>
            </button>

            {isExpanded('extended') && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                {extended.filter(matchesSearch).map((node) => {
                  const hl = getHighlight(node);
                  return (
                    <FamilyTreeNodeCard
                      key={node.personId}
                      node={node}
                      onClick={onSelectNode}
                      colorByTrait={colorByTrait}
                      highlighted={hl.highlighted}
                      dimmed={hl.dimmed}
                      className="w-full"
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
