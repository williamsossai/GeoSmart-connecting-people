import type {
  FamilyTreeGraph,
  FamilyTreeNode,
  OwnedBranchContribution,
  RelationshipType,
  SharedBranchMemberRecord,
  SharedBranchNodeMeta,
  SharedBranchSummary,
} from '../types.ts';
import {
  getDisplayRelationshipLabel,
  getGenerationTitle,
  getReciprocalRelationshipType,
  getRelationshipGenerationDelta,
  getRelationshipLabel,
  resolveKinshipForChain,
} from './family-relationships.ts';

export interface SharedBranchViewerContext {
  uid: string;
  firstName: string;
  lastName: string;
  gender?: string | null;
  avatarUrl?: string | null;
  placeOfOrigin?: string | null;
}

export interface SharedBranchMemberViewInfo {
  displayLabel: string;
  ownerPerspectiveLabel: string;
  contextLabel: string;
  isViewer: boolean;
  generation: number;
}

export interface PerspectiveSharedBranchResult {
  tree: FamilyTreeGraph;
  perspectiveMode: 'viewer' | 'owner';
  viewerFoundInBranch: boolean;
  memberInfoById: Map<string, SharedBranchMemberViewInfo>;
  nodeByMemberId: Map<string, FamilyTreeNode>;
}

interface InternalGraphPerson {
  graphId: number;
  isOwnerNode: boolean;
  member: SharedBranchMemberRecord | null;
  firstName: string;
  lastName: string;
  gender: string;
  isLiving: boolean;
  birthDate: string | null;
  deathDate: string | null;
  linkedUid: string | null;
  avatarUrl: string | null;
  originPlaceName: string;
  originPlaceCountry: string;
  notes: string;
  relationshipConfidence: 'confirmed' | 'unconfirmed';
  ownerRelLabel: string;
}

interface DirectedEdge {
  to: number;
  relType: RelationshipType;
}

const KNOWN_REL_TYPES: ReadonlySet<string> = new Set([
  'parent',
  'child',
  'spouse',
  'sibling',
  'grandparent',
  'grandchild',
  'relative',
  'other',
]);

function normalizeRelType(value: string | undefined | null): RelationshipType {
  if (value && KNOWN_REL_TYPES.has(value)) {
    return value as RelationshipType;
  }
  return 'relative';
}

function splitDisplayName(fullName: string): { firstName: string; lastName: string } {
  const cleaned = (fullName || '').trim();
  if (!cleaned) return { firstName: 'Family', lastName: 'Member' };
  const parts = cleaned.split(/\s+/);
  return {
    firstName: parts[0] || 'Family',
    lastName: parts.slice(1).join(' '),
  };
}

function formatPlaceOfOrigin(name: string, country: string): string | null {
  const n = (name || '').trim();
  const c = (country || '').trim();
  if (n && c) return `${n}, ${c}`;
  return n || c || null;
}

function stableSharedPersonId(branchKey: string, suffix: string, usedIds: Set<number>): number {
  const input = `${branchKey}::${suffix}`;
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  // Keep deterministic positive IDs in a high range (700_000_000 .. 1_699_999_999)
  // so they never collide with owner numeric personIds.
  let candidate = 700_000_000 + ((hash >>> 0) % 900_000_000);
  while (usedIds.has(candidate)) {
    candidate += 1;
  }
  usedIds.add(candidate);
  return candidate;
}

function recomputeGenerationsAndSummary(
  selfNode: FamilyTreeNode,
  nodes: FamilyTreeNode[],
): Pick<FamilyTreeGraph, 'generations' | 'summary'> {
  const generations: Record<number, FamilyTreeNode[]> = {};
  for (const node of nodes) {
    const gen = Number.isFinite(node.generation) ? node.generation : 0;
    if (!generations[gen]) generations[gen] = [];
    generations[gen].push(node);
  }
  const placesMap = new Map<string, { name: string; country: string }>();
  const addPlace = (label?: string | null) => {
    const raw = (label || '').trim();
    if (!raw) return;
    const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
    const name = parts[0] || raw;
    const country = parts.length > 1 ? parts.slice(1).join(', ') : '';
    const key = `${name.toLowerCase()}::${country.toLowerCase()}`;
    if (!placesMap.has(key)) {
      placesMap.set(key, { name, country });
    }
  };
  addPlace(selfNode.placeOfOrigin);
  for (const node of nodes) {
    addPlace(node.placeOfOrigin);
  }
  const placesList = Array.from(placesMap.values());
  const nonSelfNodes = nodes.filter((n) => !n.isSelf);
  return {
    generations,
    summary: {
      totalMembers: nonSelfNodes.length,
      generationsCount: Object.keys(generations).length,
      membersWithAccounts: nonSelfNodes.filter((n) => n.hasAccount).length,
      placesCount: placesList.length,
      placesList,
    },
  };
}

