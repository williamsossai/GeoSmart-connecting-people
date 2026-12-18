import type { FamilyTreeGraph, FamilyTreeNode, RelationshipType } from '../types.ts';

export interface FamilyTreeNudge {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  ctaLabel: string;
  anchorPersonId: number;
  relationshipType: RelationshipType;
  promptHint: string;
}

function getShortName(node: FamilyTreeNode): string {
  const first = (node.firstName || '').trim();
  if (first) return first;
  const last = (node.lastName || '').trim();
  return last || 'your relative';
}

function possessive(name: string): string {
  const clean = name.trim();
  if (!clean) return 'their';
  return clean.endsWith('s') || clean.endsWith('S') ? `${clean}’` : `${clean}’s`;
}

function isAnchoredTo(
  node: FamilyTreeNode,
  targetPersonId: number,
  selfPersonId: number,
): boolean {
  const anchor = node.anchorPersonNumericId ?? 0;
  const coAnchor = node.coAnchorPersonNumericId ?? 0;
  if (targetPersonId === 0 || targetPersonId === selfPersonId) {
    return anchor === 0 || anchor === selfPersonId;
  }
  return anchor === targetPersonId || coAnchor === targetPersonId;
}

/**
 * Generates real, ordered, gentle family-tree growth and balance nudges
 * strictly from the user's actual FamilyTreeGraph.
 */
