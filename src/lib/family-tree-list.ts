import { getDisplayRelationshipLabel } from './family-relationships.ts';
import type { FamilyTreeGraph, FamilyTreeNode, RelationshipType } from '../types.ts';

export interface FamilyListOutlineEntry {
  id: string;
  title: string;
  subtitle: string;
  contextHint?: string;
  primaryNode: FamilyTreeNode;
  secondaryNode?: FamilyTreeNode;
  children: FamilyListOutlineEntry[];
}

export interface FamilyListSection {
  id: string;
  title: string;
  description?: string;
  entries: FamilyListOutlineEntry[];
}

function fullNameOf(node: FamilyTreeNode): string {
  if (node.isSelf) {
    return node.firstName || `${node.firstName} ${node.lastName}`.trim() || 'You';
  }
  return `${node.firstName} ${node.lastName}`.trim() || node.firstName || 'Family Member';
}

function formatCoupleTitle(a: FamilyTreeNode, b: FamilyTreeNode): string {
  const aName = fullNameOf(a);
  const bName = fullNameOf(b);
  if (a.isSelf) return `${aName} and ${bName}`;
  if (b.isSelf) return `${bName} and ${aName}`;
  const sharedLast =
    a.lastName && b.lastName && a.lastName.trim().toLowerCase() === b.lastName.trim().toLowerCase()
      ? a.lastName.trim()
      : '';
  if (sharedLast) {
    return `${a.firstName} and ${b.firstName} ${sharedLast}`.trim();
  }
  return `${aName} and ${bName}`;
}

function formatCoupleSubtitle(a: FamilyTreeNode, b: FamilyTreeNode): string {
  if (a.isSelf) {
    return `You and ${getDisplayRelationshipLabel(b)}`;
  }
  if (b.isSelf) {
    return `You and ${getDisplayRelationshipLabel(a)}`;
  }
  const aLabel = getDisplayRelationshipLabel(a);
  const bLabel = getDisplayRelationshipLabel(b);
  if (aLabel === bLabel) {
    if (aLabel === 'Parent') return 'Parents';
    if (aLabel === 'Grandparent') return 'Grandparents';
    if (aLabel === 'Great-Grandparent') return 'Great-Grandparents';
    return `${aLabel}s`;
  }
  if (
    (aLabel === 'Father' && bLabel === 'Mother') ||
    (aLabel === 'Mother' && bLabel === 'Father')
  ) {
    return 'Parents';
  }
  if (
    (aLabel === 'Grandfather' && bLabel === 'Grandmother') ||
    (aLabel === 'Grandmother' && bLabel === 'Grandfather')
  ) {
    return 'Grandparents';
  }
  if (
    (aLabel === 'Great-Grandfather' && bLabel === 'Great-Grandmother') ||
    (aLabel === 'Great-Grandmother' && bLabel === 'Great-Grandfather')
  ) {
    return 'Great-Grandparents';
  }
  return `${aLabel} & ${bLabel}`;
}

function genderKey(gender?: string | null): 'male' | 'female' | 'other' {
  const g = (gender || '').trim().toLowerCase();
  if (g === 'male' || g === 'man') return 'male';
  if (g === 'female' || g === 'woman') return 'female';
  return 'other';
}

function ensureSet(map: Map<number, Set<number>>, key: number): Set<number> {
  let set = map.get(key);
  if (!set) {
    set = new Set<number>();
    map.set(key, set);
  }
  return set;
}

export interface FamilyTreeFilterOption {
  key: string;
  label: string;
  shortLabel: string;
  group: 'lineage' | 'status';
  count: number;
  memberIds: Set<number>;
}

export interface FilteredFamilyTreeResult {
  tree: FamilyTreeGraph;
  activeOption: FamilyTreeFilterOption | null;
  isFiltered: boolean;
}

interface AnalyzedFamilyGraph {
  selfNode: FamilyTreeNode;
  selfId: number;
  nodeById: Map<number, FamilyTreeNode>;
  orderById: Map<number, number>;
  sortIds: (ids: Iterable<number>) => number[];
  parentsOf: Map<number, Set<number>>;
  childrenOf: Map<number, Set<number>>;
  spousesOf: Map<number, Set<number>>;
  explicitSiblingsOf: Map<number, Set<number>>;
  directGrandparentsOf: Map<number, Set<number>>;
  directGrandchildrenOf: Map<number, Set<number>>;
  otherLinkedTo: Map<number, Set<number>>;
  selfParents: number[];
  selfParentSet: Set<number>;
  selfSpouses: number[];
  selfSpouseSet: Set<number>;
  selfSiblings: number[];
  coreHouseholdBoundary: Set<number>;
  collectSideMembers: (
    rootPersonId: number,
    boundaryBlockedIds: Set<number>,
    excludePlaced?: Set<number>,
  ) => Set<number>;
  parentSides: Array<{
    parentId: number;
    label: string;
    sideSet: Set<number>;
    blocked: Set<number>;
  }>;
  inLawSides: Array<{
    spouseId: number;
    label: string;
    inLawIds: Set<number>;
    blocked: Set<number>;
  }>;
  immediateIds: Set<number>;
  directAncestorIds: Set<number>;
  livingIds: Set<number>;
  inMemoryIds: Set<number>;
}

