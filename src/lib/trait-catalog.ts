import type { TraitCatalogEntry, TraitCategory, UserTraitSelection } from '../types.ts';

/**
 * Allowed trait categories ONLY per GeoSmart brief.
 * Strictly excludes faith, belief, values, cause, and personality.
 */
export const TRAIT_CATEGORIES: readonly TraitCategory[] = [
  'talent',
  'hobby',
  'skill',
  'passion',
  'language',
  'sport',
  'craft',
] as const;

export const TRAIT_CATEGORY_LABELS: Record<TraitCategory, string> = {
  talent: 'Talent',
  hobby: 'Hobby',
  skill: 'Skill',
  passion: 'Passion',
  language: 'Language',
  sport: 'Sport',
  craft: 'Craft',
};

const TRAIT_CATEGORY_SET = new Set<string>(TRAIT_CATEGORIES);

export function isAllowedTraitCategory(val: unknown): val is TraitCategory {
  return typeof val === 'string' && TRAIT_CATEGORY_SET.has(val);
}

export function safeTraitCategory(val: unknown, fallback: TraitCategory = 'skill'): TraitCategory {
  if (isAllowedTraitCategory(val)) return val;
  return fallback;
}

/**
 * Normalizes a trait name or alias for resilient, low-friction matching.
 */