function addBidirectionalEdge(
  adjacency: Map<number, DirectedEdge[]>,
  fromId: number,
  toId: number,
  relFromTo: RelationshipType,
): void {
  if (fromId === toId) return;
  const pushIfNew = (src: number, dst: number, relType: RelationshipType) => {
    let list = adjacency.get(src);
    if (!list) {
      list = [];
      adjacency.set(src, list);
    }
    if (!list.some((e) => e.to === dst && e.relType === relType)) {
      list.push({ to: dst, relType });
    }
  };
  pushIfNew(fromId, toId, relFromTo);
  pushIfNew(toId, fromId, getReciprocalRelationshipType(relFromTo));
}

/**
 * Reconstructs a shared family branch as a connected graph from the viewer's
 * perspective (preserving exact kinship symmetry without duplicating records).
 *
 * Example:
 * - Williams owns a branch containing his Father, Mother, Sister, and Son (Samson).
 * - When Samson views Williams's branch:
 *   - Samson is placed at Generation 0 ("You").
 *   - Williams is at Generation +1 ("Father").
 *   - Williams's parents are at Generation +2 ("Grandfather" / "Grandmother").
 *   - Williams's sister is at Generation +1 ("Aunt").
 *   - Williams's other children are at Generation 0 ("Brother" / "Sister").
 * - If the viewer is not linked into the branch graph yet and has no confirmed link
 *   to the branch owner, falls back to owner perspective with explicit labels like
 *   "Sister of Williams" so owner-relative labels are never presented as the viewer's own.
 */