function analyzeFamilyTreeGraph(tree: FamilyTreeGraph): AnalyzedFamilyGraph {
  const selfNode = tree.self;
  const selfId = selfNode.personId;

  const nodeById = new Map<number, FamilyTreeNode>();
  const orderById = new Map<number, number>();
  let orderSeq = 0;

  const registerNode = (node: FamilyTreeNode | null | undefined) => {
    if (!node || nodeById.has(node.personId)) return;
    nodeById.set(node.personId, node);
    orderById.set(node.personId, orderSeq++);
  };

  registerNode(selfNode);
  for (const node of tree.nodes) {
    registerNode(node);
  }

  const sortIds = (ids: Iterable<number>): number[] =>
    Array.from(new Set(ids))
      .filter((id) => nodeById.has(id))
      .sort((a, b) => (orderById.get(a) ?? 999999) - (orderById.get(b) ?? 999999));

  const parentsOf = new Map<number, Set<number>>();
  const childrenOf = new Map<number, Set<number>>();
  const spousesOf = new Map<number, Set<number>>();
  const explicitSiblingsOf = new Map<number, Set<number>>();
  const directGrandparentsOf = new Map<number, Set<number>>();
  const directGrandchildrenOf = new Map<number, Set<number>>();
  const otherLinkedTo = new Map<number, Set<number>>();

  const addParentChild = (parentId: number, childId: number) => {
    if (parentId === childId || !nodeById.has(parentId) || !nodeById.has(childId)) return;
    ensureSet(parentsOf, childId).add(parentId);
    ensureSet(childrenOf, parentId).add(childId);
  };

  const addSpouse = (a: number, b: number) => {
    if (a === b || !nodeById.has(a) || !nodeById.has(b)) return;
    ensureSet(spousesOf, a).add(b);
    ensureSet(spousesOf, b).add(a);
  };

  const addExplicitSibling = (a: number, b: number) => {
    if (a === b || !nodeById.has(a) || !nodeById.has(b)) return;
    ensureSet(explicitSiblingsOf, a).add(b);
    ensureSet(explicitSiblingsOf, b).add(a);
  };

  // 1. Parse explicit relationship edges from every non-self node
  for (const node of nodeById.values()) {
    if (node.personId === selfId) continue;

    const hasValidAnchor = Boolean(
      node.anchorPersonNumericId &&
        node.anchorPersonNumericId > 0 &&
        node.anchorPersonNumericId !== node.personId &&
        nodeById.has(node.anchorPersonNumericId),
    );
    const anchorId = hasValidAnchor ? node.anchorPersonNumericId! : selfId;

    const coAnchorId =
      node.coAnchorPersonNumericId &&
      node.coAnchorPersonNumericId > 0 &&
      node.coAnchorPersonNumericId !== anchorId &&
      node.coAnchorPersonNumericId !== node.personId &&
      nodeById.has(node.coAnchorPersonNumericId)
        ? node.coAnchorPersonNumericId
        : null;

    const rel = (
      hasValidAnchor ? node.anchorRelationshipType || node.relationshipType : node.relationshipType
    ) as RelationshipType;

    switch (rel) {
      case 'parent':
        addParentChild(node.personId, anchorId);
        break;
      case 'child':
        addParentChild(anchorId, node.personId);
        if (coAnchorId) {
          addParentChild(coAnchorId, node.personId);
          addSpouse(anchorId, coAnchorId);
        }
        break;
      case 'spouse':
        addSpouse(node.personId, anchorId);
        break;
      case 'sibling':
        addExplicitSibling(node.personId, anchorId);
        break;
      case 'grandparent':
        ensureSet(directGrandparentsOf, anchorId).add(node.personId);
        break;
      case 'grandchild':
        ensureSet(directGrandchildrenOf, anchorId).add(node.personId);
        break;
      default:
        ensureSet(otherLinkedTo, anchorId).add(node.personId);
        break;
    }
  }

  // 2. Sibling connected components inherit shared parents
  const siblingCompByNode = new Map<number, number[]>();
  const visitedForComp = new Set<number>();
  for (const id of nodeById.keys()) {
    if (visitedForComp.has(id)) continue;
    const comp: number[] = [];
    const queue = [id];
    visitedForComp.add(id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const next of explicitSiblingsOf.get(cur) || []) {
        if (!visitedForComp.has(next)) {
          visitedForComp.add(next);
          queue.push(next);
        }
      }
    }
    for (const memberId of comp) {
      siblingCompByNode.set(memberId, comp);
    }
  }

  const processedComps = new Set<number[]>();
  for (const comp of siblingCompByNode.values()) {
    if (processedComps.has(comp) || comp.length <= 1) continue;
    processedComps.add(comp);
    const sharedParents = new Set<number>();
    for (const memberId of comp) {
      for (const pId of parentsOf.get(memberId) || []) {
        sharedParents.add(pId);
      }
    }
    for (const memberId of comp) {
      const existing = parentsOf.get(memberId);
      if (!existing || existing.size === 0) {
        for (const pId of sharedParents) {
          addParentChild(pId, memberId);
        }
      }
    }
  }

  // 3. Infer spouse pairs ONLY for two people who are explicit parents of the SAME child
  for (const parentSet of parentsOf.values()) {
    if (parentSet.size === 2) {
      const [p1, p2] = Array.from(parentSet);
      const p1IsParentOfP2 = parentsOf.get(p2)?.has(p1);
      const p2IsParentOfP1 = parentsOf.get(p1)?.has(p2);
      if (!p1IsParentOfP2 && !p2IsParentOfP1) {
        addSpouse(p1, p2);
      }
    }
  }

  // 4. Identify immediate anchors around You (self)
  const selfParents = sortIds(parentsOf.get(selfId) || []);
  selfParents.sort((a, b) => {
    const ga = genderKey(nodeById.get(a)?.gender);
    const gb = genderKey(nodeById.get(b)?.gender);
    const rank = (g: 'male' | 'female' | 'other') => (g === 'male' ? 0 : g === 'female' ? 1 : 2);
    if (rank(ga) !== rank(gb)) return rank(ga) - rank(gb);
    return (orderById.get(a) ?? 0) - (orderById.get(b) ?? 0);
  });

  const selfParentSet = new Set<number>(selfParents);
  const selfSpouses = sortIds(spousesOf.get(selfId) || []);
  const selfSpouseSet = new Set<number>(selfSpouses);

  const selfSiblingSet = new Set<number>();
  for (const id of siblingCompByNode.get(selfId) || []) {
    if (id !== selfId && !selfParentSet.has(id) && !selfSpouseSet.has(id)) {
      selfSiblingSet.add(id);
    }
  }
  if (selfParents.length >= 1) {
    for (const parentId of selfParents) {
      for (const childId of childrenOf.get(parentId) || []) {
        if (childId === selfId || selfParentSet.has(childId) || selfSpouseSet.has(childId)) {
          continue;
        }
        const childParents = parentsOf.get(childId) || new Set<number>();
        if (selfParents.length === 1) {
          selfSiblingSet.add(childId);
        } else {
          const hasAllSelfParents = selfParents.every((pid) => childParents.has(pid));
          if (hasAllSelfParents) {
            selfSiblingSet.add(childId);
          }
        }
      }
    }
  }
  const selfSiblings = sortIds(selfSiblingSet);

  const coreHouseholdBoundary = new Set<number>([selfId, ...selfSiblings, ...selfSpouses]);
  const expandDownwardIntoSet = (startIds: Iterable<number>, target: Set<number>) => {
    const queue = Array.from(startIds);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const ch of childrenOf.get(cur) || []) {
        if (!target.has(ch) && !selfParentSet.has(ch)) {
          target.add(ch);
          queue.push(ch);
        }
      }
      for (const gc of directGrandchildrenOf.get(cur) || []) {
        if (!target.has(gc) && !selfParentSet.has(gc)) {
          target.add(gc);
          queue.push(gc);
        }
      }
      for (const sp of spousesOf.get(cur) || []) {
        if (!target.has(sp) && !selfParentSet.has(sp)) {
          target.add(sp);
          queue.push(sp);
        }
      }
    }
  };
  expandDownwardIntoSet([selfId, ...selfSiblings], coreHouseholdBoundary);

  const immediateIds = new Set<number>(coreHouseholdBoundary);
  // Also include children/grandchildren attached directly to a spouse (if not already covered)
  expandDownwardIntoSet(selfSpouses, immediateIds);

  const collectSideMembers = (
    rootPersonId: number,
    boundaryBlockedIds: Set<number>,
    excludePlaced?: Set<number>,
  ): Set<number> => {
    const sideIds = new Set<number>();
    if (
      !nodeById.has(rootPersonId) ||
      boundaryBlockedIds.has(rootPersonId) ||
      excludePlaced?.has(rootPersonId)
    ) {
      return sideIds;
    }

    const queue: number[] = [rootPersonId];
    sideIds.add(rootPersonId);

    const enqueue = (id: number) => {
      if (
        !nodeById.has(id) ||
        boundaryBlockedIds.has(id) ||
        sideIds.has(id) ||
        excludePlaced?.has(id)
      ) {
        return;
      }
      sideIds.add(id);
      queue.push(id);
    };

    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const p of parentsOf.get(cur) || []) enqueue(p);
      for (const gp of directGrandparentsOf.get(cur) || []) enqueue(gp);
      for (const sib of explicitSiblingsOf.get(cur) || []) enqueue(sib);
      for (const sp of spousesOf.get(cur) || []) enqueue(sp);
      for (const ch of childrenOf.get(cur) || []) enqueue(ch);
      for (const gc of directGrandchildrenOf.get(cur) || []) enqueue(gc);
      for (const oth of otherLinkedTo.get(cur) || []) enqueue(oth);
    }

    return sideIds;
  };

  // Compute Parent Sides (Father's side, Mother's side)
  const fatherCount = selfParents.filter((id) => genderKey(nodeById.get(id)?.gender) === 'male').length;
  const motherCount = selfParents.filter((id) => genderKey(nodeById.get(id)?.gender) === 'female').length;

  const parentSides = selfParents.map((parentId) => {
    const blocked = new Set<number>(coreHouseholdBoundary);
    for (const otherParentId of selfParents) {
      if (otherParentId !== parentId) blocked.add(otherParentId);
    }
    const sideSet = collectSideMembers(parentId, blocked);
    const parentNode = nodeById.get(parentId);
    const g = genderKey(parentNode?.gender);
    let label = `${parentNode?.firstName || 'Parent'}’s side`;
    if (g === 'male' && fatherCount === 1) {
      label = `Father’s side · ${parentNode?.firstName || 'Father'}`;
    } else if (g === 'female' && motherCount === 1) {
      label = `Mother’s side · ${parentNode?.firstName || 'Mother'}`;
    }
    return { parentId, label, sideSet, blocked };
  });

  // Compute Spouse / In-law sides
  const inLawSides: AnalyzedFamilyGraph['inLawSides'] = [];
  for (const spId of selfSpouses) {
    const spNode = nodeById.get(spId);
    if (!spNode) continue;

    const inLawSeeds = new Set<number>();
    for (const p of parentsOf.get(spId) || []) {
      if (!coreHouseholdBoundary.has(p) && !selfParentSet.has(p)) inLawSeeds.add(p);
    }
    for (const gp of directGrandparentsOf.get(spId) || []) {
      if (!coreHouseholdBoundary.has(gp) && !selfParentSet.has(gp)) inLawSeeds.add(gp);
    }
    for (const sib of explicitSiblingsOf.get(spId) || []) {
      if (!coreHouseholdBoundary.has(sib) && !selfParentSet.has(sib)) inLawSeeds.add(sib);
    }
    for (const oth of otherLinkedTo.get(spId) || []) {
      if (!coreHouseholdBoundary.has(oth) && !selfParentSet.has(oth)) inLawSeeds.add(oth);
    }

    if (inLawSeeds.size === 0) continue;

    const blocked = new Set<number>([selfId, spId, ...selfParents, ...selfSiblings]);
    // Do not cross back into You & your children when walking spouse's family
    for (const id of coreHouseholdBoundary) blocked.add(id);

    const inLawIds = new Set<number>();
    for (const seedId of inLawSeeds) {
      for (const id of collectSideMembers(seedId, blocked)) {
        inLawIds.add(id);
      }
    }

    if (inLawIds.size > 0) {
      inLawSides.push({
        spouseId: spId,
        label: `${spNode.firstName}’s side`,
        inLawIds,
        blocked,
      });
    }
  }

  // Compute Direct Ancestors (parents, grandparents, great-grandparents, etc.)
  const directAncestorIds = new Set<number>();
  const ancQueue: number[] = [];
  const enqueueAnc = (id: number) => {
    if (id === selfId || !nodeById.has(id) || directAncestorIds.has(id)) return;
    directAncestorIds.add(id);
    ancQueue.push(id);
  };
  for (const p of parentsOf.get(selfId) || []) enqueueAnc(p);
  for (const gp of directGrandparentsOf.get(selfId) || []) enqueueAnc(gp);
  while (ancQueue.length > 0) {
    const cur = ancQueue.shift()!;
    for (const p of parentsOf.get(cur) || []) enqueueAnc(p);
    for (const gp of directGrandparentsOf.get(cur) || []) enqueueAnc(gp);
  }
  // Include direct ancestor spouses at generation > 0 (e.g., grandmother linked as spouse of grandfather)
  for (const ancId of Array.from(directAncestorIds)) {
    for (const spId of spousesOf.get(ancId) || []) {
      const spNode = nodeById.get(spId);
      if (spNode && !spNode.isSelf && !spNode.isExtended && spNode.generation > 0) {
        directAncestorIds.add(spId);
      }
    }
  }
  // Also include any directly-entered ancestor records (e.g., parent/grandparent linked directly to self)
  for (const node of nodeById.values()) {
    if (node.isSelf || node.isExtended) continue;
    if (
      node.relationshipType === 'parent' ||
      node.relationshipType === 'grandparent'
    ) {
      const anchor = node.anchorPersonNumericId || selfId;
      if (anchor === selfId || directAncestorIds.has(anchor)) {
        directAncestorIds.add(node.personId);
      }
    }
  }

  // Status groupings
  const livingIds = new Set<number>();
  const inMemoryIds = new Set<number>();
  for (const node of nodeById.values()) {
    if (node.isLiving === false) {
      inMemoryIds.add(node.personId);
    } else {
      livingIds.add(node.personId);
    }
  }

  return {
    selfNode,
    selfId,
    nodeById,
    orderById,
    sortIds,
    parentsOf,
    childrenOf,
    spousesOf,
    explicitSiblingsOf,
    directGrandparentsOf,
    directGrandchildrenOf,
    otherLinkedTo,
    selfParents,
    selfParentSet,
    selfSpouses,
    selfSpouseSet,
    selfSiblings,
    coreHouseholdBoundary,
    collectSideMembers,
    parentSides,
    inLawSides,
    immediateIds,
    directAncestorIds,
    livingIds,
    inMemoryIds,
  };
}

