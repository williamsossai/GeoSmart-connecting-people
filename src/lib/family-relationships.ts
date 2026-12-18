import type { FamilyMemberWithPerson, RelationshipType } from '../types.ts';

export type FamilyGender = 'female' | 'male' | 'unspecified';

export const familyGenderOptions: Array<{ value: FamilyGender; label: string }> = [
  { value: 'unspecified', label: 'Prefer not to say / unspecified' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
];

const genderKey = (gender?: string | null) => (gender || '').trim().toLowerCase().replace(/[\s-]+/g, '_');

export function getRelationshipLabel(type: RelationshipType | 'self' | string, gender?: string | null): string {
  if (type === 'self') return 'You';
  const normalizedGender = genderKey(gender);
  const isFemale = normalizedGender === 'female' || normalizedGender === 'woman';
  const isMale = normalizedGender === 'male' || normalizedGender === 'man';

  switch (type) {
    case 'parent': return isFemale ? 'Mother' : isMale ? 'Father' : 'Parent';
    case 'child': return isFemale ? 'Daughter' : isMale ? 'Son' : 'Child';
    case 'sibling': return isFemale ? 'Sister' : isMale ? 'Brother' : 'Sibling';
    case 'grandparent': return isFemale ? 'Grandmother' : isMale ? 'Grandfather' : 'Grandparent';
    case 'grandchild': return isFemale ? 'Granddaughter' : isMale ? 'Grandson' : 'Grandchild';
    case 'spouse': return isFemale ? 'Wife' : isMale ? 'Husband' : 'Spouse / Partner';
    case 'relative': return 'Extended Relative';
    case 'other': return 'Other Connection';
    default: return type ? type.charAt(0).toUpperCase() + type.slice(1) : 'Family Connection';
  }
}

export function getRelationshipOptions(gender?: string | null): Array<{ value: RelationshipType; label: string }> {
  return [
    { value: 'parent', label: getRelationshipLabel('parent', gender) },
    { value: 'spouse', label: getRelationshipLabel('spouse', gender) },
    { value: 'child', label: getRelationshipLabel('child', gender) },
    { value: 'sibling', label: getRelationshipLabel('sibling', gender) },
    { value: 'grandparent', label: getRelationshipLabel('grandparent', gender) },
    { value: 'grandchild', label: getRelationshipLabel('grandchild', gender) },
    { value: 'relative', label: 'Extended Relative' },
    { value: 'other', label: 'Other Connection' },
  ];
}

export function getRelationshipGenerationDelta(type: RelationshipType): number | null {
  switch (type) {
    case 'parent':
      return 1;
    case 'grandparent':
      return 2;
    case 'spouse':
    case 'sibling':
      return 0;
    case 'child':
      return -1;
    case 'grandchild':
      return -2;
    default:
      return null;
  }
}

export function getGenerationTitle(generation: number): string {
  if (generation === 0) return 'You & Immediate';
  if (generation === 1) return 'Parents';
  if (generation === 2) return 'Grandparents';
  if (generation === 3) return 'Great-Grandparents';
  if (generation >= 4) return `${generation - 2}× Great-Grandparents`;
  if (generation === -1) return 'Children';
  if (generation === -2) return 'Grandchildren';
  if (generation === -3) return 'Great-Grandchildren';
  return `${Math.abs(generation) - 2}× Great-Grandchildren`;
}

export function getCanonicalRelationshipForAnchor(
  anchorRel: RelationshipType,
  resolvedGen: number,
  isExtended: boolean,
): RelationshipType {
  if (isExtended || anchorRel === 'relative' || anchorRel === 'other') {
    return anchorRel === 'other' ? 'other' : 'relative';
  }
  if (resolvedGen >= 2 && (anchorRel === 'parent' || anchorRel === 'grandparent')) return 'grandparent';
  if (resolvedGen === 1 && anchorRel === 'parent') return 'parent';
  if (resolvedGen === 0 && (anchorRel === 'spouse' || anchorRel === 'sibling')) return anchorRel;
  if (resolvedGen === -1 && anchorRel === 'child') return 'child';
  if (resolvedGen <= -2 && (anchorRel === 'child' || anchorRel === 'grandchild')) return 'grandchild';
  if (resolvedGen === 0) return 'sibling';
  return 'relative';
}

export function resolveKinshipForChain(
  rawSteps: RelationshipType[],
  gender?: string | null,
): {
  generation: number;
  isExtended: boolean;
  canonicalRelationship: RelationshipType;
  displayLabel: string;
} {
  if (rawSteps.length === 0) {
    return {
      generation: 0,
      isExtended: false,
      canonicalRelationship: 'other',
      displayLabel: 'Family Connection',
    };
  }

  let generation = 0;
  let isExtended = false;
  for (const step of rawSteps) {
    const delta = getRelationshipGenerationDelta(step);
    if (delta === null) {
      isExtended = true;
    } else {
      generation += delta;
    }
  }

  // Collapse intermediate 'spouse' steps after index 0 (e.g. sibling -> spouse -> child
  // or parent -> spouse -> child) while preserving terminal 'spouse' links (in-laws)
  // and leading 'spouse' links (partner's family).
  const steps: RelationshipType[] = [];
  for (let i = 0; i < rawSteps.length; i++) {
    const step = rawSteps[i];
    const isIntermediateSpouse = step === 'spouse' && i >= 1 && i < rawSteps.length - 1;
    if (!isIntermediateSpouse) {
      steps.push(step);
    }
  }
  if (steps.length > 2 && steps[0] === 'parent' && steps[1] === 'child') {
    steps.splice(0, 2, 'sibling');
  }

  const normalizedGender = genderKey(gender);
  const isFemale = normalizedGender === 'female' || normalizedGender === 'woman';
  const isMale = normalizedGender === 'male' || normalizedGender === 'man';
  const lastStep = steps[steps.length - 1];

  if (steps.length === 1) {
    return {
      generation,
      isExtended,
      canonicalRelationship: steps[0],
      displayLabel: getRelationshipLabel(steps[0], gender),
    };
  }

  if (isExtended) {
    return {
      generation,
      isExtended: true,
      canonicalRelationship: lastStep === 'other' ? 'other' : 'relative',
      displayLabel: getRelationshipLabel(lastStep, gender),
    };
  }

  const allAncestors = steps.every((s) => s === 'parent' || s === 'grandparent');
  if (allAncestors && generation >= 1) {
    const label =
      generation === 1
        ? isFemale ? 'Mother' : isMale ? 'Father' : 'Parent'
        : generation === 2
        ? isFemale ? 'Grandmother' : isMale ? 'Grandfather' : 'Grandparent'
        : generation === 3
        ? isFemale ? 'Great-Grandmother' : isMale ? 'Great-Grandfather' : 'Great-Grandparent'
        : `${generation - 2}× Great-${isFemale ? 'Grandmother' : isMale ? 'Grandfather' : 'Grandparent'}`;
    return {
      generation,
      isExtended: false,
      canonicalRelationship: generation >= 2 ? 'grandparent' : 'parent',
      displayLabel: label,
    };
  }

  const allDescendants = steps.every((s) => s === 'child' || s === 'grandchild');
  if (allDescendants && generation <= -1) {
    const label =
      generation === -1
        ? isFemale ? 'Daughter' : isMale ? 'Son' : 'Child'
        : generation === -2
        ? isFemale ? 'Granddaughter' : isMale ? 'Grandson' : 'Grandchild'
        : generation === -3
        ? isFemale ? 'Great-Granddaughter' : isMale ? 'Great-Grandson' : 'Great-Grandchild'
        : `${Math.abs(generation) - 2}× Great-${isFemale ? 'Granddaughter' : isMale ? 'Grandson' : 'Grandchild'}`;
    return {
      generation,
      isExtended: false,
      canonicalRelationship: generation <= -2 ? 'grandchild' : 'child',
      displayLabel: label,
    };
  }

  if (steps.length === 2 && steps[0] === 'parent' && steps[1] === 'child') {
    return {
      generation: 0,
      isExtended: false,
      canonicalRelationship: 'sibling',
      displayLabel: getRelationshipLabel('sibling', gender),
    };
  }

  if (steps.every((s) => s === 'sibling')) {
    return {
      generation: 0,
      isExtended: false,
      canonicalRelationship: 'sibling',
      displayLabel: getRelationshipLabel('sibling', gender),
    };
  }

  const nieceNephewStartIndex =
    steps[0] === 'sibling'
      ? 1
      : steps.length >= 3 && steps[0] === 'spouse' && steps[1] === 'sibling'
      ? 2
      : -1;
  if (
    nieceNephewStartIndex !== -1 &&
    steps.slice(nieceNephewStartIndex).some((s) => s === 'child' || s === 'grandchild') &&
    steps.slice(nieceNephewStartIndex).every((s) => s === 'child' || s === 'grandchild' || s === 'sibling') &&
    generation <= -1
  ) {
    const label =
      generation === -1
        ? isFemale ? 'Niece' : isMale ? 'Nephew' : 'Niece / Nephew'
        : `${generation === -2 ? 'Great-' : `${Math.abs(generation) - 1}× Great-`}${
            isFemale ? 'Niece' : isMale ? 'Nephew' : 'Niece / Nephew'
          }`;
    return {
      generation,
      isExtended: false,
      canonicalRelationship: 'relative',
      displayLabel: label,
    };
  }

  if (
    steps.length >= 2 &&
    lastStep === 'sibling' &&
    steps.some((s) => s === 'parent' || s === 'grandparent') &&
    steps.every((s) => s === 'parent' || s === 'grandparent' || s === 'sibling') &&
    !steps.slice(steps.indexOf('sibling')).some((s) => s === 'parent' || s === 'grandparent') &&
    generation >= 1
  ) {
    const label =
      generation === 1
        ? isFemale ? 'Aunt' : isMale ? 'Uncle' : 'Aunt / Uncle'
        : generation === 2
        ? isFemale ? 'Great-Aunt' : isMale ? 'Great-Uncle' : 'Great-Aunt / Uncle'
        : `${generation - 1}× Great-${isFemale ? 'Aunt' : isMale ? 'Uncle' : 'Aunt / Uncle'}`;
    return {
      generation,
      isExtended: false,
      canonicalRelationship: 'relative',
      displayLabel: label,
    };
  }

  if (
    steps.length >= 2 &&
    steps[0] === 'grandparent' &&
    steps.slice(1).every((s) => s === 'child')
  ) {
    if (generation === 1) {
      return {
        generation,
        isExtended: false,
        canonicalRelationship: 'relative',
        displayLabel: isFemale ? 'Aunt' : isMale ? 'Uncle' : 'Aunt / Uncle',
      };
    }
    if (generation === 0) {
      return {
        generation,
        isExtended: false,
        canonicalRelationship: 'relative',
        displayLabel: 'Cousin',
      };
    }
  }

  if (
    steps.length >= 3 &&
    (steps[0] === 'parent' || steps[0] === 'grandparent') &&
    steps.includes('sibling') &&
    (lastStep === 'child' || lastStep === 'grandchild' || lastStep === 'sibling') &&
    steps.slice(steps.indexOf('sibling')).some((s) => s === 'child' || s === 'grandchild')
  ) {
    return {
      generation,
      isExtended: false,
      canonicalRelationship: 'relative',
      displayLabel: 'Cousin',
    };
  }

  if (steps.length === 2 && steps[0] === 'spouse' && steps[1] === 'parent') {
    return {
      generation,
      isExtended: false,
      canonicalRelationship: 'relative',
      displayLabel: isFemale ? 'Mother-in-Law' : isMale ? 'Father-in-Law' : 'Parent-in-Law',
    };
  }

  if (
    steps.length === 2 &&
    ((steps[0] === 'spouse' && steps[1] === 'sibling') ||
      (steps[0] === 'sibling' && steps[1] === 'spouse'))
  ) {
    return {
      generation,
      isExtended: false,
      canonicalRelationship: 'relative',
      displayLabel: isFemale ? 'Sister-in-Law' : isMale ? 'Brother-in-Law' : 'Sibling-in-Law',
    };
  }

  if (steps.length === 2 && steps[0] === 'child' && steps[1] === 'spouse') {
    return {
      generation,
      isExtended: false,
      canonicalRelationship: 'relative',
      displayLabel: isFemale ? 'Daughter-in-Law' : isMale ? 'Son-in-Law' : 'Child-in-Law',
    };
  }

  if (steps.length === 2 && steps[0] === 'spouse' && steps[1] === 'child') {
    return {
      generation,
      isExtended: false,
      canonicalRelationship: 'relative',
      displayLabel: isFemale ? "Partner's Daughter" : isMale ? "Partner's Son" : "Partner's Child",
    };
  }

  if (steps.length === 2 && steps[0] === 'parent' && steps[1] === 'spouse') {
    return {
      generation,
      isExtended: false,
      canonicalRelationship: 'relative',
      displayLabel: isFemale ? "Parent's Wife" : isMale ? "Parent's Husband" : "Parent's Spouse",
    };
  }

  return {
    generation,
    isExtended: false,
    canonicalRelationship: 'relative',
    displayLabel: getRelationshipLabel(lastStep, gender),
  };
}

export function getDisplayRelationshipLabel(input: {
  relationshipType: RelationshipType | 'self' | string;
  anchorRelationshipType?: RelationshipType | null;
  anchorPersonNumericId?: number | null;
  displayRelationshipLabel?: string | null;
  generation?: number;
  gender?: string | null;
  isExtended?: boolean;
}): string {
  const {
    relationshipType,
    anchorRelationshipType,
    anchorPersonNumericId,
    displayRelationshipLabel,
    generation,
    gender,
    isExtended,
  } = input;
  if (relationshipType === 'self') return 'You';
  if (displayRelationshipLabel) return displayRelationshipLabel;

  const hasCustomAnchor = Boolean(anchorPersonNumericId && anchorPersonNumericId > 0);
  if (!hasCustomAnchor) {
    return getRelationshipLabel(relationshipType, gender);
  }

  const effRel = (anchorRelationshipType || relationshipType) as RelationshipType;
  if (isExtended || effRel === 'relative' || effRel === 'other') {
    return getRelationshipLabel(effRel, gender);
  }

  const normalizedGender = genderKey(gender);
  const isFemale = normalizedGender === 'female' || normalizedGender === 'woman';
  const isMale = normalizedGender === 'male' || normalizedGender === 'man';
  const gen = typeof generation === 'number' ? generation : 0;

  if (relationshipType !== 'relative' && (effRel === 'parent' || effRel === 'grandparent')) {
    if (gen === 1) return isFemale ? 'Mother' : isMale ? 'Father' : 'Parent';
    if (gen === 2) return isFemale ? 'Grandmother' : isMale ? 'Grandfather' : 'Grandparent';
    if (gen === 3) return isFemale ? 'Great-Grandmother' : isMale ? 'Great-Grandfather' : 'Great-Grandparent';
    if (gen >= 4) {
      return `${gen - 2}× Great-${isFemale ? 'Grandmother' : isMale ? 'Grandfather' : 'Grandparent'}`;
    }
  }

  if (relationshipType !== 'relative' && (effRel === 'child' || effRel === 'grandchild')) {
    if (gen === -1) return isFemale ? 'Daughter' : isMale ? 'Son' : 'Child';
    if (gen === -2) return isFemale ? 'Granddaughter' : isMale ? 'Grandson' : 'Grandchild';
    if (gen === -3) return isFemale ? 'Great-Granddaughter' : isMale ? 'Great-Grandson' : 'Great-Grandchild';
    if (gen <= -4) {
      return `${Math.abs(gen) - 2}× Great-${isFemale ? 'Granddaughter' : isMale ? 'Grandson' : 'Grandchild'}`;
    }
  }

  return getRelationshipLabel(effRel, gender);
}

export interface PartnerCandidate {
  /** Positive personId of another member in the tree, or -1 to represent You (self). */
  personId: number;
  name: string;
  label: string;
  isSpouse: boolean;
}

export function getPartnerCandidatesForAnchor(
  anchorId: number,
  members: FamilyMemberWithPerson[],
  selfDisplayName?: string,
  excludePersonId?: number,
): PartnerCandidate[] {
  const candidates: PartnerCandidate[] = [];
  const seen = new Set<number>();

  const isExcluded = (candidateId: number): boolean => {
    if (!excludePersonId || candidateId <= 0) return false;
    if (candidateId === excludePersonId) return true;
    let cursor = members.find((m) => m.personId === candidateId)?.anchorPersonNumericId || 0;
    const visited = new Set<number>([candidateId]);
    while (cursor > 0) {
      if (cursor === excludePersonId) return true;
      if (visited.has(cursor)) break;
      visited.add(cursor);
      cursor = members.find((m) => m.personId === cursor)?.anchorPersonNumericId || 0;
    }
    return false;
  };

  const addCandidate = (personId: number, name: string, label: string, isSpouse: boolean) => {
    if (seen.has(personId) || isExcluded(personId)) return;
    seen.add(personId);
    candidates.push({ personId, name, label, isSpouse });
  };

  if (anchorId === 0) {
    for (const m of members) {
      const mAnchor = m.anchorPersonNumericId || 0;
      const mRel = m.anchorRelationshipType || m.relationshipType;
      if (mAnchor === 0 && mRel === 'spouse') {
        const name = `${m.firstName} ${m.lastName}`.trim();
        addCandidate(m.personId, name, `${name} (${getDisplayRelationshipLabel(m)})`, true);
      }
    }
    return candidates;
  }

  const anchorMember = members.find((m) => m.personId === anchorId);
  if (!anchorMember) return candidates;

  // 1. Any member whose primary anchor is `anchorId` as 'spouse'
  for (const m of members) {
    if (m.personId === anchorId) continue;
    const mRel = m.anchorRelationshipType || m.relationshipType;
    if (m.anchorPersonNumericId === anchorId && mRel === 'spouse') {
      const name = `${m.firstName} ${m.lastName}`.trim();
      addCandidate(m.personId, name, `${name} (${getDisplayRelationshipLabel(m)})`, true);
    }
  }

  // 2. If `anchorMember` itself is linked as a 'spouse' of someone (including You = 0 -> sentinel -1)
  const anchorSelfRel = anchorMember.anchorRelationshipType || anchorMember.relationshipType;
  if (anchorSelfRel === 'spouse') {
    const partnerAnchorId = anchorMember.anchorPersonNumericId || 0;
    if (partnerAnchorId === 0) {
      const selfLabel = selfDisplayName ? `You (${selfDisplayName})` : 'You (Your Profile)';
      addCandidate(-1, 'You', selfLabel, true);
    } else if (partnerAnchorId !== anchorId) {
      const partnerMember = members.find((m) => m.personId === partnerAnchorId);
      if (partnerMember) {
        const name = `${partnerMember.firstName} ${partnerMember.lastName}`.trim();
        addCandidate(
          partnerMember.personId,
          name,
          `${name} (${getDisplayRelationshipLabel(partnerMember)})`,
          true,
        );
      }
    }
  }

  // 3. Same-branch peer parents/grandparents added directly without an explicit spouse link
  if (anchorSelfRel === 'parent' || anchorSelfRel === 'grandparent') {
    const sharedAnchorId = anchorMember.anchorPersonNumericId || 0;
    for (const m of members) {
      if (m.personId === anchorId) continue;
      const mRel = m.anchorRelationshipType || m.relationshipType;
      if ((m.anchorPersonNumericId || 0) === sharedAnchorId && mRel === anchorSelfRel) {
        const name = `${m.firstName} ${m.lastName}`.trim();
        addCandidate(m.personId, name, `${name} (${getDisplayRelationshipLabel(m)})`, false);
      }
    }
  }

  return candidates;
}

export function formatParentPairLabel(
  anchorName?: string | null,
  coAnchorName?: string | null,
  anchorPersonNumericId?: number | null,
): string | null {
  if (coAnchorName) {
    if (!anchorPersonNumericId || anchorPersonNumericId === 0) {
      return `You & ${coAnchorName}`;
    }
    if (anchorName) {
      return `${anchorName} & ${coAnchorName}`;
    }
    return coAnchorName;
  }
  return anchorName || null;
}

export function getAnchorContextPhrase(
  anchorRelationshipType?: RelationshipType | null,
  anchorName?: string | null,
  gender?: string | null,
  coAnchorName?: string | null,
  anchorPersonNumericId?: number | null,
): string | null {
  const combinedAnchor = formatParentPairLabel(anchorName, coAnchorName, anchorPersonNumericId);
  if (!combinedAnchor) return null;
  const effectiveRel = anchorRelationshipType || (coAnchorName ? 'child' : null);
  if (!effectiveRel) return `Connected to ${combinedAnchor}`;
  if (effectiveRel === 'other') return `Connected to ${combinedAnchor}`;
  if (effectiveRel === 'relative') return `Relative of ${combinedAnchor}`;
  return `${getRelationshipLabel(effectiveRel, gender)} of ${combinedAnchor}`;
}

export interface ParsedRecordDate {
  year: number;
  timeMs?: number;
}

export function parseRecordDate(value?: string | null): ParsedRecordDate | null {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, timeMs: Date.UTC(year, month - 1, day) };
    }
  }
  const yearMatch = trimmed.match(/\b(\d{4})\b/);
  if (!yearMatch) return null;
  return { year: Number(yearMatch[1]) };
}