export function buildPerspectiveSharedBranchTree(
  branch: SharedBranchSummary,
  viewer: SharedBranchViewerContext,
  ownTree?: FamilyTreeGraph | null,
): PerspectiveSharedBranchResult {
  const ownerNameParts = splitDisplayName(branch.ownerName);
  const ownerFirstName = ownerNameParts.firstName;
  const ownerNodeInOwnTree = ownTree?.nodes.find(
    (n) => !n.isSelf && n.linkedUid && n.linkedUid === branch.ownerUid,
  );
  const ownerGender =
    (branch.ownerGender && branch.ownerGender !== 'unspecified' ? branch.ownerGender : null) ||
    ownerNodeInOwnTree?.gender ||
    'unspecified';
  const ownerAvatarUrl = branch.ownerAvatarUrl || ownerNodeInOwnTree?.avatarUrl || null;
  const ownerPlaceOfOrigin = ownerNodeInOwnTree?.placeOfOrigin || null;

  // Map every person in the shared branch onto a graphId:
  //   0 = branch owner (e.g., Williams)
  //   sourceMemberNumericId (or numericId) = each SharedBranchMemberRecord
  const people = new Map<number, InternalGraphPerson>();
  people.set(0, {
    graphId: 0,
    isOwnerNode: true,
    member: null,
    firstName: ownerNameParts.firstName,
    lastName: ownerNameParts.lastName,
    gender: ownerGender,
    isLiving: true,
    birthDate: null,
    deathDate: null,
    linkedUid: branch.ownerUid,
    avatarUrl: ownerAvatarUrl,
    originPlaceName: ownerPlaceOfOrigin ? ownerPlaceOfOrigin.split(',')[0].trim() : '',
    originPlaceCountry:
      ownerPlaceOfOrigin && ownerPlaceOfOrigin.includes(',')
        ? ownerPlaceOfOrigin.split(',').slice(1).join(',').trim()
        : '',
    notes: '',
    relationshipConfidence: 'confirmed',
    ownerRelLabel: 'Branch Owner',
  });

  const ownNodeByLinkedUid = new Map<string, FamilyTreeNode>();
  if (ownTree?.nodes) {
    for (const n of ownTree.nodes) {
      if (!n.isSelf && n.linkedUid) {
        ownNodeByLinkedUid.set(n.linkedUid, n);
      }
    }
  }

  const graphIdByMemberId = new Map<string, number>();
  let fallbackGraphId = 900_000;
  for (const m of branch.members) {
    const rawKey = m.sourceMemberNumericId > 0 ? m.sourceMemberNumericId : m.numericId;
    const graphId = rawKey > 0 && !people.has(rawKey) ? rawKey : ++fallbackGraphId;
    graphIdByMemberId.set(m.id, graphId);
    const ownMatchedNode = m.linkedUid ? ownNodeByLinkedUid.get(m.linkedUid) : undefined;
    const resolvedGender =
      (m.gender && m.gender !== 'unspecified' ? m.gender : null) ||
      (m.linkedUid && m.linkedUid === viewer.uid && viewer.gender && viewer.gender !== 'unspecified'
        ? viewer.gender
        : null) ||
      (ownMatchedNode?.gender && ownMatchedNode.gender !== 'unspecified'
        ? ownMatchedNode.gender
        : null) ||
      'unspecified';
    const ownerRelLabel = getDisplayRelationshipLabel({
      relationshipType: m.relationshipType,
      gender: resolvedGender,
    });
    people.set(graphId, {
      graphId,
      isOwnerNode: false,
      member: m,
      firstName: m.firstName,
      lastName: m.lastName,
      gender: resolvedGender,
      isLiving: m.isLiving !== false,
      birthDate: m.birthDate || null,
      deathDate: m.deathDate || null,
      linkedUid: m.linkedUid || null,
      avatarUrl: ownMatchedNode?.avatarUrl || null,
      originPlaceName: m.originPlaceName || '',
      originPlaceCountry: m.originPlaceCountry || '',
      notes: m.notes || '',
      relationshipConfidence: m.relationshipConfidence === 'unconfirmed' ? 'unconfirmed' : 'confirmed',
      ownerRelLabel,
    });
  }

  // Build bidirectional graph edges from every member's structural anchor (and co-anchor)
  const adjacency = new Map<number, DirectedEdge[]>();
  for (const person of people.values()) {
    const m = person.member;
    if (!m) continue;
    const anchorCandidate = m.anchorPersonNumericId || 0;
    const hasValidAnchor = anchorCandidate > 0 && people.has(anchorCandidate) && anchorCandidate !== person.graphId;
    const anchorId = hasValidAnchor ? anchorCandidate : 0;
    const edgeRel = hasValidAnchor
      ? normalizeRelType(m.anchorRelationshipType || m.relationshipType)
      : normalizeRelType(m.relationshipType);
    addBidirectionalEdge(adjacency, anchorId, person.graphId, edgeRel);

    const coAnchorCandidate = m.coAnchorPersonNumericId || 0;
    if (
      edgeRel === 'child' &&
      coAnchorCandidate !== anchorId &&
      coAnchorCandidate !== person.graphId &&
      ((coAnchorCandidate > 0 && people.has(coAnchorCandidate)) ||
        (coAnchorCandidate === -1 && anchorId !== 0))
    ) {
      const resolvedCoAnchor = coAnchorCandidate === -1 ? 0 : coAnchorCandidate;
      addBidirectionalEdge(adjacency, resolvedCoAnchor, person.graphId, 'child');
      addBidirectionalEdge(adjacency, anchorId, resolvedCoAnchor, 'spouse');
    }
  }

  // Compute accurate owner-perspective kinship labels via BFS from node 0 (branch owner)
  const ownerChainByGraphId = new Map<number, RelationshipType[]>();
  ownerChainByGraphId.set(0, []);
  const ownerQueue: number[] = [0];
  while (ownerQueue.length > 0) {
    const cur = ownerQueue.shift()!;
    const curChain = ownerChainByGraphId.get(cur) || [];
    for (const edge of adjacency.get(cur) || []) {
      if (!ownerChainByGraphId.has(edge.to)) {
        ownerChainByGraphId.set(edge.to, [...curChain, edge.relType]);
        ownerQueue.push(edge.to);
      }
    }
  }
  for (const person of people.values()) {
    if (person.isOwnerNode) {
      person.ownerRelLabel = 'Branch Owner';
      continue;
    }
    const chain = ownerChainByGraphId.get(person.graphId);
    if (chain && chain.length > 0) {
      person.ownerRelLabel = resolveKinshipForChain(chain, person.gender).displayLabel;
    }
  }

  // Locate the viewer in the shared branch graph:
  // 1. Branch owner viewing their own branch
  // 2. Member whose linkedUid === viewer.uid
  // 3. Member matching branch.viewerMemberNumericId (from accepted family invitation)
  // 4. Virtual link via ownerNodeInOwnTree (viewer has confirmed link to branch owner in ownTree)
  let rootGraphId: number | null = null;
  let viewerFoundInBranch = false;
  let perspectiveMode: 'viewer' | 'owner' = 'owner';

  if (branch.ownerUid === viewer.uid) {
    rootGraphId = 0;
    viewerFoundInBranch = true;
    perspectiveMode = 'viewer';
  } else {
    for (const person of people.values()) {
      if (!person.isOwnerNode && person.linkedUid && person.linkedUid === viewer.uid) {
        rootGraphId = person.graphId;
        viewerFoundInBranch = true;
        perspectiveMode = 'viewer';
        break;
      }
    }
    if (rootGraphId === null && branch.viewerMemberNumericId && branch.viewerMemberNumericId > 0) {
      if (people.has(branch.viewerMemberNumericId)) {
        rootGraphId = branch.viewerMemberNumericId;
        viewerFoundInBranch = true;
        perspectiveMode = 'viewer';
      }
    }
    if (rootGraphId === null && ownerNodeInOwnTree) {
      // Viewer isn't yet synced as a node inside the shared branch, but viewer has
      // a confirmed relationship to the branch owner in their own tree (e.g., Father).
      const virtualViewerId = -100;
      const viewerToOwnerRel = normalizeRelType(
        ownerNodeInOwnTree.anchorPersonNumericId
          ? ownerNodeInOwnTree.anchorRelationshipType || ownerNodeInOwnTree.relationshipType
          : ownerNodeInOwnTree.relationshipType,
      );
      people.set(virtualViewerId, {
        graphId: virtualViewerId,
        isOwnerNode: false,
        member: null,
        firstName: viewer.firstName || 'You',
        lastName: viewer.lastName || '',
        gender: viewer.gender || 'unspecified',
        isLiving: true,
        birthDate: null,
        deathDate: null,
        linkedUid: viewer.uid,
        avatarUrl: viewer.avatarUrl || null,
        originPlaceName: viewer.placeOfOrigin ? viewer.placeOfOrigin.split(',')[0].trim() : '',
        originPlaceCountry:
          viewer.placeOfOrigin && viewer.placeOfOrigin.includes(',')
            ? viewer.placeOfOrigin.split(',').slice(1).join(',').trim()
            : '',
        notes: '',
        relationshipConfidence: 'confirmed',
        ownerRelLabel: getRelationshipLabel(
          getReciprocalRelationshipType(viewerToOwnerRel),
          viewer.gender,
        ),
      });
      addBidirectionalEdge(adjacency, virtualViewerId, 0, viewerToOwnerRel);
      rootGraphId = virtualViewerId;
      viewerFoundInBranch = true;
      perspectiveMode = 'viewer';
    }
  }

  if (rootGraphId === null) {
    rootGraphId = 0;
    perspectiveMode = 'owner';
  }

  // BFS from rootGraphId to derive perspective-accurate shortest kinship chains and tree anchors
  interface BfsVisit {
    chain: RelationshipType[];
    parentGraphId: number | null;
    edgeFromParent: RelationshipType | null;
  }
  const visits = new Map<number, BfsVisit>();
  visits.set(rootGraphId, { chain: [], parentGraphId: null, edgeFromParent: null });
  const queue: number[] = [rootGraphId];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const currentVisit = visits.get(currentId)!;
    // Prefer direct structural edges (parent/child/spouse/sibling) before generic 'relative'/'other'
    const edges = [...(adjacency.get(currentId) || [])].sort((a, b) => {
      const rank = (r: RelationshipType) =>
        r === 'parent' || r === 'child' || r === 'spouse' || r === 'sibling'
          ? 0
          : r === 'grandparent' || r === 'grandchild'
          ? 1
          : 2;
      return rank(a.relType) - rank(b.relType);
    });
    for (const edge of edges) {
      if (!visits.has(edge.to)) {
        visits.set(edge.to, {
          chain: [...currentVisit.chain, edge.relType],
          parentGraphId: currentId,
          edgeFromParent: edge.relType,
        });
        queue.push(edge.to);
      }
    }
  }

  // Assign deterministic non-colliding personIds for canvas rendering
  const usedIds = new Set<number>([0]);
  const personIdByGraphId = new Map<number, number>();
  personIdByGraphId.set(rootGraphId, 0);
  for (const person of people.values()) {
    if (person.graphId === rootGraphId) continue;
    const suffix = person.isOwnerNode
      ? `owner_${branch.ownerUid}`
      : person.member?.id || `g_${person.graphId}`;
    personIdByGraphId.set(person.graphId, stableSharedPersonId(branch.branchKey, suffix, usedIds));
  }

  const rootPerson = people.get(rootGraphId)!;
  const selfNode: FamilyTreeNode = {
    personId: 0,
    userId: perspectiveMode === 'viewer' ? 1 : null,
    firstName: perspectiveMode === 'viewer' ? viewer.firstName || rootPerson.firstName : rootPerson.firstName,
    lastName: perspectiveMode === 'viewer' ? viewer.lastName || rootPerson.lastName : rootPerson.lastName,
    gender: (perspectiveMode === 'viewer' ? viewer.gender : rootPerson.gender) || 'unspecified',
    isLiving: true,
    relationshipType: 'self',
    displayRelationshipLabel: perspectiveMode === 'viewer' ? 'You' : `${ownerFirstName} (Owner)`,
    generation: 0,
    generationLabel: getGenerationTitle(0),
    isSelf: true,
    hasAccount: true,
    avatarUrl: perspectiveMode === 'viewer' ? viewer.avatarUrl || rootPerson.avatarUrl : rootPerson.avatarUrl,
    linkedUid: perspectiveMode === 'viewer' ? viewer.uid : branch.ownerUid,
    placeOfOrigin:
      perspectiveMode === 'viewer'
        ? viewer.placeOfOrigin || formatPlaceOfOrigin(rootPerson.originPlaceName, rootPerson.originPlaceCountry)
        : formatPlaceOfOrigin(rootPerson.originPlaceName, rootPerson.originPlaceCountry),
    visibility: 'shared',
    sharedBranchMeta: {
      branchKey: branch.branchKey,
      ownerUid: branch.ownerUid,
      ownerName: branch.ownerName,
      branchLabel: branch.branchLabel,
      myPermission: branch.myPermission,
      permissionId: branch.permissionId,
      memberId: rootPerson.member?.id || null,
      sourceMemberNumericId: rootPerson.member?.sourceMemberNumericId,
      sourceMemberId: rootPerson.member?.sourceMemberId || '',
      createdByUid: rootPerson.member?.createdByUid || '',
      isBranchOwnerNode: rootPerson.isOwnerNode,
      ownerPerspectiveLabel: rootPerson.ownerRelLabel,
      structuralContextLabel:
        perspectiveMode === 'viewer'
          ? rootPerson.isOwnerNode
            ? 'Branch owner'
            : `${rootPerson.ownerRelLabel} of ${ownerFirstName}`
          : 'Branch owner',
      perspectiveMode,
    },
  };

  const nodes: FamilyTreeNode[] = [selfNode];
  const memberInfoById = new Map<string, SharedBranchMemberViewInfo>();
  const nodeByMemberId = new Map<string, FamilyTreeNode>();

  if (rootPerson.member) {
    memberInfoById.set(rootPerson.member.id, {
      displayLabel: 'You',
      ownerPerspectiveLabel: rootPerson.ownerRelLabel,
      contextLabel: `${rootPerson.ownerRelLabel} of ${ownerFirstName}`,
      isViewer: true,
      generation: 0,
    });
    nodeByMemberId.set(rootPerson.member.id, selfNode);
  }

  for (const person of people.values()) {
    if (person.graphId === rootGraphId) continue;
    const visit = visits.get(person.graphId);
    const chain = visit?.chain || [];
    const personId = personIdByGraphId.get(person.graphId)!;

    let displayLabel: string;
    let canonicalRelationship: RelationshipType;
    let generation: number;
    let isExtended: boolean;

    if (chain.length > 0) {
      const resolved = resolveKinshipForChain(chain, person.gender);
      generation = resolved.generation;
      canonicalRelationship = resolved.canonicalRelationship;
      isExtended = resolved.isExtended;
      displayLabel =
        perspectiveMode === 'viewer'
          ? resolved.displayLabel
          : `${resolved.displayLabel} of ${ownerFirstName}`;
    } else {
      generation = 0;
      canonicalRelationship = 'relative';
      isExtended = true;
      displayLabel =
        perspectiveMode === 'viewer'
          ? `${person.ownerRelLabel} of ${ownerFirstName}`
          : `${person.ownerRelLabel} of ${ownerFirstName}`;
    }

    const parentGraphId = visit?.parentGraphId ?? null;
    const parentPersonId =
      parentGraphId !== null ? personIdByGraphId.get(parentGraphId) ?? 0 : 0;
    const parentPerson = parentGraphId !== null ? people.get(parentGraphId) || null : null;
    const edgeRel = visit?.edgeFromParent || canonicalRelationship;

    // Detect second parent (co-anchor) when edgeRel === 'child' and another parent node
    // in this graph also has a 'child' edge to this person.
    let coAnchorPersonNumericId = 0;
    if (edgeRel === 'child' && parentGraphId !== null) {
      const personEdges = adjacency.get(person.graphId) || [];
      for (const pe of personEdges) {
        if (pe.relType === 'parent' && pe.to !== parentGraphId && visits.has(pe.to)) {
          const otherPid = personIdByGraphId.get(pe.to);
          if (otherPid !== undefined) {
            coAnchorPersonNumericId = otherPid === 0 ? -1 : otherPid;
            break;
          }
        }
      }
    }

    const structuralContextLabel = person.isOwnerNode
      ? `Branch owner · ${branch.branchLabel}`
      : `${person.ownerRelLabel} of ${ownerFirstName}`;

    const sharedBranchMeta: SharedBranchNodeMeta = {
      branchKey: branch.branchKey,
      ownerUid: branch.ownerUid,
      ownerName: branch.ownerName,
      branchLabel: branch.branchLabel,
      myPermission: branch.myPermission,
      permissionId: branch.permissionId,
      memberId: person.member?.id || null,
      sourceMemberNumericId: person.member?.sourceMemberNumericId,
      sourceMemberId: person.member?.sourceMemberId || '',
      createdByUid: person.member?.createdByUid || '',
      isBranchOwnerNode: person.isOwnerNode,
      ownerPerspectiveLabel: person.ownerRelLabel,
      structuralContextLabel,
      perspectiveMode,
    };

    const node: FamilyTreeNode = {
      personId,
      userId: person.linkedUid ? 1 : null,
      firstName: person.firstName,
      lastName: person.lastName,
      gender: person.gender,
      isLiving: person.isLiving,
      birthDate: person.birthDate,
      deathDate: person.deathDate,
      relationshipType: canonicalRelationship,
      relationshipConfidence: person.relationshipConfidence,
      displayRelationshipLabel: displayLabel,
      anchorPersonNumericId: parentPersonId,
      anchorRelationshipType: edgeRel,
      coAnchorPersonNumericId,
      anchorName:
        parentPerson && parentGraphId !== rootGraphId
          ? `${parentPerson.firstName} ${parentPerson.lastName}`.trim()
          : null,
      generation,
      generationLabel: isExtended ? 'Extended Family' : getGenerationTitle(generation),
      isExtended,
      isSelf: false,
      hasAccount: Boolean(person.linkedUid),
      avatarUrl: person.avatarUrl,
      notes: !person.isLiving ? person.notes || null : null,
      linkedUid: person.linkedUid,
      placeOfOrigin: !person.isLiving
        ? formatPlaceOfOrigin(person.originPlaceName, person.originPlaceCountry)
        : person.isOwnerNode
        ? ownerPlaceOfOrigin
        : null,
      visibility: 'shared',
      sharedBranchMeta,
    };

    nodes.push(node);

    if (person.member) {
      memberInfoById.set(person.member.id, {
        displayLabel,
        ownerPerspectiveLabel: person.ownerRelLabel,
        contextLabel: structuralContextLabel,
        isViewer: false,
        generation,
      });
      nodeByMemberId.set(person.member.id, node);
    }
  }

  const { generations, summary } = recomputeGenerationsAndSummary(selfNode, nodes);

  return {
    tree: {
      self: selfNode,
      nodes,
      generations,
      summary,
    },
    perspectiveMode,
    viewerFoundInBranch,
    memberInfoById,
    nodeByMemberId,
  };
}

