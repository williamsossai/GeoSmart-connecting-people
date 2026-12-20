import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { getDisplayRelationshipLabel, getGenerationTitle } from '../lib/family-relationships.ts';
import {
  buildFamilyTreeListSections,
  filterFamilyTreeListSections,
  type FamilyListOutlineEntry,
} from '../lib/family-tree-list.ts';
import { UserAvatar } from './UserAvatar.tsx';
import type { FamilyTreeGraph, FamilyTreeNode } from '../types.ts';

interface FamilyLineageHierarchyProps {
  tree: FamilyTreeGraph;
  activeFilterKey?: string;
  activeFilterLabel?: string | null;
  onSelectNode: (node: FamilyTreeNode) => void;
  searchQuery?: string;
}

const PersonLineageItem: React.FC<{
  node: FamilyTreeNode;
  onSelect: (node: FamilyTreeNode) => void;
}> = ({ node, onSelect }) => {
  const isSelf = Boolean(node.isSelf);
  const fullName = isSelf
    ? node.firstName || `${node.firstName} ${node.lastName}`.trim() || 'You'
    : `${node.firstName} ${node.lastName}`.trim();
  const roleLabel = isSelf ? 'You' : getDisplayRelationshipLabel(node);

  return (
    <button
      type="button"
      onClick={() => onSelect(node)}
      className="flex min-h-11 flex-1 min-w-0 items-center gap-2.5 rounded-xl p-1.5 text-left hover:bg-gs-field transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
    >
      <UserAvatar
        firstName={node.firstName}
        lastName={node.lastName}
        avatarUrl={node.avatarUrl}
        avatarStyle={node.avatarStyle}
        size="sm"
        fallbackClassName={
          isSelf
            ? 'bg-gs-green text-white font-bold'
            : 'bg-gs-green-tint text-gs-green font-bold'
        }
      />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-bold text-gs-text">{fullName}</div>
        <div className="truncate text-[12px] text-gs-muted">{roleLabel}</div>
      </div>
    </button>
  );
};