export function buildFamilyTreeNudges(tree: FamilyTreeGraph | null): FamilyTreeNudge[] {
  if (!tree || !Array.isArray(tree.nodes)) return [];

  const selfId = tree.self?.personId ?? 0;
  const relatives = tree.nodes.filter((n) => !n.isSelf);
  if (relatives.length === 0) return [];

  const nudges: FamilyTreeNudge[] = [];
  const seenIds = new Set<string>();
  const pushUnique = (nudge: FamilyTreeNudge) => {
    if (seenIds.has(nudge.id)) return;
    seenIds.add(nudge.id);
    nudges.push(nudge);
  };

  // Direct parents of Self
  const directParents = relatives.filter(
    (n) =>
      n.relationshipType === 'parent' &&
      (isAnchoredTo(n, 0, selfId) || n.generation === 1),
  );

  // Helper: parents of a specific parent node (grandparents on that side)
  const getParentsOf = (parentNode: FamilyTreeNode): FamilyTreeNode[] =>
    relatives.filter(
      (n) =>
        (n.relationshipType === 'parent' || n.relationshipType === 'grandparent') &&
        isAnchoredTo(n, parentNode.personId, selfId),
    );

  // Also check unanchored generic grandparents (generation >= 2, anchor === 0/self)
  const hasAnyGrandparent = relatives.some(
    (n) => n.relationshipType === 'grandparent' || n.generation >= 2,
  );

  // 1. Family Balance: Other Parent's Side (when one parent has parents added and the other does not)
  if (directParents.length >= 2) {
    const parentStats = directParents.map((p) => ({
      node: p,
      parentCount: getParentsOf(p).length,
    }));
    const started = parentStats.find((s) => s.parentCount > 0);
    const unstarted = parentStats.find((s) => s.parentCount === 0);

    if (started && unstarted) {
      const startedName = getShortName(started.node);
      const otherName = getShortName(unstarted.node);
      pushUnique({
        id: `balance_other_side_${unstarted.node.personId}`,
        eyebrow: 'Family balance · Other side',
        title: `You’ve started ${possessive(startedName)} side — want to add ${possessive(otherName)} parents next?`,
        body: `Growing ${possessive(otherName)} branch brings both sides of your family story together.`,
        ctaLabel: `Add ${possessive(otherName)} parent`,
        anchorPersonId: unstarted.node.personId,
        relationshipType: 'parent',
        promptHint: `Adding ${possessive(otherName)} parent helps balance both sides of your family tree.`,
      });
    }
  }

  // 2. If user has relatives (e.g. spouse/child/sibling) but 0 parents yet
  if (directParents.length === 0) {
    pushUnique({
      id: 'add_first_parent',
      eyebrow: 'Family tree · Roots',
      title: 'Want to add your mother or father next?',
      body: 'Adding your parents anchors your family tree across generations.',
      ctaLabel: 'Add a parent',
      anchorPersonId: 0,
      relationshipType: 'parent',
      promptHint: 'Add a parent to start building your family roots.',
    });
  }

  // 3. If user has exactly 1 parent added, suggest adding the other parent
  if (directParents.length === 1) {
    const onlyParent = directParents[0];
    const onlyName = getShortName(onlyParent);
    pushUnique({
      id: `add_second_parent_${onlyParent.personId}`,
      eyebrow: 'Family balance · Both parents',
      title: `You’ve added ${onlyName} — want to add your other parent?`,
      body: 'Adding both parents lets you grow both sides of your family story.',
      ctaLabel: 'Add other parent',
      anchorPersonId: 0,
      relationshipType: 'parent',
      promptHint: `Add your other parent alongside ${onlyName}.`,
    });
  }

  // 4. Complete a grandparent pair on a side that has only 1 grandparent
  for (const p of directParents) {
    const pParents = getParentsOf(p);
    if (pParents.length === 1) {
      const pName = getShortName(p);
      pushUnique({
        id: `complete_grandparents_${p.personId}`,
        eyebrow: 'Family balance · Grandparents',
        title: `Want to add ${possessive(pName)} other parent?`,
        body: `Completing ${possessive(pName)} branch preserves both grandparents on that side.`,
        ctaLabel: `Add ${possessive(pName)} parent`,
        anchorPersonId: p.personId,
        relationshipType: 'parent',
        promptHint: `Add ${possessive(pName)} other parent.`,
      });
    }
  }

  // 5. If user has parents but no grandparents on any side yet
  if (directParents.length > 0 && !hasAnyGrandparent) {
    const firstParent = directParents[0];
    const pName = getShortName(firstParent);
    pushUnique({
      id: `start_grandparents_${firstParent.personId}`,
      eyebrow: 'Family tree · Grandparents',
      title: `Want to add ${possessive(pName)} parents next?`,
      body: 'Adding grandparents preserves where your family story began.',
      ctaLabel: `Add ${possessive(pName)} parent`,
      anchorPersonId: firstParent.personId,
      relationshipType: 'parent',
      promptHint: `Add a parent of ${pName} to begin your grandparents’ generation.`,
    });
  }

  // 6. Siblings of Self (if none added yet)
  const hasDirectSibling = relatives.some(
    (n) => n.relationshipType === 'sibling' && isAnchoredTo(n, 0, selfId),
  );
  if (!hasDirectSibling) {
    pushUnique({
      id: 'add_first_sibling',
      eyebrow: 'Family tree · Your generation',
      title: 'Do you have a brother or sister to add?',
      body: 'Adding siblings connects your generation and makes family updates richer.',
      ctaLabel: 'Add a sibling',
      anchorPersonId: 0,
      relationshipType: 'sibling',
      promptHint: 'Add a brother or sister to your generation.',
    });
  }

  // 7. Aunts / uncles (siblings of a parent) when tree has parents but no aunts/uncles yet
  const hasAuntOrUncle = relatives.some(
    (n) =>
      /\b(aunt|uncle)\b/i.test(n.displayRelationshipLabel || '') ||
      (n.relationshipType === 'sibling' &&
        directParents.some((p) => isAnchoredTo(n, p.personId, selfId))),
  );
  if (directParents.length > 0 && !hasAuntOrUncle && relatives.length >= 2) {
    const parentTarget = directParents[0];
    const pName = getShortName(parentTarget);
    pushUnique({
      id: `add_parent_sibling_${parentTarget.personId}`,
      eyebrow: 'Family tree · Extended branch',
      title: `Want to add ${possessive(pName)} brother or sister?`,
      body: 'Aunts and uncles connect cousins and wider family stories.',
      ctaLabel: `Add ${possessive(pName)} sibling`,
      anchorPersonId: parentTarget.personId,
      relationshipType: 'sibling',
      promptHint: `Add a sibling of ${pName} (your aunt or uncle).`,
    });
  }

  return nudges;
}

const DISMISSED_NUDGES_KEY_PREFIX = 'geosmart_dismissed_tree_nudges_';

export function loadDismissedTreeNudgeIds(uid: string): string[] {
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${DISMISSED_NUDGES_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveDismissedTreeNudgeId(uid: string, nudgeId: string): string[] {
  const existing = loadDismissedTreeNudgeIds(uid);
  const next = existing.includes(nudgeId) ? existing : [...existing, nudgeId];
  if (uid && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${DISMISSED_NUDGES_KEY_PREFIX}${uid}`, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}