/**
 * Merges the viewer's own family tree with connected shared branches in memory
 * (read-only view overlay — zero Firestore duplication, zero reciprocal duplicate
 * relationships, and instantly reflects permission revocations).
 */
export function buildConnectedFamilyTree(
  ownTree: FamilyTreeGraph,
  sharedBranches: SharedBranchSummary[],
  viewerUid: string,
): {
  tree: FamilyTreeGraph;
  addedSharedCount: number;
  connectedBranchKeys: string[];
} {
  if (!sharedBranches.length) {
    return { tree: ownTree, addedSharedCount: 0, connectedBranchKeys: [] };
  }

  const viewer: SharedBranchViewerContext = {
    uid: viewerUid,
    firstName: ownTree.self.firstName,
    lastName: ownTree.self.lastName,
    gender: ownTree.self.gender,
    avatarUrl: ownTree.self.avatarUrl,
    placeOfOrigin: ownTree.self.placeOfOrigin,
  };

  const mergedNodes: FamilyTreeNode[] = ownTree.nodes.map((n) => ({ ...n }));
  const usedPersonIds = new Set<number>(mergedNodes.map((n) => n.personId));
  const existingByLinkedUid = new Map<string, FamilyTreeNode>();
  for (const n of mergedNodes) {
    if (n.linkedUid) {
      existingByLinkedUid.set(n.linkedUid, n);
    }
  }

  let addedSharedCount = 0;
  const connectedBranchKeys: string[] = [];

  for (const branch of sharedBranches) {
    if (branch.ownerUid === viewerUid) continue;
    const perspective = buildPerspectiveSharedBranchTree(branch, viewer, ownTree);
    // Only merge shared branches where the viewer is actually anchored into the
    // kinship graph (prevents floating unrelated trees from colliding with ownTree).
    if (perspective.perspectiveMode !== 'viewer' || !perspective.viewerFoundInBranch) {
      continue;
    }

    // Build remapping from shared-branch perspective personIds -> merged personIds
    const idRemap = new Map<number, number>();
    idRemap.set(0, 0);

    for (const sNode of perspective.tree.nodes) {
      if (sNode.isSelf) {
        idRemap.set(sNode.personId, 0);
        continue;
      }
      if (sNode.linkedUid && existingByLinkedUid.has(sNode.linkedUid)) {
        const existing = existingByLinkedUid.get(sNode.linkedUid)!;
        idRemap.set(sNode.personId, existing.personId);
      } else {
        let nextId = sNode.personId;
        while (usedPersonIds.has(nextId)) {
          nextId += 1;
        }
        usedPersonIds.add(nextId);
        idRemap.set(sNode.personId, nextId);
      }
    }

    let branchAddedAny = false;
    for (const sNode of perspective.tree.nodes) {
      if (sNode.isSelf) continue;
      if (sNode.linkedUid && existingByLinkedUid.has(sNode.linkedUid)) {
        // Already present in the viewer's tree (e.g., Williams is already in Samson's tree as Father)
        continue;
      }

      const mappedPersonId = idRemap.get(sNode.personId)!;
      const mappedAnchorId =
        sNode.anchorPersonNumericId !== undefined && sNode.anchorPersonNumericId !== null
          ? idRemap.get(sNode.anchorPersonNumericId) ?? 0
          : 0;
      const mappedCoAnchorId =
        sNode.coAnchorPersonNumericId && sNode.coAnchorPersonNumericId > 0
          ? idRemap.get(sNode.coAnchorPersonNumericId) ?? 0
          : sNode.coAnchorPersonNumericId === -1
          ? -1
          : 0;

      const overlaidNode: FamilyTreeNode = {
        ...sNode,
        personId: mappedPersonId,
        anchorPersonNumericId: mappedAnchorId,
        coAnchorPersonNumericId: mappedCoAnchorId,
      };
      mergedNodes.push(overlaidNode);
      if (overlaidNode.linkedUid) {
        existingByLinkedUid.set(overlaidNode.linkedUid, overlaidNode);
      }
      addedSharedCount += 1;
      branchAddedAny = true;
    }

    if (branchAddedAny) {
      connectedBranchKeys.push(branch.branchKey);
    }
  }

  if (addedSharedCount === 0) {
    return { tree: ownTree, addedSharedCount: 0, connectedBranchKeys: [] };
  }

  const { generations, summary } = recomputeGenerationsAndSummary(ownTree.self, mergedNodes);
  return {
    tree: {
      self: ownTree.self,
      nodes: mergedNodes,
      generations,
      summary,
    },
    addedSharedCount,
    connectedBranchKeys,
  };
}

