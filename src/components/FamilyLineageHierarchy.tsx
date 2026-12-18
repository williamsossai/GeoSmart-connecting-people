import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { getDisplayRelationshipLabel, getGenerationTitle } from '../lib/family-relationships.ts';
import { UserAvatar } from './UserAvatar.tsx';
import type { FamilyTreeGraph, FamilyTreeNode } from '../types.ts';

interface FamilyLineageHierarchyProps {
  tree: FamilyTreeGraph;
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

  // Direct-line ancestors: generation >= 1 (parents, grandparents, great-grandparents, etc.)
  // For direct line, prioritize direct parents/grandparents/ancestors over lateral aunts/uncles when available,
  // or include ancestors at each tier if direct line is sparse.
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
              n.relationshipType === 'great_grandparent' ||
              n.anchorRelationshipType === 'parent'),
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
    const rowNodes: FamilyTreeNode[] = [selfNode];
    const genZero = uniqueNodes.filter(
      (n) => !n.isSelf && n.personId !== selfNode.personId && !n.isExtended && n.generation === 0,
    );
    for (const n of genZero) {
      if (n.relationshipType === 'sibling' || n.relationshipType === 'spouse') {
        rowNodes.push(n);
      }
    }
    return rowNodes.filter(matchesSearch);
  }, [selfNode, uniqueNodes, q]);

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
            (n.relationshipType === 'child' || n.relationshipType === 'grandchild'),
        );
        const rawNodes =
          directChildren.length > 0
            ? directChildren
            : uniqueNodes.filter((n) => !n.isExtended && n.generation === gen);
        const filtered = rawNodes.filter(matchesSearch);
        const title =
          gen === -1
            ? 'YOUR CHILDREN'
            : gen === -2
              ? 'GRANDCHILDREN'
              : getGenerationTitle(gen).toUpperCase();
        return { key: `desc-${gen}`, title, nodes: filtered };
      })
      .filter((tier) => tier.nodes.length > 0);
  }, [uniqueNodes, q]);

  const allTiers = [
    ...ancestorGenerations,
    ...(spousesAndSiblings.length > 0
      ? [
          {
            key: 'gen-0',
            title:
              spousesAndSiblings.length > 1 ? 'YOU AND YOUR SIBLINGS' : 'YOU',
            nodes: spousesAndSiblings,
          },
        ]
      : []),
    ...descendantGenerations,
  ];

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-gs-muted">
        Your direct line, from your grandparents to you.
      </p>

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
    </div>
  );
};

interface OutlineEntry {
  id: string;
  title: string;
  subtitle: string;
  primaryNode: FamilyTreeNode;
  secondaryNode?: FamilyTreeNode;
  children: OutlineEntry[];
}

interface FamilyTreeListViewProps {
  tree: FamilyTreeGraph;
  onSelectNode: (node: FamilyTreeNode) => void;
  searchQuery?: string;
}