export function normalizeTraitTerm(raw: string): string {
  return raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const STARTER_TRAIT_CATALOG: TraitCatalogEntry[] = [
  // Talent
  {
    id: 'talent_singing',
    name: 'Singing',
    category: 'talent',
    aliases: ['vocals', 'vocalist', 'choir', 'choir singing', 'sing', 'song'],
    source: 'starter',
  },
  {
    id: 'talent_storytelling',
    name: 'Storytelling',
    category: 'talent',
    aliases: ['oral history', 'folktales', 'folklore', 'griot', 'oral storytelling', 'narrating'],
    source: 'starter',
  },
  {
    id: 'talent_public_speaking',
    name: 'Public Speaking',
    category: 'talent',
    aliases: ['oratory', 'mc', 'emcee', 'master of ceremonies', 'speechmaking'],
    source: 'starter',
  },
  {
    id: 'talent_drumming',
    name: 'Drumming',
    category: 'talent',
    aliases: ['talking drum', 'percussion', 'djembe', 'drummer', 'traditional drums'],
    source: 'starter',
  },
  {
    id: 'talent_acting',
    name: 'Acting & Drama',
    category: 'talent',
    aliases: ['acting', 'drama', 'theatre', 'theater', 'stage play', 'performing'],
    source: 'starter',
  },
  {
    id: 'talent_drawing',
    name: 'Drawing & Sketching',
    category: 'talent',
    aliases: ['drawing', 'sketching', 'illustration', 'portrait drawing', 'penciling'],
    source: 'starter',
  },

  // Hobby
  {
    id: 'hobby_gardening',
    name: 'Gardening',
    category: 'hobby',
    aliases: ['home garden', 'planting', 'growing vegetables', 'horticulture', 'flowers'],
    source: 'starter',
  },
  {
    id: 'hobby_cooking',
    name: 'Cooking & Baking',
    category: 'hobby',
    aliases: ['cooking', 'baking', 'culinary', 'home chef', 'pastry', 'recipes'],
    source: 'starter',
  },
  {
    id: 'hobby_reading',
    name: 'Reading',
    category: 'hobby',
    aliases: ['books', 'novels', 'literature', 'book club'],
    source: 'starter',
  },
  {
    id: 'hobby_photography',
    name: 'Photography',
    category: 'hobby',
    aliases: ['taking photos', 'camera', 'portraits', 'photojournalism'],
    source: 'starter',
  },
  {
    id: 'hobby_board_games',
    name: 'Board & Strategy Games',
    category: 'hobby',
    aliases: ['chess', 'ayo', 'oware', 'mancala', 'ludo', 'draughts', 'checkers'],
    source: 'starter',
  },
  {
    id: 'hobby_nature_walks',
    name: 'Nature & Hiking',
    category: 'hobby',
    aliases: ['hiking', 'nature walks', 'birdwatching', 'walking', 'outdoors'],
    source: 'starter',
  },

  // Skill
  {
    id: 'skill_carpentry',
    name: 'Carpentry & Woodworking',
    category: 'skill',
    aliases: ['carpentry', 'woodworking', 'joinery', 'furniture making', 'carpenter'],
    source: 'starter',
  },
  {
    id: 'skill_software',
    name: 'Software & Coding',
    category: 'skill',
    aliases: ['coding', 'programming', 'software engineering', 'web development', 'developer', 'tech'],
    source: 'starter',
  },
  {
    id: 'skill_healthcare',
    name: 'Nursing & Healthcare',
    category: 'skill',
    aliases: ['nursing', 'midwifery', 'first aid', 'caregiving', 'nurse', 'medicine'],
    source: 'starter',
  },
  {
    id: 'skill_farming',
    name: 'Farming & Agronomy',
    category: 'skill',
    aliases: ['farming', 'agriculture', 'crop farming', 'livestock', 'poultry', 'farmer'],
    source: 'starter',
  },
  {
    id: 'skill_teaching',
    name: 'Teaching & Tutoring',
    category: 'skill',
    aliases: ['teaching', 'tutoring', 'educator', 'lecturer', 'instructor', 'schoolteacher'],
    source: 'starter',
  },
  {
    id: 'skill_mechanics',
    name: 'Mechanics & Repair',
    category: 'skill',
    aliases: ['mechanic', 'auto repair', 'engine repair', 'fixing machines', 'electrical repair'],
    source: 'starter',
  },
  {
    id: 'skill_trade',
    name: 'Trade & Bookkeeping',
    category: 'skill',
    aliases: ['trading', 'bookkeeping', 'accounting', 'commerce', 'retail', 'merchant'],
    source: 'starter',
  },

  // Passion
  {
    id: 'passion_heritage',
    name: 'Family History & Roots',
    category: 'passion',
    aliases: ['genealogy', 'family history', 'ancestry', 'family tree', 'roots', 'lineage'],
    source: 'starter',
  },
  {
    id: 'passion_mentoring',
    name: 'Youth Mentoring',
    category: 'passion',
    aliases: ['mentoring', 'coaching youth', 'youth guidance', 'mentorship'],
    source: 'starter',
  },
  {
    id: 'passion_community_work',
    name: 'Community Building',
    category: 'passion',
    aliases: ['community organizing', 'town union', 'hometown association', 'diaspora organizing'],
    source: 'starter',
  },
  {
    id: 'passion_environment',
    name: 'Environmental Care',
    category: 'passion',
    aliases: ['tree planting', 'conservation', 'clean water', 'sustainability', 'climate care'],
    source: 'starter',
  },
  {
    id: 'passion_culture',
    name: 'Cultural Preservation',
    category: 'passion',
    aliases: ['traditions', 'customs', 'proverbs', 'cultural heritage', 'festivals'],
    source: 'starter',
  },
  {
    id: 'passion_music',
    name: 'Music & Rhythm',
    category: 'passion',
    aliases: ['traditional music', 'highlife', 'afrobeats', 'music appreciation', 'folk music'],
    source: 'starter',
  },

  // Language
  {
    id: 'language_english',
    name: 'English',
    category: 'language',
    aliases: ['english language', 'british english', 'american english'],
    source: 'starter',
  },
  {
    id: 'language_igbo',
    name: 'Igbo',
    category: 'language',
    aliases: ['asusu igbo', 'igbo language', 'anioma'],
    source: 'starter',
  },
  {
    id: 'language_yoruba',
    name: 'Yoruba',
    category: 'language',
    aliases: ['ede yoruba', 'yoruba language'],
    source: 'starter',
  },
  {
    id: 'language_hausa',
    name: 'Hausa',
    category: 'language',
    aliases: ['harshen hausa', 'hausa language'],
    source: 'starter',
  },
  {
    id: 'language_pidgin',
    name: 'Nigerian Pidgin',
    category: 'language',
    aliases: ['pidgin', 'naija pidgin', 'pidgin english'],
    source: 'starter',
  },
  {
    id: 'language_swahili',
    name: 'Swahili',
    category: 'language',
    aliases: ['kiswahili', 'swahili language'],
    source: 'starter',
  },
  {
    id: 'language_french',
    name: 'French',
    category: 'language',
    aliases: ['francais', 'french language'],
    source: 'starter',
  },
  {
    id: 'language_twi',
    name: 'Twi',
    category: 'language',
    aliases: ['akan', 'asante twi', 'akuapem twi'],
    source: 'starter',
  },
  {
    id: 'language_amharic',
    name: 'Amharic',
    category: 'language',
    aliases: ['amharic language', 'amarigna'],
    source: 'starter',
  },

  // Sport
  {
    id: 'sport_football',
    name: 'Football',
    category: 'sport',
    aliases: ['soccer', 'association football', 'futsal', 'five aside', '5 a side'],
    source: 'starter',
  },
  {
    id: 'sport_athletics',
    name: 'Running & Athletics',
    category: 'sport',
    aliases: ['running', 'track and field', 'jogging', 'marathon', 'sprinting', 'athletics'],
    source: 'starter',
  },
  {
    id: 'sport_basketball',
    name: 'Basketball',
    category: 'sport',
    aliases: ['hoops', 'bball', 'streetball'],
    source: 'starter',
  },
  {
    id: 'sport_table_tennis',
    name: 'Table Tennis',
    category: 'sport',
    aliases: ['ping pong', 'pingpong'],
    source: 'starter',
  },
  {
    id: 'sport_swimming',
    name: 'Swimming',
    category: 'sport',
    aliases: ['swim', 'lap swimming'],
    source: 'starter',
  },
  {
    id: 'sport_cycling',
    name: 'Cycling',
    category: 'sport',
    aliases: ['biking', 'bicycle', 'bike riding'],
    source: 'starter',
  },
  {
    id: 'sport_wrestling',
    name: 'Traditional Wrestling',
    category: 'sport',
    aliases: ['wrestling', 'dambe', 'mgba', 'grappling'],
    source: 'starter',
  },

  // Craft
  {
    id: 'craft_tailoring',
    name: 'Tailoring & Sewing',
    category: 'craft',
    aliases: ['tailoring', 'sewing', 'dressmaking', 'seamstress', 'fashion design', 'tailor'],
    source: 'starter',
  },
  {
    id: 'craft_weaving',
    name: 'Weaving',
    category: 'craft',
    aliases: ['basket weaving', 'cloth weaving', 'kente weaving', 'akwete weaving', 'aso oke', 'loom'],
    source: 'starter',
  },
  {
    id: 'craft_beadwork',
    name: 'Beadwork & Jewelry',
    category: 'craft',
    aliases: ['beading', 'beadwork', 'jewelry making', 'bead making', 'traditional beads'],
    source: 'starter',
  },
  {
    id: 'craft_pottery',
    name: 'Pottery & Ceramics',
    category: 'craft',
    aliases: ['pottery', 'clay work', 'ceramics', 'clay pots'],
    source: 'starter',
  },
  {
    id: 'craft_carving',
    name: 'Wood Carving',
    category: 'craft',
    aliases: ['carving', 'woodwork carving', 'sculpting', 'mask carving'],
    source: 'starter',
  },
  {
    id: 'craft_leatherwork',
    name: 'Leatherwork & Cobbling',
    category: 'craft',
    aliases: ['leatherwork', 'shoemaking', 'cobbler', 'bag making', 'sandal making'],
    source: 'starter',
  },
  {
    id: 'craft_hair_braiding',
    name: 'Hair Braiding & Styling',
    category: 'craft',
    aliases: ['braiding', 'plaiting', 'hairstyling', 'weaving hair', 'loc styling'],
    source: 'starter',
  },
];

export interface TraitCatalogMatch {
  matchedVia: 'exact' | 'alias';
  matchedTerm: string;
  entry: TraitCatalogEntry;
}

/**
 * Merges the built-in starter catalog with admin-approved catalog items
 * stored in Firestore `/traitCatalog`. Remote items with the same `id` override
 * (e.g. merged aliases or deactivation), and new entries are appended.
 */
export function mergeTraitCatalog(remoteEntries: TraitCatalogEntry[]): TraitCatalogEntry[] {
  const byId = new Map<string, TraitCatalogEntry>();
  for (const starter of STARTER_TRAIT_CATALOG) {
    byId.set(starter.id, {
      ...starter,
      aliases: [...starter.aliases],
    });
  }

  for (const remote of remoteEntries) {
    if (!isAllowedTraitCategory(remote.category)) continue;
    const existing = byId.get(remote.id);
    if (remote.active === false) {
      byId.delete(remote.id);
      continue;
    }
    if (existing) {
      const mergedAliases = Array.from(
        new Set([
          ...existing.aliases,
          ...remote.aliases.map((a) => a.trim()).filter(Boolean),
        ]),
      ).slice(0, 24);
      byId.set(remote.id, {
        ...existing,
        name: remote.name.trim() || existing.name,
        category: remote.category,
        aliases: mergedAliases,
        source: 'catalog',
        active: true,
      });
    } else {
      byId.set(remote.id, {
        id: remote.id,
        name: remote.name.trim(),
        category: remote.category,
        aliases: Array.from(new Set(remote.aliases.map((a) => a.trim()).filter(Boolean))).slice(0, 24),
        source: 'catalog',
        active: true,
      });
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Matches a typed term against canonical trait names first, then aliases.
 */
export function matchTraitInCatalog(
  rawTerm: string,
  catalog: TraitCatalogEntry[],
): TraitCatalogMatch | null {
  const normalized = normalizeTraitTerm(rawTerm);
  if (!normalized) return null;

  for (const entry of catalog) {
    if (normalizeTraitTerm(entry.name) === normalized) {
      return {
        matchedVia: 'exact',
        matchedTerm: entry.name,
        entry,
      };
    }
  }

  for (const entry of catalog) {
    for (const alias of entry.aliases) {
      if (normalizeTraitTerm(alias) === normalized) {
        return {
          matchedVia: 'alias',
          matchedTerm: alias,
          entry,
        };
      }
    }
  }

  return null;
}

export function filterTraitCatalog(
  catalog: TraitCatalogEntry[],
  query: string,
  categoryFilter: TraitCategory | 'all' = 'all',
): TraitCatalogEntry[] {
  const q = normalizeTraitTerm(query);
  return catalog.filter((entry) => {
    if (categoryFilter !== 'all' && entry.category !== categoryFilter) {
      return false;
    }
    if (!q) return true;
    if (normalizeTraitTerm(entry.name).includes(q)) return true;
    return entry.aliases.some((alias) => normalizeTraitTerm(alias).includes(q));
  });
}

export function normalizeUserTraitsList(input?: unknown): UserTraitSelection[] {
  if (!Array.isArray(input)) return [];
  const cleaned: UserTraitSelection[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();

  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Partial<UserTraitSelection>;
    if (!isAllowedTraitCategory(rec.category)) continue;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
    if (!name) continue;
    const rawId =
      typeof rec.id === 'string'
        ? rec.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
        : '';
    const id = rawId || `trait_${normalizeTraitTerm(name).replace(/\s+/g, '_').slice(0, 48)}`;
    const normName = normalizeTraitTerm(name);
    if (!id || seenIds.has(id) || seenNames.has(normName)) continue;
    seenIds.add(id);
    seenNames.add(normName);
    cleaned.push({
      id,
      name,
      category: rec.category,
    });
    if (cleaned.length >= 24) break;
  }

  return cleaned;
}