export interface FamilyValidationMember {
  personId: number;
  firstName: string;
  lastName: string;
  relationshipType: RelationshipType;
  anchorPersonNumericId?: number | null;
  anchorRelationshipType?: RelationshipType | null;
  coAnchorPersonNumericId?: number | null;
  isLiving?: boolean;
  birthDate?: string | null;
  deathDate?: string | null;
}

export interface FamilyValidationResult {
  errors: string[];
  warnings: string[];
}

export function validateFamilyRecordConstraints(
  candidate: {
    editingPersonId?: number | null;
    firstName: string;
    lastName: string;
    anchorPersonNumericId?: number | null;
    coAnchorPersonNumericId?: number | null;
    relationshipType: RelationshipType;
    isLiving: boolean;
    birthDate?: string | null;
    deathDate?: string | null;
  },
  existingMembers: FamilyValidationMember[],
): FamilyValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const candidateId = candidate.editingPersonId && candidate.editingPersonId > 0 ? candidate.editingPersonId : -999999;
  const candidateName = `${candidate.firstName} ${candidate.lastName}`.trim() || 'This person';
  const anchorId = candidate.anchorPersonNumericId && candidate.anchorPersonNumericId > 0 ? candidate.anchorPersonNumericId : 0;
  const coAnchorId =
    candidate.relationshipType === 'child' &&
    candidate.coAnchorPersonNumericId &&
    candidate.coAnchorPersonNumericId > 0
      ? candidate.coAnchorPersonNumericId
      : 0;

  if (candidate.editingPersonId && anchorId === candidate.editingPersonId) {
    errors.push(`${candidateName} cannot be connected to themselves.`);
  }
  if (candidate.editingPersonId && coAnchorId === candidate.editingPersonId) {
    errors.push(`${candidateName} cannot be listed as their own second parent.`);
  }

  // Merge candidate into member snapshot list for graph checks
  const membersMap = new Map<number, FamilyValidationMember>();
  for (const m of existingMembers) {
    membersMap.set(m.personId, m);
  }
  membersMap.set(candidateId, {
    personId: candidateId,
    firstName: candidate.firstName || 'This',
    lastName: candidate.lastName || 'Person',
    relationshipType: candidate.relationshipType,
    anchorPersonNumericId: anchorId,
    anchorRelationshipType: candidate.relationshipType,
    coAnchorPersonNumericId: coAnchorId,
    isLiving: candidate.isLiving,
    birthDate: candidate.isLiving ? null : candidate.birthDate || null,
    deathDate: candidate.isLiving ? null : candidate.deathDate || null,
  });

  // 1. Structural branch cycle check (anchorPersonNumericId + coAnchorPersonNumericId)
  const hasAnchorCycle = (startId: number): boolean => {
    const queue: number[] = [startId];
    const visited = new Set<number>();
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current <= 0) continue;
      if (current === candidateId) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      const item = membersMap.get(current);
      if (!item) continue;
      if (item.anchorPersonNumericId && item.anchorPersonNumericId > 0) {
        queue.push(item.anchorPersonNumericId);
      }
      if (item.coAnchorPersonNumericId && item.coAnchorPersonNumericId > 0) {
        queue.push(item.coAnchorPersonNumericId);
      }
    }
    return false;
  };

  if (candidate.editingPersonId && ((anchorId > 0 && hasAnchorCycle(anchorId)) || (coAnchorId > 0 && hasAnchorCycle(coAnchorId)))) {
    errors.push(
      `Impossible record: connecting ${candidateName} under their own branch would make them their own ancestor or descendant.`,
    );
  }

  // 2. Logical ancestor -> descendant directed graph cycle check (0 = You)
  const ancestorEdges = new Map<number, Array<{ childId: number; minGenGap: number }>>();
  const addEdge = (ancestorId: number, descendantId: number, minGenGap: number) => {
    if (ancestorId === descendantId && ancestorId === candidateId) {
      errors.push(`Impossible record: ${candidateName} cannot be their own ancestor.`);
      return;
    }
    const list = ancestorEdges.get(ancestorId) || [];
    list.push({ childId: descendantId, minGenGap });
    ancestorEdges.set(ancestorId, list);
  };

  for (const m of membersMap.values()) {
    const aId = m.anchorPersonNumericId && m.anchorPersonNumericId > 0 ? m.anchorPersonNumericId : 0;
    const cId = m.coAnchorPersonNumericId && m.coAnchorPersonNumericId > 0 ? m.coAnchorPersonNumericId : 0;
    const rel = aId > 0 ? m.anchorRelationshipType || m.relationshipType : m.relationshipType;
    if (rel === 'parent') {
      addEdge(m.personId, aId, 1);
    } else if (rel === 'grandparent') {
      addEdge(m.personId, aId, 2);
    } else if (rel === 'child') {
      addEdge(aId, m.personId, 1);
      if (cId > 0 && cId !== aId) addEdge(cId, m.personId, 1);
    } else if (rel === 'grandchild') {
      addEdge(aId, m.personId, 2);
    }
  }

  // Detect any cycle in ancestorEdges reachable from candidateId
  const reachesCandidate = (startId: number): boolean => {
    const stack = (ancestorEdges.get(startId) || []).map((e) => e.childId);
    const seen = new Set<number>();
    while (stack.length > 0) {
      const next = stack.pop()!;
      if (next === candidateId) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      for (const edge of ancestorEdges.get(next) || []) {
        stack.push(edge.childId);
      }
    }
    return false;
  };
  if (reachesCandidate(candidateId)) {
    const msg = `Impossible record: ${candidateName} would become their own ancestor in the family tree.`;
    if (!errors.includes(msg)) errors.push(msg);
  }

  // 3. Date validity & lifespan sanity checks (for deceased records carrying dates)
  const currentYear = new Date().getFullYear();
  if (!candidate.isLiving) {
    const rawBirth = (candidate.birthDate || '').trim();
    const rawDeath = (candidate.deathDate || '').trim();
    const birthParsed = parseRecordDate(rawBirth);
    const deathParsed = parseRecordDate(rawDeath);

    if (rawBirth && !birthParsed) {
      warnings.push('Enter a 4-digit birth year (e.g. 1942) so age order can be verified.');
    }
    if (rawDeath && !deathParsed) {
      warnings.push('Enter a 4-digit passing year (e.g. 2018) so dates can be verified.');
    }
    if (birthParsed && (birthParsed.year > currentYear || birthParsed.year < 1000)) {
      errors.push(`Impossible record: birth year (${birthParsed.year}) cannot be in the future or invalid.`);
    }
    if (deathParsed && (deathParsed.year > currentYear || deathParsed.year < 1000)) {
      errors.push(`Impossible record: passing year (${deathParsed.year}) cannot be in the future or invalid.`);
    }
    if (birthParsed && deathParsed) {
      const isDeathBeforeBirth =
        deathParsed.year < birthParsed.year ||
        (birthParsed.timeMs !== undefined &&
          deathParsed.timeMs !== undefined &&
          deathParsed.timeMs < birthParsed.timeMs);
      if (isDeathBeforeBirth) {
        errors.push(
          `Impossible record: passing date (${rawDeath}) cannot be earlier than birth date (${rawBirth}).`,
        );
      } else if (deathParsed.year - birthParsed.year > 120) {
        warnings.push(
          `Check life dates: the span between ${birthParsed.year} and ${deathParsed.year} is over 120 years.`,
        );
      }
    }
  }

  // 4. Parent-younger-than-child & impossible generation age checks across connected edges
  const seenEdgePairs = new Set<string>();
  for (const [ancId, edges] of ancestorEdges.entries()) {
    if (ancId <= 0) continue;
    const ancMember = membersMap.get(ancId);
    if (!ancMember || ancMember.isLiving) continue;
    const ancBirth = parseRecordDate(ancMember.birthDate);
    const ancDeath = parseRecordDate(ancMember.deathDate);
    const ancName = `${ancMember.firstName} ${ancMember.lastName}`.trim() || 'Ancestor';

    for (const { childId, minGenGap } of edges) {
      if (childId <= 0) continue;
      if (ancId !== candidateId && childId !== candidateId) continue;
      const pairKey = `${ancId}->${childId}`;
      if (seenEdgePairs.has(pairKey)) continue;
      seenEdgePairs.add(pairKey);

      const descMember = membersMap.get(childId);
      if (!descMember || descMember.isLiving) continue;
      const descBirth = parseRecordDate(descMember.birthDate);
      const descName = `${descMember.firstName} ${descMember.lastName}`.trim() || 'Descendant';

      if (ancBirth && descBirth) {
        const diffYears = descBirth.year - ancBirth.year;
        const isAncYoungerOrSame =
          ancBirth.year > descBirth.year ||
          (ancBirth.year === descBirth.year &&
            (ancBirth.timeMs === undefined ||
              descBirth.timeMs === undefined ||
              ancBirth.timeMs >= descBirth.timeMs));

        if (isAncYoungerOrSame) {
          const roleWord = minGenGap >= 2 ? 'grandparent' : 'parent';
          errors.push(
            `Impossible record: ${ancName} (born ${ancBirth.year}) cannot be a ${roleWord} of ${descName} (born ${descBirth.year}) — a parent cannot be younger than or born the same year as their child.`,
          );
        } else if (minGenGap === 1 && diffYears < 12) {
          warnings.push(
            `Check ages: ${ancName} (born ${ancBirth.year}) would be only ${diffYears} years older than child ${descName} (born ${descBirth.year}).`,
          );
        } else if (minGenGap >= 2 && diffYears < 24) {
          warnings.push(
            `Check ages: ${ancName} (born ${ancBirth.year}) would be only ${diffYears} years older than grandchild ${descName} (born ${descBirth.year}).`,
          );
        }
      }

      if (minGenGap === 1 && ancDeath && descBirth && descBirth.year > ancDeath.year + 1) {
        warnings.push(
          `Check dates: ${descName} (born ${descBirth.year}) was born after ${ancName} passed (${ancDeath.year}).`,
        );
      }
    }
  }

  return { errors, warnings };
}