/**
 * Returns the dynamic grouping and status filter options available for a user's family tree.
 */
export function getFamilyTreeFilterOptions(tree: FamilyTreeGraph): FamilyTreeFilterOption[] {
  const g = analyzeFamilyTreeGraph(tree);
  const options: FamilyTreeFilterOption[] = [];

  for (const side of g.parentSides) {
    if (side.sideSet.size === 0) continue;
    options.push({
      key: `group:side:${side.parentId}`,
      label: side.label,
      shortLabel: side.label,
      group: 'lineage',
      count: side.sideSet.size,
      memberIds: side.sideSet,
    });
  }

  if (g.nodeById.size > 1 && g.immediateIds.size > 0) {
    options.push({
      key: 'group:immediate',
      label: 'You & immediate family',
      shortLabel: 'Immediate family',
      group: 'lineage',
      count: g.immediateIds.size,
      memberIds: g.immediateIds,
    });
  }

  for (const inLaw of g.inLawSides) {
    const withSpouse = new Set<number>([inLaw.spouseId, ...inLaw.inLawIds]);
    options.push({
      key: `group:inlaws:${inLaw.spouseId}`,
      label: `${inLaw.label} (in-laws)`,
      shortLabel: inLaw.label,
      group: 'lineage',
      count: withSpouse.size,
      memberIds: withSpouse,
    });
  }

  if (g.directAncestorIds.size > 0) {
    options.push({
      key: 'group:ancestors',
      label: 'Direct ancestors',
      shortLabel: 'Direct ancestors',
      group: 'lineage',
      count: g.directAncestorIds.size,
      memberIds: g.directAncestorIds,
    });
  }

  // Status groupings (always available so Living and In memory are easy to discover)
  options.push({
    key: 'group:living',
    label: 'Living',
    shortLabel: 'Living',
    group: 'status',
    count: g.livingIds.size,
    memberIds: g.livingIds,
  });

  options.push({
    key: 'group:in_memory',
    label: 'In memory',
    shortLabel: 'In memory',
    group: 'status',
    count: g.inMemoryIds.size,
    memberIds: g.inMemoryIds,
  });

  return options;
}

