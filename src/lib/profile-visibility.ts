import type {
  FieldVisibilityLevel,
  LifeHighlightItem,
  PersonProfileFieldKey,
  PersonProfileFieldVisibilityMap,
  ProfileAudienceLevel,
  VisibilitySetting,
} from '../types.ts';

export const PROFILE_FIELD_KEYS: PersonProfileFieldKey[] = [
  'photo',
  'tagline',
  'bio',
  'occupation',
  'currentCity',
  'originSummary',
  'languages',
  'traits',
  'lifeHighlights',
  'birthDate',
  'anniversaryDate',
];

export const DEFAULT_PROFILE_FIELD_VISIBILITY: PersonProfileFieldVisibilityMap = {
  photo: 'private',
  bio: 'private',
  tagline: 'private',
  occupation: 'private',
  currentCity: 'private',
  languages: 'private',
  traits: 'private',
  lifeHighlights: 'private',
  originSummary: 'private',
  birthDate: 'private',
  anniversaryDate: 'private',
};

export const PROFILE_FIELD_LABELS: Record<PersonProfileFieldKey, string> = {
  photo: 'Profile photo & avatar',
  tagline: 'Tagline',
  bio: 'Bio & story',
  occupation: 'Occupation',
  currentCity: 'Current city',
  originSummary: 'Home place / origin',
  languages: 'Languages',
  traits: 'Traits & interests',
  lifeHighlights: 'Life highlights',
  birthDate: 'Birthday (annual family reminder)',
  anniversaryDate: 'Anniversary date (annual family reminder)',
};

export const SUGGESTED_PROFILE_LANGUAGES = [
  'English',
  'Igbo',
  'Yoruba',
  'Hausa',
  'Nigerian Pidgin',
  'Swahili',
  'Amharic',
  'French',
  'Twi',
  'Zulu',
  'Arabic',
  'Portuguese',
];

export function safeFieldVisibilityLevel(val?: string | null): FieldVisibilityLevel {
  if (val === 'kin' || val === 'community' || val === 'private') return val;
  if (val === 'shared') return 'kin';
  if (val === 'public') return 'community';
  return 'private';
}

export function normalizeFieldVisibility(
  raw?: Partial<Record<PersonProfileFieldKey, string | null | undefined>> | null,
  legacyVisibility?: VisibilitySetting | null,
): PersonProfileFieldVisibilityMap {
  // Everything is private by default. If a record has an explicit fieldVisibility map,
  // normalize each key and leave omitted keys as 'private'.
  // Only fall back to legacy profile visibility when NO fieldVisibility map exists at all
  // AND legacyVisibility was explicitly shared/public by the user before per-field controls existed.
  const hasExplicitMap = Boolean(raw && typeof raw === 'object' && Object.keys(raw).length > 0);
  const legacyFallback: FieldVisibilityLevel =
    !hasExplicitMap && legacyVisibility === 'public'
      ? 'community'
      : !hasExplicitMap && legacyVisibility === 'shared'
        ? 'kin'
        : 'private';

  const result: PersonProfileFieldVisibilityMap = { ...DEFAULT_PROFILE_FIELD_VISIBILITY };
  for (const key of PROFILE_FIELD_KEYS) {
    if (hasExplicitMap && raw && key in raw) {
      result[key] = safeFieldVisibilityLevel(raw[key]);
    } else if (!hasExplicitMap && legacyFallback !== 'private') {
      // Even for legacy shared profiles, newly added personal fields (occupation, languages, etc.) stay private by default;
      // only photo, bio, currentCity, originSummary inherit legacy sharing unless set per-field.
      result[key] =
        key === 'photo' || key === 'bio' || key === 'currentCity' || key === 'originSummary'
          ? legacyFallback
          : 'private';
    } else {
      result[key] = 'private';
    }
  }
  return result;
}

export function deriveProfileVisibilityFromFields(
  fv: PersonProfileFieldVisibilityMap,
): VisibilitySetting {
  const levels = PROFILE_FIELD_KEYS.map((k) => fv[k]);
  if (levels.some((l) => l === 'community')) return 'public';
  if (levels.some((l) => l === 'kin')) return 'shared';
  return 'private';
}

export function normalizeLanguagesList(input?: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 40);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= 12) break;
  }
  return cleaned;
}