/**
 * Merges contributor-added members (`bm_*` docs in the owner's own sharedBranches)
 * directly into the owner's FamilyTreeGraph so the branch owner immediately sees
 * relatives added by family members with Add or Edit permission.
 */
export function mergeOwnedContributionsIntoTree(
  baseTree: FamilyTreeGraph,
  contributions: OwnedBranchContribution[],
  ownerUid: string,
  ownerName: string,
): { tree: FamilyTreeGraph; nodeByContributionKey: Map<string, FamilyTreeNode> } {
  const nodeByContributionKey = new Map<string, FamilyTreeNode>();
  if (contributions.length === 0) {
    return { tree: baseTree, nodeByContributionKey };
  }

  const usedPersonIds = new Set<number>([0]);
  const nodeByPersonId = new Map<number, FamilyTreeNode>();
  nodeByPersonId.set(0, baseTree.self);
  for (const n of baseTree.nodes) {
    usedPersonIds.add(n.personId);
    nodeByPersonId.set(n.personId, n);
  }

  // Pre-assign deterministic personIds for every contribution so chained anchors resolve
  const contribKey = (c: OwnedBranchContribution) => `${c.branchKey}::${c.member.id}`;
  const assignedIdByKey = new Map<string, number>();
  const assignedIdByNumeric = new Map<number, number>();
  for (const c of contributions) {
    const key = contribKey(c);
    const assigned = stableSharedPersonId(c.branchKey, `contrib_${c.member.id}`, usedPersonIds);
    assignedIdByKey.set(key, assigned);
    if (c.member.numericId > 0) {
      assignedIdByNumeric.set(c.member.numericId, assigned);
    }
  }

  const mergedNodes: FamilyTreeNode[] = [...baseTree.nodes];

  // Resolve generations iteratively (up to 4 passes handles chained additions like spouse -> child)
  const pending = [...contributions];
  const addedNodesByKey = new Map<string, FamilyTreeNode>();

  for (let pass = 0; pass < 4 && pending.length > 0; pass++) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const c = pending[i];
      const m = c.member;
      const key = contribKey(c);
      const rawAnchor = m.anchorPersonNumericId || 0;
      const resolvedAnchorId =
        rawAnchor === 0
          ? 0
          : nodeByPersonId.has(rawAnchor)
            ? rawAnchor
            : assignedIdByNumeric.get(rawAnchor) ?? 0;

      const anchorNode = nodeByPersonId.get(resolvedAnchorId);
      if (!anchorNode && pass < 3) {
        continue;
      }

      const effAnchorId = anchorNode ? resolvedAnchorId : 0;
      const effAnchor = anchorNode || baseTree.self;
      const anchorRel = normalizeRelType(m.anchorRelationshipType || m.relationshipType);
      const delta = getRelationshipGenerationDelta(anchorRel) ?? 0;
      const generation = (effAnchor.generation ?? 0) + delta;

      const relToAnchorLabel = getDisplayRelationshipLabel({
        relationshipType: anchorRel,
        gender: m.gender,
      });
      const anchorDisplayName = effAnchor.isSelf
        ? 'You'
        : `${effAnchor.firstName || ''} ${effAnchor.lastName || ''}`.trim() || 'Relative';
      const displayRelationshipLabel = effAnchor.isSelf
        ? relToAnchorLabel
        : `${relToAnchorLabel} of ${anchorDisplayName}`;

      const personId = assignedIdByKey.get(key)!;
      const node: FamilyTreeNode = {
        personId,
        relationshipId: null,
        firstName: m.firstName || 'Relative',
        lastName: m.lastName || '',
        otherNames: null,
        gender: m.gender || 'unspecified',
        isLiving: m.isLiving !== false,
        birthDate: m.birthDate || null,
        deathDate: m.deathDate || null,
        notes: m.notes || null,
        relationshipType: effAnchor.isSelf ? anchorRel : 'relative',
        relationshipConfidence: m.relationshipConfidence || 'confirmed',
        anchorPersonNumericId: effAnchorId,
        anchorRelationshipType: anchorRel,
        coAnchorPersonNumericId: 0,
        displayRelationshipLabel,
        generation,
        generationLabel: getGenerationTitle(generation),
        isSelf: false,
        hasAccount: Boolean(m.linkedUid),
        linkedUid: m.linkedUid || null,
        placeOfOrigin: formatPlaceOfOrigin(m.originPlaceName, m.originPlaceCountry),
        placesCount: m.originPlaceName || m.originPlaceCountry ? 1 : 0,
        visibility: 'shared',
        sharedBranchMeta: {
          branchKey: c.branchKey,
          ownerUid,
          ownerName,
          branchLabel: c.branchLabel,
          myPermission: 'edit',
          permissionId: '',
          memberId: m.id,
          sourceMemberNumericId: 0,
          sourceMemberId: '',
          createdByUid: m.createdByUid,
          createdByName: m.createdByName || 'Relative',
          isOwnedContribution: true,
          isBranchOwnerNode: false,
          ownerPerspectiveLabel: displayRelationshipLabel,
          structuralContextLabel: `Added by ${m.createdByName || 'a relative'} in ${c.branchLabel}`,
          perspectiveMode: 'owner',
        },
      };

      nodeByPersonId.set(personId, node);
      addedNodesByKey.set(key, node);
      nodeByContributionKey.set(key, node);
      mergedNodes.push(node);
      pending.splice(i, 1);
    }
  }

  const { generations, summary } = recomputeGenerationsAndSummary(baseTree.self, mergedNodes);
  return {
    tree: {
      self: baseTree.self,
      nodes: mergedNodes,
      generations,
      summary,
    },
    nodeByContributionKey,
  };
}