/**
 * Produces a filtered FamilyTreeGraph for Chart and Lineage views while preserving original node metadata.
 */
export function filterFamilyTreeGraph(
  tree: FamilyTreeGraph,
  filterKey: string,
): FilteredFamilyTreeResult {
  if (!filterKey || filterKey === 'own') {
    return { tree, activeOption: null, isFiltered: false };
  }

  const options = getFamilyTreeFilterOptions(tree);
  const activeOption = options.find((o) => o.key === filterKey) || null;
  if (!activeOption) {
    return { tree, activeOption: null, isFiltered: false };
  }

  const allowed = activeOption.memberIds;
  const filteredNodes = tree.nodes.filter((n) => allowed.has(n.personId));
  const generations: Record<number, FamilyTreeNode[]> = {};
  let hasExtended = false;
  let membersWithAccounts = 0;

  for (const node of filteredNodes) {
    if (node.hasAccount) membersWithAccounts += 1;
    if (node.isExtended) {
      hasExtended = true;
    } else {
      if (!generations[node.generation]) generations[node.generation] = [];
      generations[node.generation].push(node);
    }
  }

  const numericGens = Object.values(generations).filter((list) => list.length > 0).length;

  return {
    tree: {
      ...tree,
      nodes: filteredNodes,
      generations,
      summary: {
        ...tree.summary,
        totalMembers: filteredNodes.length,
        generationsCount: numericGens + (hasExtended ? 1 : 0),
        membersWithAccounts,
      },
    },
    activeOption,
    isFiltered: true,
  };
}