export const FamilyLineageHierarchy: React.FC<FamilyLineageHierarchyProps> = ({
  tree,
  activeFilterKey = 'own',
  activeFilterLabel = null,
  onSelectNode,
  searchQuery = '',
}) => {
  const selfNode = tree.self;
  const q = searchQuery.trim().toLowerCase();

  const matchesSearch = (node: FamilyTreeNode) => {
    if (!q) return true;
    const text = `${node.firstName} ${node.lastName} ${node.placeOfOrigin || ''} ${getDisplayRelationshipLabel(node)}`.toLowerCase();
    return text.includes(q);
  };

  const uniqueNodes = useMemo(() => {
    const seen = new Set<number>();
    const result: FamilyTreeNode[] = [];
    for (const node of tree.nodes) {
      if (!node || seen.has(node.personId)) continue;
      seen.add(node.personId);
      result.push(node);
    }
    return result;
  }, [tree.nodes]);

  const includeSelf = useMemo(
    () => uniqueNodes.some((n) => n.isSelf || n.personId === selfNode.personId),
    [uniqueNodes, selfNode.personId],
  );

  // Direct-line ancestors: generation >= 1 (parents, grandparents, great-grandparents, etc.)
  const ancestorGenerations = useMemo(() => {
    const gens = Array.from(
      new Set<number>(uniqueNodes.filter((n) => !n.isExtended && n.generation > 0).map((n) => n.generation)),
    ).sort((a, b) => b - a);
    return gens
      .map((gen) => {
        const directInTier = uniqueNodes.filter(
          (n) =>
            !n.isExtended &&
            n.generation === gen &&
            (n.relationshipType === 'parent' ||
              n.relationshipType === 'grandparent' ||
              n.anchorRelationshipType === 'parent' ||
              Boolean(n.sharedBranchMeta?.isOwnedContribution)),
        );
        const rawNodes = directInTier.length > 0
          ? directInTier
          : uniqueNodes.filter((n) => !n.isExtended && n.generation === gen);
        const filtered = rawNodes.filter(matchesSearch);
        const title =
          gen === 1
            ? 'PARENTS'
            : gen === 2
              ? 'GRANDPARENTS'
              : gen === 3
                ? 'GREAT-GRANDPARENTS'
                : getGenerationTitle(gen).toUpperCase();
        return { key: `anc-${gen}`, title, nodes: filtered };
      })
      .filter((tier) => tier.nodes.length > 0);
  }, [uniqueNodes, q]);

  const spousesAndSiblings = useMemo(() => {
    const rowNodes: FamilyTreeNode[] = includeSelf ? [selfNode] : [];
    const genZero = uniqueNodes.filter(
      (n) => !n.isSelf && n.personId !== selfNode.personId && !n.isExtended && n.generation === 0,
    );
    for (const n of genZero) {
      if (
        n.relationshipType === 'sibling' ||
        n.relationshipType === 'spouse' ||
        Boolean(n.sharedBranchMeta?.isOwnedContribution)
      ) {
        rowNodes.push(n);
      }
    }
    // When filtered to a grouping without You (e.g. Father's side or Spouse's side), include same-generation peers
    if (!includeSelf && rowNodes.length === 0 && genZero.length > 0) {
      rowNodes.push(...genZero);
    }
    return rowNodes.filter(matchesSearch);
  }, [selfNode, includeSelf, uniqueNodes, q]);

  const descendantGenerations = useMemo(() => {
    const gens = Array.from(
      new Set<number>(uniqueNodes.filter((n) => !n.isExtended && n.generation < 0).map((n) => n.generation)),
    ).sort((a, b) => b - a);
    return gens
      .map((gen) => {
        const directChildren = uniqueNodes.filter(
          (n) =>
            !n.isExtended &&
            n.generation === gen &&
            (n.relationshipType === 'child' ||
              n.relationshipType === 'grandchild' ||
              Boolean(n.sharedBranchMeta?.isOwnedContribution)),
        );
        const rawNodes =
          directChildren.length > 0
            ? directChildren
            : uniqueNodes.filter((n) => !n.isExtended && n.generation === gen);
        const filtered = rawNodes.filter(matchesSearch);
        const title =
          gen === -1
            ? includeSelf
              ? 'YOUR CHILDREN'
              : 'CHILDREN'
            : gen === -2
              ? 'GRANDCHILDREN'
              : getGenerationTitle(gen).toUpperCase();
        return { key: `desc-${gen}`, title, nodes: filtered };
      })
      .filter((tier) => tier.nodes.length > 0);
  }, [uniqueNodes, includeSelf, q]);

  const extendedFallback = useMemo(
    () => uniqueNodes.filter((n) => Boolean(n.isExtended)).filter(matchesSearch),
    [uniqueNodes, q],
  );

  const genZeroTitle = includeSelf
    ? spousesAndSiblings.length > 1
      ? 'YOU AND YOUR SIBLINGS'
      : 'YOU'
    : 'YOUR GENERATION';

  const baseTiers = [
    ...ancestorGenerations,
    ...(spousesAndSiblings.length > 0
      ? [{ key: 'gen-0', title: genZeroTitle, nodes: spousesAndSiblings }]
      : []),
    ...descendantGenerations,
  ];

  const allTiers =
    baseTiers.length > 0
      ? baseTiers
      : extendedFallback.length > 0
        ? [{ key: 'ext', title: 'EXTENDED FAMILY', nodes: extendedFallback }]
        : [];

  const emptyMessage = q
    ? 'No family members match your search.'
    : activeFilterKey === 'group:in_memory'
      ? 'No family members are recorded as In memory yet.'
      : 'No family members in this grouping yet.';

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-gs-muted">
        {activeFilterLabel
          ? `Lineage view for ${activeFilterLabel}.`
          : 'Your direct line, from your grandparents to you.'}
      </p>

      {allTiers.length === 0 ? (
        <div className="bg-gs-surface border border-gs-border rounded-2xl px-4 py-6 text-center text-[13px] text-gs-muted">
          {emptyMessage}
        </div>
      ) : (
        <div className="space-y-0">
          {allTiers.map((tier, index) => (
            <React.Fragment key={tier.key}>
              <div className="space-y-2">
                <div className="text-[12px] font-bold uppercase tracking-[0.06em] text-gs-muted">
                  {tier.title}
                </div>
                <div className="bg-gs-surface border border-gs-border rounded-2xl p-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {tier.nodes.map((node) => (
                      <PersonLineageItem
                        key={node.personId}
                        node={node}
                        onSelect={onSelectNode}
                      />
                    ))}
                  </div>
                </div>
              </div>
              {index < allTiers.length - 1 && (
                <div
                  aria-hidden="true"
                  className="w-0.5 h-3.5 bg-gs-green/35 mx-auto"
                />
              )}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};

interface FamilyTreeListViewProps {
  tree: FamilyTreeGraph;
  sourceTree?: FamilyTreeGraph;
  activeFilterKey?: string;
  onSelectNode: (node: FamilyTreeNode) => void;
  searchQuery?: string;
}

export const FamilyTreeListView: React.FC<FamilyTreeListViewProps> = ({
  tree,
  sourceTree,
  activeFilterKey = 'own',
  onSelectNode,
  searchQuery = '',
}) => {
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const hasSearch = searchQuery.trim().length > 0;

  const toggleBranch = (id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allSections = useMemo(
    () => buildFamilyTreeListSections(sourceTree || tree, activeFilterKey),
    [sourceTree, tree, activeFilterKey],
  );
  const visibleSections = useMemo(
    () => filterFamilyTreeListSections(allSections, searchQuery),
    [allSections, searchQuery],
  );

  const renderEntry = (entry: FamilyListOutlineEntry, depth: number) => {
    const hasChildren = entry.children.length > 0;
    const isOpen = hasSearch || !collapsedIds[entry.id];
    const isSelf = Boolean(entry.primaryNode.isSelf);

    const primaryLabel = entry.primaryNode.isSelf
      ? entry.primaryNode.firstName || 'You'
      : `${entry.primaryNode.firstName} ${entry.primaryNode.lastName}`.trim();

    const secondaryDisplayName = entry.secondaryNode
      ? (() => {
          const aLast = (entry.primaryNode.lastName || '').trim().toLowerCase();
          const bLast = (entry.secondaryNode.lastName || '').trim().toLowerCase();
          if (aLast && bLast && aLast === bLast && !entry.primaryNode.isSelf) {
            return `${entry.secondaryNode.firstName} ${entry.secondaryNode.lastName}`.trim();
          }
          return `${entry.secondaryNode.firstName} ${entry.secondaryNode.lastName}`.trim();
        })()
      : '';

    const primaryShortName =
      entry.secondaryNode &&
      !entry.primaryNode.isSelf &&
      entry.primaryNode.lastName &&
      entry.secondaryNode.lastName &&
      entry.primaryNode.lastName.trim().toLowerCase() ===
        entry.secondaryNode.lastName.trim().toLowerCase()
        ? entry.primaryNode.firstName
        : primaryLabel;

    return (
      <div key={entry.id}>
        <div className="flex items-center gap-2.5 min-h-[56px] py-1">
          <div className="shrink-0">
            <UserAvatar
              firstName={entry.primaryNode.firstName}
              lastName={entry.primaryNode.lastName}
              avatarUrl={entry.primaryNode.avatarUrl}
              avatarStyle={entry.primaryNode.avatarStyle}
              size="sm"
              fallbackClassName={
                isSelf
                  ? 'bg-gs-green text-white font-bold'
                  : 'bg-gs-green-tint text-gs-green font-bold'
              }
            />
          </div>

          <div className="flex-1 min-w-0">
            {entry.secondaryNode ? (
              <div className="text-[15px] font-bold text-gs-text truncate">
                <button
                  type="button"
                  onClick={() => onSelectNode(entry.primaryNode)}
                  className="hover:text-gs-green hover:underline focus-visible:outline-2 focus-visible:outline-gs-green rounded"
                >
                  {primaryShortName}
                </button>
                <span className="font-semibold text-gs-muted"> and </span>
                <button
                  type="button"
                  onClick={() => onSelectNode(entry.secondaryNode!)}
                  className="hover:text-gs-green hover:underline focus-visible:outline-2 focus-visible:outline-gs-green rounded"
                >
                  {secondaryDisplayName}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onSelectNode(entry.primaryNode)}
                className="block w-full text-left text-[15px] font-bold text-gs-text hover:text-gs-green truncate focus-visible:outline-2 focus-visible:outline-gs-green rounded"
              >
                {entry.title}
              </button>
            )}
            <div className="text-[12px] text-gs-muted truncate">
              {entry.subtitle}
              {entry.contextHint ? ` · ${entry.contextHint}` : ''}
            </div>
          </div>

          {hasChildren && (
            <button
              type="button"
              onClick={() => toggleBranch(entry.id)}
              aria-expanded={isOpen}
              aria-label={`${isOpen ? 'Close' : 'Open'} branch under ${entry.title}`}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field hover:text-gs-text transition focus-visible:outline-2 focus-visible:outline-gs-green"
            >
              {isOpen ? (
                <ChevronDown className="h-5 w-5" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {hasChildren && isOpen && (
          <div className="ml-[18px] pl-3 border-l-2 border-gs-green-tint space-y-0.5">
            {entry.children.map((child) => renderEntry(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {visibleSections.length === 0 ? (
        <div className="bg-gs-surface border border-gs-border rounded-2xl px-4 py-6 text-center text-[13px] text-gs-muted">
          {hasSearch
            ? 'No family members match your search.'
            : activeFilterKey === 'group:in_memory'
              ? 'No family members are recorded as In memory yet.'
              : 'No family members in this grouping yet.'}
        </div>
      ) : (
        visibleSections.map((section) => (
          <div key={section.id} className="space-y-1.5">
            <div className="px-1">
              <h3 className="text-[12px] font-bold uppercase tracking-[0.06em] text-gs-muted">
                {section.title}
              </h3>
              {section.description && (
                <p className="text-[12px] text-gs-muted mt-0.5">{section.description}</p>
              )}
            </div>
            <div className="bg-gs-surface border border-gs-border rounded-2xl px-3.5 py-2 divide-y divide-gs-border/50">
              {section.entries.map((entry) => (
                <div key={entry.id} className="py-0.5 first:pt-0 last:pb-0">
                  {renderEntry(entry, 0)}
                </div>
              ))}
            </div>
          </div>
        ))
      )}
      <p className="text-[13px] text-gs-muted px-1">
        Organized by family side using your actual links. Tap any name to open their profile, or tap the arrow to open or close a branch.
      </p>
    </div>
  );
};