export function normalizeLifeHighlightsList(input?: unknown): LifeHighlightItem[] {
  if (!Array.isArray(input)) return [];
  const cleaned: LifeHighlightItem[] = [];
  const seenIds = new Set<string>();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Partial<LifeHighlightItem>;
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 120) : '';
    if (!title) continue;
    const rawId = typeof rec.id === 'string' ? rec.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) : '';
    const id = rawId || `hl_${cleaned.length + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const period = typeof rec.period === 'string' ? rec.period.trim().slice(0, 40) : '';
    const detail = typeof rec.detail === 'string' ? rec.detail.trim().slice(0, 400) : '';
    cleaned.push({ id, title, period, detail });
    if (cleaned.length >= 12) break;
  }
  return cleaned;
}

export function formatFieldVisibilityLabel(level: FieldVisibilityLevel): string {
  switch (level) {
    case 'kin':
      return 'Kin';
    case 'community':
      return 'Community';
    default:
      return 'Private';
  }
}

export function resolveInitialPhotoAudience(
  savedPhotoAudience: ProfileAudienceLevel | null | undefined,
  legacyPhotoVisibility: FieldVisibilityLevel,
): ProfileAudienceLevel {
  if (
    savedPhotoAudience === 'everyone' ||
    savedPhotoAudience === 'family_and_connections' ||
    savedPhotoAudience === 'family' ||
    savedPhotoAudience === 'only_me'
  ) {
    return savedPhotoAudience;
  }
  if (legacyPhotoVisibility === 'community') return 'everyone';
  if (legacyPhotoVisibility === 'kin') return 'family';
  return 'only_me';
}

export interface AudienceContext {
  connectedKinNames: string[];
  linkedCommunityNames: string[];
}

function formatNamePreview(names: string[], nounSingular: string, nounPlural: string): string {
  const count = names.length;
  if (count === 0) return `0 ${nounPlural}`;
  const preview = names.slice(0, 3).join(', ');
  const rest = count - Math.min(count, 3);
  const noun = count === 1 ? nounSingular : nounPlural;
  if (rest > 0) {
    return `${count} ${noun} (${preview}, +${rest} more)`;
  }
  return `${count} ${noun} (${preview})`;
}

/**
 * Plain-language sentence telling the owner literally who can see a given field right now.
 */
export function describeFieldAudience(
  level: FieldVisibilityLevel,
  context: AudienceContext,
): string {
  const kinCount = context.connectedKinNames.length;
  const communityCount = context.linkedCommunityNames.length;

  if (level === 'private') {
    return 'Only you can see this.';
  }

  if (level === 'kin') {
    if (kinCount === 0) {
      return 'Connected relatives only — 0 relatives have linked accounts yet, so only you see this right now.';
    }
    return `Visible to ${formatNamePreview(
      context.connectedKinNames,
      'connected relative',
      'connected relatives',
    )}.`;
  }

  // community
  const parts: string[] = [];
  if (kinCount > 0) {
    parts.push(
      formatNamePreview(context.connectedKinNames, 'connected relative', 'connected relatives'),
    );
  } else {
    parts.push('connected relatives (0 linked yet)');
  }

  if (communityCount > 0) {
    parts.push(
      `confirmed members of ${formatNamePreview(
        context.linkedCommunityNames,
        'community',
        'communities',
      )}`,
    );
  } else {
    parts.push('confirmed members of communities you link with (0 linked yet)');
  }

  return `Visible to ${parts.join(' and ')}. Never shown to public search engines.`;
}

export function isFieldVisibleInPreview(
  fieldLevel: FieldVisibilityLevel,
  previewAs: 'owner' | 'kin' | 'community',
): boolean {
  if (previewAs === 'owner') return true;
  if (previewAs === 'kin') return fieldLevel === 'kin' || fieldLevel === 'community';
  return fieldLevel === 'community';
}

export function normalizeIsoDateYmd(raw?: string | null): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 16);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return '';
  const [y, m, d] = trimmed.split('-').map((n) => Number(n));
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return '';
  if (y < 1900 || y > 2150 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return '';
  }
  return trimmed;
}

export function computeNextAnnualOccurrenceYmd(
  sourceYmd: string,
  referenceDate: Date = new Date(),
): string {
  const clean = normalizeIsoDateYmd(sourceYmd);
  if (!clean) return '';
  const [, monthStr, dayStr] = clean.split('-');
  const month = Number(monthStr);
  const day = Number(dayStr);

  const todayUtc = new Date(
    Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate()),
  );
  const currentYear = todayUtc.getUTCFullYear();

  const buildYearDate = (year: number) => {
    // Handle Feb 29 safely in non-leap years by observing on Feb 28
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (candidate.getUTCMonth() !== month - 1) {
      return new Date(Date.UTC(year, month - 1, 28));
    }
    return candidate;
  };

  let nextDt = buildYearDate(currentYear);
  if (nextDt.getTime() < todayUtc.getTime()) {
    nextDt = buildYearDate(currentYear + 1);
  }
  const y = nextDt.getUTCFullYear();
  const m = String(nextDt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(nextDt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatFriendlyDateYmd(ymd: string): string {
  const clean = normalizeIsoDateYmd(ymd);
  if (!clean) return ymd;
  const [y, m, d] = clean.split('-').map((n) => Number(n));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