function pruneListSectionsByPersonIds(
  sections: FamilyListSection[],
  allowedIds: Set<number>,
  overrideSingleSectionTitle?: string,
): FamilyListSection[] {
  const pruneEntry = (entry: FamilyListOutlineEntry): FamilyListOutlineEntry[] => {
    const prunedChildren = entry.children.flatMap(pruneEntry);
    const keepPrimary = allowedIds.has(entry.primaryNode.personId);
    const keepSecondary = entry.secondaryNode
      ? allowedIds.has(entry.secondaryNode.personId)
      : false;

    if (keepPrimary && keepSecondary && entry.secondaryNode) {
      return [{ ...entry, children: prunedChildren }];
    }
    if (keepPrimary) {
      return [
        {
          id: `entry-${entry.primaryNode.personId}`,
          title: fullNameOf(entry.primaryNode),
          subtitle: entry.primaryNode.isSelf
            ? 'You'
            : getDisplayRelationshipLabel(entry.primaryNode),
          contextHint: entry.contextHint,
          primaryNode: entry.primaryNode,
          children: prunedChildren,
        },
      ];
    }
    if (keepSecondary && entry.secondaryNode) {
      return [
        {
          id: `entry-${entry.secondaryNode.personId}`,
          title: fullNameOf(entry.secondaryNode),
          subtitle: entry.secondaryNode.isSelf
            ? 'You'
            : getDisplayRelationshipLabel(entry.secondaryNode),
          contextHint: entry.contextHint,
          primaryNode: entry.secondaryNode,
          children: prunedChildren,
        },
      ];
    }
    return prunedChildren;
  };

  const result = sections
    .map((section) => ({
      ...section,
      entries: section.entries.flatMap(pruneEntry),
    }))
    .filter((section) => section.entries.length > 0);

  if (
    overrideSingleSectionTitle &&
    result.length === 1 &&
    result[0].id === 'section-parents'
  ) {
    result[0] = { ...result[0], title: overrideSingleSectionTitle };
  }

  return result;
}

/**
 * Builds a link-accurate, side-separated hierarchical outline for the Family Tree List view.
 * Uses actual anchor/co-anchor relationships so maternal and paternal lineages never merge
 * under the wrong grandparent, grandchildren attach to their exact parent, and all ancestors
 * and descendants are preserved regardless of family size.
 * Optionally filters to a selected grouping/status while preserving original side labels.
 */