export interface FamilyCircleEntry {
  personId: number;
  name: string;
}

export interface FamilyCircleResult {
  parents: FamilyCircleEntry[];
  spouses: FamilyCircleEntry[];
  children: FamilyCircleEntry[];
  siblings: FamilyCircleEntry[];
  hasAny: boolean;
}

export function resolveFamilyCircle(
  targetPersonId: number,
  existingMembers: FamilyMemberWithPerson[],
): FamilyCircleResult {
  const memberById = new Map<number, FamilyMemberWithPerson>();
  for (const m of existingMembers) {
    memberById.set(m.personId, m);
  }

  const directParentsOf = new Map<number, Set<number>>();
  const directChildrenOf = new Map<number, Set<number>>();
  const spousesOf = new Map<number, Set<number>>();
  const directSiblingsOf = new Map<number, Set<number>>();
  const coParentPairs: Array<[number, number]> = [];

  const ensureSet = (map: Map<number, Set<number>>, key: number): Set<number> => {
    let set = map.get(key);
    if (!set) {
      set = new Set<number>();
      map.set(key, set);
    }
    return set;
  };

  const addParentChild = (parentId: number, childId: number) => {
    if (parentId === childId) return;
    ensureSet(directParentsOf, childId).add(parentId);
    ensureSet(directChildrenOf, parentId).add(childId);
  };

  const addSpouse = (a: number, b: number) => {
    if (a === b) return;
    ensureSet(spousesOf, a).add(b);
    ensureSet(spousesOf, b).add(a);
  };

  const addDirectSibling = (a: number, b: number) => {
    if (a === b) return;
    ensureSet(directSiblingsOf, a).add(b);
    ensureSet(directSiblingsOf, b).add(a);
  };

  for (const m of existingMembers) {
    const id = m.personId;
    const anchorId =
      m.anchorPersonNumericId && m.anchorPersonNumericId > 0 ? m.anchorPersonNumericId : 0;
    const coAnchorId =
      m.coAnchorPersonNumericId &&
      m.coAnchorPersonNumericId > 0 &&
      m.coAnchorPersonNumericId !== anchorId
        ? m.coAnchorPersonNumericId
        : 0;
    const rel = (
      anchorId > 0 ? m.anchorRelationshipType || m.relationshipType : m.relationshipType
    ) as RelationshipType;

    if (rel === 'parent') {
      addParentChild(id, anchorId);
    } else if (rel === 'child') {
      addParentChild(anchorId, id);
      if (coAnchorId > 0) {
        addParentChild(coAnchorId, id);
        coParentPairs.push([anchorId, coAnchorId]);
      }
    } else if (rel === 'spouse') {
      addSpouse(id, anchorId);
    } else if (rel === 'sibling') {
      addDirectSibling(id, anchorId);
    }
  }

  // Group nodes connected by explicit sibling edges so full sibling groups share parents
  const allNodeIds = new Set<number>([0]);
  for (const m of existingMembers) allNodeIds.add(m.personId);

  const componentByNode = new Map<number, number[]>();
  const visitedForComp = new Set<number>();
  for (const startId of allNodeIds) {
    if (visitedForComp.has(startId)) continue;
    const comp: number[] = [];
    const queue: number[] = [startId];
    visitedForComp.add(startId);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const next of directSiblingsOf.get(cur) || []) {
        if (!visitedForComp.has(next)) {
          visitedForComp.add(next);
          queue.push(next);
        }
      }
    }
    for (const id of comp) {
      componentByNode.set(id, comp);
    }
  }

  const resolvedParentsOf = new Map<number, Set<number>>();
  const resolvedChildrenOf = new Map<number, Set<number>>();

  for (const [childId, parents] of directParentsOf.entries()) {
    for (const parentId of parents) {
      ensureSet(resolvedParentsOf, childId).add(parentId);
      ensureSet(resolvedChildrenOf, parentId).add(childId);
    }
  }

  const processedComps = new Set<number[]>();
  for (const comp of componentByNode.values()) {
    if (processedComps.has(comp) || comp.length <= 1) continue;
    processedComps.add(comp);
    const sharedParents = new Set<number>();
    for (const memberId of comp) {
      for (const parentId of directParentsOf.get(memberId) || []) {
        sharedParents.add(parentId);
      }
    }
    for (const memberId of comp) {
      for (const parentId of sharedParents) {
        if (parentId === memberId) continue;
        ensureSet(resolvedParentsOf, memberId).add(parentId);
        ensureSet(resolvedChildrenOf, parentId).add(memberId);
      }
    }
  }

  // Infer co-parents as spouses/partners when linked via coAnchor or as a 2-parent pair
  for (const [a, b] of coParentPairs) {
    addSpouse(a, b);
  }
  for (const parents of resolvedParentsOf.values()) {
    if (parents.size === 2) {
      const [p1, p2] = Array.from(parents);
      addSpouse(p1, p2);
    }
  }

  // Siblings = sibling component + peers sharing at least one resolved parent (and their sibling component)
  const siblingIds = new Set<number>();
  for (const id of componentByNode.get(targetPersonId) || []) {
    if (id !== targetPersonId) siblingIds.add(id);
  }
  for (const parentId of resolvedParentsOf.get(targetPersonId) || []) {
    for (const childId of resolvedChildrenOf.get(parentId) || []) {
      if (childId !== targetPersonId) {
        siblingIds.add(childId);
        for (const peerId of componentByNode.get(childId) || []) {
          if (peerId !== targetPersonId) siblingIds.add(peerId);
        }
      }
    }
  }

  const memberOrder = new Map<number, number>([[0, -1]]);
  existingMembers.forEach((m, index) => memberOrder.set(m.personId, index));

  const toEntries = (ids: Iterable<number>): FamilyCircleEntry[] => {
    const unique = Array.from(new Set(ids)).filter((id) => id !== targetPersonId);
    unique.sort((a, b) => (memberOrder.get(a) ?? 999999) - (memberOrder.get(b) ?? 999999));
    const entries: FamilyCircleEntry[] = [];
    for (const id of unique) {
      if (id === 0) {
        entries.push({ personId: 0, name: 'You' });
      } else {
        const found = memberById.get(id);
        if (!found) continue;
        const name = `${found.firstName} ${found.lastName}`.trim();
        if (name) entries.push({ personId: id, name });
      }
    }
    return entries;
  };

  const parents = toEntries(resolvedParentsOf.get(targetPersonId) || []);
  const spouses = toEntries(spousesOf.get(targetPersonId) || []);
  const children = toEntries(resolvedChildrenOf.get(targetPersonId) || []);
  const siblings = toEntries(siblingIds);

  return {
    parents,
    spouses,
    children,
    siblings,
    hasAny: parents.length > 0 || spouses.length > 0 || children.length > 0 || siblings.length > 0,
  };
}



