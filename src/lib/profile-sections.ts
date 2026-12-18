import type {
  FieldVisibilityLevel,
  PersonProfileFieldVisibilityMap,
  ProfileAudienceLevel,
  ProfileSectionKey,
  ProfileSectionRecord,
} from '../types.ts';

export const PROFILE_SECTION_KEYS: ProfileSectionKey[] = [
  'about',
  'places',
  'family',
  'connections',
  'communities',
  'traits',
  'highlights',
];

export interface ProfileSectionMeta {
  key: ProfileSectionKey;
  title: string;
  otherPersonTitle: string;
  defaultAudience: ProfileAudienceLevel;
  emptyPrompt: string;
  editLabel: string;
}

export const PROFILE_SECTION_META: Record<ProfileSectionKey, ProfileSectionMeta> = {
  about: {
    key: 'about',
    title: 'About me',
    otherPersonTitle: 'About',
    defaultAudience: 'family',
    emptyPrompt: 'Add a short note about yourself so family and people you know can recognise you.',
    editLabel: 'Edit about me',
  },
  places: {
    key: 'places',
    title: 'Place of origin and where I live',
    otherPersonTitle: 'Place of origin and where they live',
    defaultAudience: 'family',
    emptyPrompt: 'Add your place of origin and the city where you live.',
    editLabel: 'Edit places',
  },
  family: {
    key: 'family',
    title: 'Family connections',
    otherPersonTitle: 'Family connections',
    defaultAudience: 'family',
    emptyPrompt: 'Add relatives in the Family tab to build your tree.',
    editLabel: 'Open family',
  },
  connections: {
    key: 'connections',
    title: 'Connections',
    otherPersonTitle: 'Connections',
    defaultAudience: 'only_me',
    emptyPrompt: 'Friends, colleagues and neighbours you connect with appear here.',
    editLabel: 'View connections',
  },
  communities: {
    key: 'communities',
    title: 'Communities',
    otherPersonTitle: 'Communities',
    defaultAudience: 'family',
    emptyPrompt: 'Communities you join will appear here.',
    editLabel: 'Open communities',
  },
  traits: {
    key: 'traits',
    title: 'Interests and traits',
    otherPersonTitle: 'Interests and traits',
    defaultAudience: 'family',
    emptyPrompt: 'Choose interests and traits yourself — GeoSmart never guesses them.',
    editLabel: 'Edit interests and traits',
  },
  highlights: {
    key: 'highlights',
    title: 'Life highlights',
    otherPersonTitle: 'Life highlights',
    defaultAudience: 'family',
    emptyPrompt: 'Add milestones, or optional work and school.',
    editLabel: 'Edit life highlights',
  },
};

export interface AudienceOptionMeta {
  value: ProfileAudienceLevel;
  label: string;
  description: string;
}

export const PROFILE_AUDIENCE_OPTIONS: AudienceOptionMeta[] = [
  {
    value: 'everyone',
    label: 'Everyone',
    description: 'Anyone on GeoSmart.',
  },
  {
    value: 'family_and_connections',
    label: 'Family and connections',
    description: 'Relatives, plus friends, colleagues and neighbours you have accepted.',
  },
  {
    value: 'family',
    label: 'Family',
    description: 'Relatives in your family tree.',
  },
  {
    value: 'only_me',
    label: 'Only me',
    description: 'Only you can see this.',
  },
];

export function formatAudienceLabel(audience: ProfileAudienceLevel): string {
  switch (audience) {
    case 'everyone':
      return 'Everyone';
    case 'family_and_connections':
      return 'Family and connections';
    case 'family':
      return 'Family';
    default:
      return 'Only me';
  }
}

export function formatVisibleToLabel(audience: ProfileAudienceLevel): string {
  return `Visible to ${formatAudienceLabel(audience)}`;
}

export function normalizeAudienceLevel(
  val: unknown,
  fallback: ProfileAudienceLevel = 'family',
): ProfileAudienceLevel {
  if (
    val === 'everyone' ||
    val === 'family_and_connections' ||
    val === 'family' ||
    val === 'only_me'
  ) {
    return val;
  }
  return fallback;
}

export function canViewerRoleSeeAudience(
  audience: ProfileAudienceLevel,
  viewer: 'owner' | 'family' | 'connection' | 'everyone',
): boolean {
  if (viewer === 'owner') return true;
  if (audience === 'only_me') return false;
  if (audience === 'everyone') return true;
  if (audience === 'family_and_connections') {
    return viewer === 'family' || viewer === 'connection';
  }
  // audience === 'family'
  return viewer === 'family';
}

/**
 * Derives an initial section audience while respecting both:
 * 1) Existing private choices (never silently exposes pre-existing private user content)
 * 2) Screen Recipes §9 defaults for brand-new sections (Family for new sections, Only me for Connections)
 */
export function resolveInitialSectionAudience(
  key: ProfileSectionKey,
  hasExistingContent: boolean,
  legacyFieldVisibility?: PersonProfileFieldVisibilityMap | null,
): ProfileAudienceLevel {
  if (key === 'connections') return 'only_me';
  if (!hasExistingContent || !legacyFieldVisibility) {
    return PROFILE_SECTION_META[key].defaultAudience;
  }

  const pickLegacy = (levels: FieldVisibilityLevel[]): ProfileAudienceLevel => {
    if (levels.includes('community')) return 'everyone';
    if (levels.includes('kin')) return 'family';
    return 'only_me';
  };

  switch (key) {
    case 'about':
      return pickLegacy([legacyFieldVisibility.bio, legacyFieldVisibility.languages]);
    case 'places':
      return pickLegacy([legacyFieldVisibility.originSummary, legacyFieldVisibility.currentCity]);
    case 'traits':
      return pickLegacy([legacyFieldVisibility.traits]);
    case 'highlights':
      return pickLegacy([legacyFieldVisibility.lifeHighlights, legacyFieldVisibility.occupation]);
    default:
      return PROFILE_SECTION_META[key].defaultAudience;
  }
}

export function isSectionRecordNonEmpty(sec: ProfileSectionRecord | undefined | null): boolean {
  if (!sec) return false;
  switch (sec.sectionKey) {
    case 'about':
      return Boolean(sec.bio.trim() || sec.languages.length > 0);
    case 'places':
      return Boolean(sec.originPlace.trim() || sec.currentCity.trim());
    case 'highlights':
      return Boolean(sec.work.trim() || sec.school.trim() || sec.items.length > 0);
    default:
      return sec.items.length > 0;
  }
}