export function buildFamilyTreeListSections(
  tree: FamilyTreeGraph,
  filterKey = 'own',
): FamilyListSection[] {
  const g = analyzeFamilyTreeGraph(tree);
  const {
    selfId,
    nodeById,
    orderById,
    sortIds,
    parentsOf,
    childrenOf,
    spousesOf,
    explicitSiblingsOf,
    directGrandparentsOf,
    directGrandchildrenOf,
    otherLinkedTo,
    selfParents,
    selfSpouses,
    selfSiblings,
    coreHouseholdBoundary,
    collectSideMembers,
    parentSides,
    inLawSides,
  } = g;

  // Global set to ensure every personId is placed once and never duplicated
  const placed = new Set<number>();

  const makeEntry = (
    primaryId: number,
    children: FamilyListOutlineEntry[] = [],
    secondaryId?: number,
    contextHint?: string,
  ): FamilyListOutlineEntry => {
    const primary = nodeById.get(primaryId)!;
    const secondary = secondaryId !== undefined ? nodeById.get(secondaryId) : undefined;
    if (secondary) {
      return {
        id: `couple-${primaryId}-${secondaryId}`,
        title: formatCoupleTitle(primary, secondary),
        subtitle: formatCoupleSubtitle(primary, secondary),
        contextHint,
        primaryNode: primary,
        secondaryNode: secondary,
        children,
      };
    }
    return {
      id: `entry-${primaryId}`,
      title: fullNameOf(primary),
      subtitle: primary.isSelf ? 'You' : getDisplayRelationshipLabel(primary),
      contextHint,
      primaryNode: primary,
      children,
    };
  };

  // Pick a clean single spouse to pair with `personId` if unambiguous within `allowedSet`
  const pickPairableSpouse = (
    personId: number,
    allowedSet: Set<number> | null,
    blockedSet: Set<number>,
  ): number | undefined => {
    const candidates = sortIds(spousesOf.get(personId) || []).filter((sid) => {
      if (sid === personId || placed.has(sid) || blockedSet.has(sid)) return false;
      if (allowedSet && !allowedSet.has(sid)) return false;
      const sParents = Array.from(parentsOf.get(sid) || []).filter(
        (pid) => !blockedSet.has(pid) && (!allowedSet || allowedSet.has(pid)),
      );
      if (sParents.length > 0) return false;
      return true;
    });
    if (candidates.length !== 1) return undefined;
    const spouseId = candidates[0];
    const reverseSpouses = sortIds(spousesOf.get(spouseId) || []).filter(
      (id) => !blockedSet.has(id) && (!allowedSet || allowedSet.has(id)),
    );
    if (reverseSpouses.length > 1) return undefined;
    return spouseId;
  };

  // Recursively build a descending subtree rooted at `personId` (and optionally its paired spouse)
  const buildDescendingSubtree = (
    personId: number,
    allowedSet: Set<number> | null,
    blockedSet: Set<number>,
    options?: { allowCouplePairing?: boolean; skipPairingForIds?: Set<number> },
  ): FamilyListOutlineEntry | null => {
    if (placed.has(personId) || blockedSet.has(personId) || !nodeById.has(personId)) {
      return null;
    }
    if (allowedSet && !allowedSet.has(personId)) return null;

    placed.add(personId);

    let partnerId: number | undefined;
    const canPair =
      options?.allowCouplePairing !== false && !options?.skipPairingForIds?.has(personId);
    if (canPair) {
      partnerId = pickPairableSpouse(personId, allowedSet, blockedSet);
      if (partnerId !== undefined) {
        placed.add(partnerId);
      }
    }

    const childCandidateIds = new Set<number>();
    const addEligible = (ids: Iterable<number> | undefined) => {
      for (const id of ids || []) {
        if (placed.has(id) || blockedSet.has(id) || !nodeById.has(id)) continue;
        if (allowedSet && !allowedSet.has(id)) continue;
        childCandidateIds.add(id);
      }
    };

    addEligible(childrenOf.get(personId));
    if (partnerId !== undefined) {
      addEligible(childrenOf.get(partnerId));
    }

    const extraSpouses: number[] = [];
    if (partnerId === undefined) {
      for (const sid of sortIds(spousesOf.get(personId) || [])) {
        if (placed.has(sid) || blockedSet.has(sid) || !nodeById.has(sid)) continue;
        if (allowedSet && !allowedSet.has(sid)) continue;
        const sParents = Array.from(parentsOf.get(sid) || []).filter(
          (pid) => !blockedSet.has(pid) && (!allowedSet || allowedSet.has(pid)),
        );
        if (sParents.length === 0) {
          extraSpouses.push(sid);
        }
      }
    }

    addEligible(directGrandchildrenOf.get(personId));
    addEligible(otherLinkedTo.get(personId));
    if (partnerId !== undefined) {
      addEligible(directGrandchildrenOf.get(partnerId));
      addEligible(otherLinkedTo.get(partnerId));
    }

    const childrenEntries: FamilyListOutlineEntry[] = [];

    for (const sid of extraSpouses) {
      if (placed.has(sid)) continue;
      const spouseEntry = buildDescendingSubtree(sid, allowedSet, blockedSet, {
        allowCouplePairing: false,
      });
      if (spouseEntry) childrenEntries.push(spouseEntry);
    }

    for (const cid of sortIds(childCandidateIds)) {
      if (placed.has(cid)) continue;
      const childEntry = buildDescendingSubtree(cid, allowedSet, blockedSet, options);
      if (childEntry) childrenEntries.push(childEntry);
    }

    let contextHint: string | undefined;
    if (partnerId === undefined) {
      const separateSpouses = sortIds(spousesOf.get(personId) || []).filter(
        (sid) => !blockedSet.has(sid) && (!allowedSet || allowedSet.has(sid)) && placed.has(sid),
      );
      if (separateSpouses.length === 1) {
        const sp = nodeById.get(separateSpouses[0]);
        if (sp) contextHint = `Spouse of ${fullNameOf(sp)}`;
      }
    }

    return makeEntry(personId, childrenEntries, partnerId, contextHint);
  };

  // Build top-down hierarchical entries for a collected side set
  const buildEntriesForSideSet = (
    sideIds: Set<number>,
    blockedSet: Set<number>,
    priorityAnchorId?: number,
  ): FamilyListOutlineEntry[] => {
    if (sideIds.size === 0) return [];

    const hasParentInSide = (id: number): boolean => {
      for (const p of parentsOf.get(id) || []) {
        if (sideIds.has(p) && !blockedSet.has(p)) return true;
      }
      for (const gp of directGrandparentsOf.get(id) || []) {
        if (sideIds.has(gp) && !blockedSet.has(gp)) return true;
      }
      return false;
    };

    const isMarriedIntoPersonWithParentsInSide = (id: number): boolean => {
      const spouses = Array.from(spousesOf.get(id) || []).filter(
        (sid) => sideIds.has(sid) && !blockedSet.has(sid),
      );
      if (spouses.length === 0) return false;
      return spouses.some((sid) => hasParentInSide(sid));
    };

    const sideTopRoots = sortIds(sideIds).filter(
      (id) => !placed.has(id) && !hasParentInSide(id) && !isMarriedIntoPersonWithParentsInSide(id),
    );

    sideTopRoots.sort((a, b) => {
      const ga = nodeById.get(a)?.generation ?? 0;
      const gb = nodeById.get(b)?.generation ?? 0;
      if (ga !== gb) return gb - ga;
      if (priorityAnchorId !== undefined) {
        if (a === priorityAnchorId) return -1;
        if (b === priorityAnchorId) return 1;
      }
      return (orderById.get(a) ?? 0) - (orderById.get(b) ?? 0);
    });

    const buildSideNode = (personId: number): FamilyListOutlineEntry | null => {
      const entry = buildDescendingSubtree(personId, sideIds, blockedSet);
      if (!entry) return null;

      const gpTargetIds: number[] = [];
      for (const candidateId of sideIds) {
        if (placed.has(candidateId) || blockedSet.has(candidateId)) continue;
        const gps = directGrandparentsOf.get(candidateId);
        if (
          gps &&
          (gps.has(personId) ||
            (entry.secondaryNode && gps.has(entry.secondaryNode.personId)))
        ) {
          gpTargetIds.push(candidateId);
        }
      }
      for (const tid of sortIds(gpTargetIds)) {
        const sub = buildSideNode(tid);
        if (sub) entry.children.push(sub);
      }
      return entry;
    };

    const entries: FamilyListOutlineEntry[] = [];
    for (const rootId of sideTopRoots) {
      if (placed.has(rootId)) continue;
      const entry = buildSideNode(rootId);
      if (entry) entries.push(entry);
    }

    for (const remainingId of sortIds(sideIds)) {
      if (placed.has(remainingId)) continue;
      const entry = buildSideNode(remainingId);
      if (entry) entries.push(entry);
    }

    return entries;
  };

  // Special-case clean single-section render when filtering specifically to a spouse's side (in-laws),
  // so the spouse sits naturally under their own parents in one unified section.
  if (filterKey && filterKey.startsWith('group:inlaws:')) {
    const targetSpouseId = Number(filterKey.slice('group:inlaws:'.length));
    const match = inLawSides.find((s) => s.spouseId === targetSpouseId);
    if (match) {
      const combinedSet = new Set<number>([match.spouseId, ...match.inLawIds]);
      const blocked = new Set<number>([selfId, ...selfParents, ...selfSiblings]);
      const entries = buildEntriesForSideSet(combinedSet, blocked, match.spouseId);
      return entries.length > 0
        ? [{ id: `section-inlaws-${match.spouseId}`, title: match.label, entries }]
        : [];
    }
  }

  const sections: FamilyListSection[] = [];

  // 5. Build Parents' Sides (Father's side, Mother's side — or compact "Parents" if neither side has
  //    any ancestors, siblings, or side-only children yet)
  const hasAnyExtendedParentBranch = parentSides.some(({ sideSet }) => sideSet.size > 1);

  if (selfParents.length === 2 && !hasAnyExtendedParentBranch) {
    const [p1, p2] = selfParents;
    placed.add(p1);
    placed.add(p2);
    sections.push({
      id: 'section-parents',
      title: 'Parents',
      entries: [makeEntry(p1, [], p2)],
    });
  } else {
    for (const { parentId, label, sideSet, blocked } of parentSides) {
      if (!nodeById.has(parentId) || sideSet.size === 0) continue;
      const entries = buildEntriesForSideSet(sideSet, blocked, parentId);
      if (entries.length === 0) continue;
      sections.push({
        id: `section-side-${parentId}`,
        title: label,
        entries,
      });
    }
  }

  // 6. Grandparents added directly under You (without linking to Father or Mother)
  const unlinkedSelfGrandparents = sortIds(directGrandparentsOf.get(selfId) || []).filter(
    (id) => !placed.has(id),
  );
  if (unlinkedSelfGrandparents.length > 0) {
    const gpSideIds = new Set<number>();
    const gpBlocked = new Set<number>([...coreHouseholdBoundary, ...selfParents]);
    for (const gpId of unlinkedSelfGrandparents) {
      for (const id of collectSideMembers(gpId, gpBlocked, placed)) {
        gpSideIds.add(id);
      }
    }
    const gpEntries = buildEntriesForSideSet(gpSideIds, gpBlocked);
    if (gpEntries.length > 0) {
      sections.push({
        id: 'section-unlinked-grandparents',
        title: 'Grandparents (side not specified)',
        description: 'Added directly to you. Edit a grandparent to link them to your father or mother.',
        entries: gpEntries,
      });
    }
  }

  // 7. You & Your Immediate Family
  const immediateBlocked = new Set<number>([...selfParents]);
  for (const spId of selfSpouses) {
    for (const p of parentsOf.get(spId) || []) immediateBlocked.add(p);
    for (const gp of directGrandparentsOf.get(spId) || []) immediateBlocked.add(gp);
    for (const sib of explicitSiblingsOf.get(spId) || []) immediateBlocked.add(sib);
  }

  const immediateEntries: FamilyListOutlineEntry[] = [];
  const selfEntry = buildDescendingSubtree(selfId, null, immediateBlocked, {
    allowCouplePairing: true,
  });
  if (selfEntry) immediateEntries.push(selfEntry);

  for (const sibId of selfSiblings) {
    if (placed.has(sibId)) continue;
    const sibEntry = buildDescendingSubtree(sibId, null, immediateBlocked, {
      allowCouplePairing: true,
    });
    if (sibEntry) immediateEntries.push(sibEntry);
  }

  if (immediateEntries.length > 0) {
    sections.push({
      id: 'section-immediate',
      title: 'You & Your Immediate Family',
      entries: immediateEntries,
    });
  }

  // 8. Spouse's side / In-laws
  for (const { spouseId, label, inLawIds, blocked } of inLawSides) {
    const unplacedInLawIds = new Set<number>(
      Array.from(inLawIds).filter((id) => !placed.has(id)),
    );
    if (unplacedInLawIds.size === 0) continue;
    const inLawEntries = buildEntriesForSideSet(unplacedInLawIds, blocked);
    if (inLawEntries.length > 0) {
      sections.push({
        id: `section-inlaws-${spouseId}`,
        title: label,
        entries: inLawEntries,
      });
    }
  }

  // 9. Any remaining unplaced nodes (extended relatives / disconnected records) — guarantee zero missing people
  const remainingIds = sortIds(nodeById.keys()).filter((id) => !placed.has(id));
  if (remainingIds.length > 0) {
    const remainingSet = new Set<number>(remainingIds);
    const remainingEntries = buildEntriesForSideSet(remainingSet, new Set<number>());
    if (remainingEntries.length > 0) {
      sections.push({
        id: 'section-extended',
        title: 'Extended & Other Relatives',
        entries: remainingEntries,
      });
    }
  }

  if (!filterKey || filterKey === 'own') {
    return sections;
  }

  const activeOption = getFamilyTreeFilterOptions(tree).find((o) => o.key === filterKey);
  if (!activeOption) {
    return sections;
  }

  return pruneListSectionsByPersonIds(
    sections,
    activeOption.memberIds,
    filterKey.startsWith('group:side:') ? activeOption.label : undefined,
  );
}