export interface SharedBranchPerspectiveNode {
  numericId: number;
  linkedUid: string;
  relationshipType: RelationshipType;
  anchorPersonNumericId?: number;
  anchorRelationshipType?: RelationshipType;
  coAnchorPersonNumericId?: number;
  gender?: string | null;
}

export interface SharedBranchPerspectiveLabel {
  relationshipType: RelationshipType;
  relationshipLabel: string;
  generation: number;
  isExtended: boolean;
}

export interface SharedBranchPerspective {
  ownerRelationship: SharedBranchPerspectiveLabel;
  members: Map<number, SharedBranchPerspectiveLabel>;
}

function inverseKinshipStep(type: RelationshipType): RelationshipType {
  switch (type) {
    case 'parent': return 'child';
    case 'child': return 'parent';
    case 'grandparent': return 'grandchild';
    case 'grandchild': return 'grandparent';
    case 'spouse': return 'spouse';
    case 'sibling': return 'sibling';
    case 'relative': return 'relative';
    default: return 'other';
  }
}

/**
 * Re-roots an owner's shared family snapshot around the invited viewer.
 *
 * Shared branch snapshots store relationships from the owner's perspective.
 * The owner is represented as virtual node 0; anchor links connect relatives
 * to their recorded parent/anchor. Traversing those links in both directions
 * lets the viewer see reciprocal and transitive kinship labels without
 * rewriting the owner's source records.
 */