export const FamilyTreeListView: React.FC<FamilyTreeListViewProps> = ({
  tree,
  onSelectNode,
  searchQuery = '',
}) => {
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const q = searchQuery.trim().toLowerCase();

  const toggleBranch = (id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Build hierarchical branch outline from real nodes & generation structure
  const rootEntries = useMemo<OutlineEntry[]>(() => {
    const matches = (node: FamilyTreeNode) => {
      if (!q) return true;
      return `${node.firstName} ${node.lastName} ${getDisplayRelationshipLabel(node)} ${node.placeOfOrigin || ''}`
        .toLowerCase()
        .includes(q);
    };

    const seenPersonIds = new Set<number>();
    const allNodes: FamilyTreeNode[] = [];
    for (const node of [tree.self, ...tree.nodes]) {
      if (!node || seenPersonIds.has(node.personId)) continue;
      seenPersonIds.add(node.personId);
      if (matches(node)) {
        allNodes.push(node);
      }
    }
    const byGen = new Map<number, FamilyTreeNode[]>();
    for (const node of allNodes) {
      if (node.isExtended) continue;
      const list = byGen.get(node.generation) || [];
      list.push(node);
      byGen.set(node.generation, list);
    }

    const makeSingleEntry = (node: FamilyTreeNode, children: OutlineEntry[] = []): OutlineEntry => {
      const isSelf = Boolean(node.isSelf);
      return {
        id: `entry-${node.personId}`,
        title: isSelf ? node.firstName || `${node.firstName} ${node.lastName}`.trim() : `${node.firstName} ${node.lastName}`.trim(),
        subtitle: isSelf ? 'You' : getDisplayRelationshipLabel(node),
        primaryNode: node,
        children,
      };
    };

    const pairCouple = (
      nodes: FamilyTreeNode[],
      preferredRoles: Set<string>,
      pluralLabel: string,
      children: OutlineEntry[],
    ): OutlineEntry[] => {
      const primaryCouple = nodes.filter((n) => preferredRoles.has(n.relationshipType));
      const others = nodes.filter((n) => !preferredRoles.has(n.relationshipType));

      const entries: OutlineEntry[] = others.map((n) => makeSingleEntry(n));

      if (primaryCouple.length === 2) {
        const [a, b] = primaryCouple;
        const sharedLast =
          a.lastName && b.lastName && a.lastName.toLowerCase() === b.lastName.toLowerCase()
            ? a.lastName
            : '';
        const title = sharedLast
          ? `${a.firstName} and ${b.firstName} ${sharedLast}`
          : `${a.firstName} ${a.lastName} and ${b.firstName} ${b.lastName}`.trim();
        entries.push({
          id: `couple-${a.personId}-${b.personId}`,
          title,
          subtitle: pluralLabel,
          primaryNode: a,
          secondaryNode: b,
          children,
        });
      } else if (primaryCouple.length === 1) {
        entries.push(makeSingleEntry(primaryCouple[0], children));
      } else if (children.length > 0 && entries.length > 0) {
        entries[0] = { ...entries[0], children };
      } else if (children.length > 0) {
        entries.push(...children);
      }

      return entries;
    };

    // Descendants (-1, -2...) under Self
    const childTier = byGen.get(-1) || [];
    const grandchildTier = byGen.get(-2) || [];
    const childEntries: OutlineEntry[] = childTier.map((child, idx) =>
      makeSingleEntry(child, idx === 0 ? grandchildTier.map((gc) => makeSingleEntry(gc)) : []),
    );

    // Gen 0: siblings + self + spouse
    const gen0 = byGen.get(0) || [];
    const gen0Entries: OutlineEntry[] = [];
    for (const node of gen0) {
      if (node.isSelf) {
        gen0Entries.push(makeSingleEntry(node, childEntries));
      } else {
        gen0Entries.push(makeSingleEntry(node));
      }
    }

    // Gen +1: Parents, aunts, uncles
    const gen1 = byGen.get(1) || [];
    let currentBranch: OutlineEntry[] =
      gen1.length > 0
        ? pairCouple(gen1, new Set(['parent']), 'Parents', gen0Entries)
        : gen0Entries;

    // Higher ancestor generations (+2, +3...)
    const higherGens = Array.from(byGen.keys())
      .filter((g) => g >= 2)
      .sort((a, b) => a - b);

    for (const gen of higherGens) {
      const nodesInGen = byGen.get(gen) || [];
      const pluralTitle = gen === 2 ? 'Grandparents' : getGenerationTitle(gen);
      const roleSet =
        gen === 2 ? new Set(['grandparent', 'parent']) : new Set(['great_grandparent', 'grandparent']);
      currentBranch = pairCouple(nodesInGen, roleSet, pluralTitle, currentBranch);
    }

    // Extended family appended at top level if any
    const extended = allNodes.filter((n) => n.isExtended).map((n) => makeSingleEntry(n));
    return [...currentBranch, ...extended];
  }, [tree.self, tree.nodes, q]);

  const renderEntry = (entry: OutlineEntry, depth: number) => {
    const hasChildren = entry.children.length > 0;
    const isOpen = !collapsedIds[entry.id];
    const isSelf = Boolean(entry.primaryNode.isSelf);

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
                  {entry.primaryNode.firstName}
                </button>
                <span className="font-semibold text-gs-muted"> and </span>
                <button
                  type="button"
                  onClick={() => onSelectNode(entry.secondaryNode!)}
                  className="hover:text-gs-green hover:underline focus-visible:outline-2 focus-visible:outline-gs-green rounded"
                >
                  {entry.secondaryNode.firstName} {entry.secondaryNode.lastName || entry.primaryNode.lastName}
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
            <div className="text-[12px] text-gs-muted truncate">{entry.subtitle}</div>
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
    <div className="space-y-3">
      <div className="bg-gs-surface border border-gs-border rounded-2xl px-3.5 py-2">
        {rootEntries.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-gs-muted">
            No family members match your search.
          </p>
        ) : (
          rootEntries.map((entry) => renderEntry(entry, 0))
        )}
      </div>
      <p className="text-[13px] text-gs-muted">
        Tap the arrow to open or close a branch.
      </p>
    </div>
  );
};