function nodeMatchesQuery(node: FamilyTreeNode, q: string): boolean {
  const hay = `${node.firstName} ${node.lastName} ${node.otherNames || ''} ${getDisplayRelationshipLabel(node)} ${node.placeOfOrigin || ''}`.toLowerCase();
  return hay.includes(q);
}

/**
 * Filters built sections by search query while preserving ancestor context above matching descendants.
 */
export function filterFamilyTreeListSections(
  sections: FamilyListSection[],
  rawQuery: string,
): FamilyListSection[] {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return sections;

  const filterEntry = (entry: FamilyListOutlineEntry): FamilyListOutlineEntry | null => {
    const filteredChildren = entry.children
      .map(filterEntry)
      .filter((c): c is FamilyListOutlineEntry => c !== null);

    const selfMatched =
      nodeMatchesQuery(entry.primaryNode, q) ||
      (entry.secondaryNode ? nodeMatchesQuery(entry.secondaryNode, q) : false);

    if (selfMatched || filteredChildren.length > 0) {
      return {
        ...entry,
        children: filteredChildren,
      };
    }
    return null;
  };

  return sections
    .map((section) => {
      const sectionTitleMatched = section.title.toLowerCase().includes(q);
      const entries = sectionTitleMatched
        ? section.entries
        : section.entries
            .map(filterEntry)
            .filter((e): e is FamilyListOutlineEntry => e !== null);
      return { ...section, entries };
    })
    .filter((section) => section.entries.length > 0);
}