export function resolveSharedBranchPerspective(
  nodes: SharedBranchPerspectiveNode[],
  viewerUid: string,
  ownerGender?: string | null,
): SharedBranchPerspective | null {
  const viewer = nodes.find((node) => node.linkedUid === viewerUid);
  if (!viewer || !Number.isSafeInteger(viewer.numericId) || viewer.numericId <= 0) return null;

  type Edge = { to: number; relationship: RelationshipType };
  const adjacency = new Map<number, Edge[]>();
  const byId = new Map<number, SharedBranchPerspectiveNode>();
  for (const node of nodes) byId.set(node.numericId, node);

  const addDirectedEdge = (from: number, to: number, relationship: RelationshipType) => {
    const edges = adjacency.get(from) || [];
    edges.push({ to, relationship });
    adjacency.set(from, edges);
    const reverseEdges = adjacency.get(to) || [];
    reverseEdges.push({ to: from, relationship: inverseKinshipStep(relationship) });
    adjacency.set(to, reverseEdges);
  };

  for (const node of nodes) {
    const anchorId = node.anchorPersonNumericId || 0;
    const hasAnchor = anchorId > 0 && anchorId !== node.numericId && byId.has(anchorId);
    const edgeFrom = hasAnchor ? anchorId : 0;
    const edgeRelationship = hasAnchor
      ? (node.anchorRelationshipType || node.relationshipType)
      : node.relationshipType;
    addDirectedEdge(edgeFrom, node.numericId, edgeRelationship);

    // A child can have a second recorded parent. Add that reciprocal edge so
    // the other parent's descendants are also labelled from the viewer's root.
    const coAnchorId = node.coAnchorPersonNumericId || 0;
    if (
      edgeRelationship === 'child' &&
      coAnchorId > 0 &&
      coAnchorId !== node.numericId &&
      coAnchorId !== edgeFrom &&
      byId.has(coAnchorId)
    ) {
      addDirectedEdge(coAnchorId, node.numericId, 'child');
    }
  }

  const paths = new Map<number, RelationshipType[]>([[viewer.numericId, []]]);
  const queue: number[] = [viewer.numericId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of adjacency.get(current) || []) {
      if (paths.has(edge.to)) continue;
      paths.set(edge.to, [...(paths.get(current) || []), edge.relationship]);
      queue.push(edge.to);
    }
  }

  const ownerSteps = paths.get(0);
  if (!ownerSteps) return null;
  const ownerKinship = resolveKinshipForChain(ownerSteps, ownerGender);
  const members = new Map<number, SharedBranchPerspectiveLabel>();

  for (const node of nodes) {
    const steps = paths.get(node.numericId);
    if (!steps) continue;
    if (node.numericId === viewer.numericId) {
      members.set(node.numericId, {
        relationshipType: 'other',
        relationshipLabel: 'You',
        generation: 0,
        isExtended: false,
      });
      continue;
    }
    const kinship = resolveKinshipForChain(steps, node.gender);
    members.set(node.numericId, {
      relationshipType: kinship.canonicalRelationship,
      relationshipLabel: kinship.displayLabel,
      generation: kinship.generation,
      isExtended: kinship.isExtended,
    });
  }

  return {
    ownerRelationship: {
      relationshipType: ownerKinship.canonicalRelationship,
      relationshipLabel: ownerKinship.displayLabel,
      generation: ownerKinship.generation,
      isExtended: ownerKinship.isExtended,
    },
    members,
  };
}
