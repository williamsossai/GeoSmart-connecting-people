import type {
  CommunityDiscovery,
  PlaceWithConnection,
  Release2CommunityKind,
} from '../types.ts';

const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'united states',
  us: 'united states',
  'u s a': 'united states',
  'u s': 'united states',
  'united states of america': 'united states',
  america: 'united states',
  uk: 'united kingdom',
  'u k': 'united kingdom',
  britain: 'united kingdom',
  'great britain': 'united kingdom',
  england: 'united kingdom',
  scotland: 'united kingdom',
  wales: 'united kingdom',
  ng: 'nigeria',
  naija: 'nigeria',
  gh: 'ghana',
  ke: 'kenya',
  za: 'south africa',
  rsa: 'south africa',
  drc: 'democratic republic of the congo',
  'dr congo': 'democratic republic of the congo',
  'congo kinshasa': 'democratic republic of the congo',
  'cote d ivoire': 'cote divoire',
  'ivory coast': 'cote divoire',
  uae: 'united arab emirates',
};

const RESIDENCE_STOPWORDS = new Set(['state', 'region', 'province', 'district', 'lga', 'town', 'village', 'city', 'clan', 'community', 'association', 'union', 'of', 'the']);

export function normalizeLocationText(text?: string | null): string {
  if (!text) return '';
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[-_/.,()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCountryKey(country?: string | null): string {
  const norm = normalizeLocationText(country);
  if (!norm) return '';
  return COUNTRY_ALIASES[norm] || norm;
}

export function buildPhoneticKey(text?: string | null): string {
  const norm = normalizeLocationText(text);
  if (!norm) return '';
  let compact = norm.replace(/\s+/g, '');
  // Common spelling & phonetic equivalents across heritage place names
  compact = compact
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'kw')
    .replace(/ck/g, 'k')
    .replace(/dj/g, 'j')
    .replace(/gb/g, 'b')
    .replace(/kp/g, 'p')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/dh/g, 'd')
    .replace(/th/g, 't')
    .replace(/bh/g, 'b')
    .replace(/wh/g, 'w')
    .replace(/q/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c(?!h)/g, 'k')
    .replace(/y/g, 'i')
    .replace(/z/g, 's')
    .replace(/ee|ea|ei/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/ae|ai/g, 'e')
    .replace(/(.)\1+/g, '$1');
  return compact;
}

function editDistanceBounded(a: string, b: string, maxDist = 2): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    let rowMin = maxDist + 1;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + cost);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[m][n];
}

function getMeaningfulTokens(text?: string | null): string[] {
  const norm = normalizeLocationText(text);
  if (!norm) return [];
  const raw = norm.split(' ').filter((w) => w.length >= 2);
  const meaningful = raw.filter((w) => !RESIDENCE_STOPWORDS.has(w));
  return meaningful.length > 0 ? meaningful : raw;
}

function tokenVariantMatch(aRaw: string, bRaw: string): 'exact' | 'variant' | 'prefix' | null {
  const a = normalizeLocationText(aRaw).replace(/\s+/g, '');
  const b = normalizeLocationText(bRaw).replace(/\s+/g, '');
  if (!a || !b) return null;
  if (a === b) return 'exact';

  const pa = buildPhoneticKey(aRaw);
  const pb = buildPhoneticKey(bRaw);
  if (pa && pb && pa === pb) return 'variant';

  const minLen = Math.min(a.length, b.length);
  if (minLen >= 3 && (a.startsWith(b) || b.startsWith(a))) {
    // Require close length or prefix intent
    if (Math.abs(a.length - b.length) <= 3 || minLen >= 4) {
      return 'prefix';
    }
  }

  const maxAllowed = Math.min(pa.length, pb.length) >= 6 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0;
  if (maxAllowed > 0) {
    if (editDistanceBounded(a, b, maxAllowed) <= maxAllowed) return 'variant';
    if (pa && pb && editDistanceBounded(pa, pb, maxAllowed) <= maxAllowed) return 'variant';
  }
  return null;
}

export function locationsVariantMatch(aText?: string | null, bText?: string | null): boolean {
  const aNorm = normalizeLocationText(aText);
  const bNorm = normalizeLocationText(bText);
  if (!aNorm || !bNorm) return false;
  if (tokenVariantMatch(aNorm, bNorm) !== null) return true;

  const aTokens = getMeaningfulTokens(aNorm);
  const bTokens = getMeaningfulTokens(bNorm);
  if (aTokens.length === 0 || bTokens.length === 0) return false;

  const shorter = aTokens.length <= bTokens.length ? aTokens : bTokens;
  const longer = aTokens.length <= bTokens.length ? bTokens : aTokens;
  return shorter.every((st) => longer.some((lt) => tokenVariantMatch(st, lt) !== null));
}

export function buildCommunitySearchTerms(input: {
  name: string;
  country: string;
  region?: string | null;
  district?: string | null;
  village?: string | null;
}): string[] {
  const fields = [input.name, input.village, input.district, input.region, input.country];
  const terms: string[] = [];
  const seen = new Set<string>();

  const pushTerm = (value: string) => {
    const clean = value.trim().slice(0, 64);
    if (!clean || seen.has(clean) || terms.length >= 24) return;
    seen.add(clean);
    terms.push(clean);
  };

  for (const f of fields) {
    const norm = normalizeLocationText(f);
    if (!norm) continue;
    pushTerm(norm);
    const compact = norm.replace(/\s+/g, '');
    if (compact !== norm) pushTerm(compact);
    for (const tok of norm.split(' ')) {
      if (tok.length >= 2) pushTerm(tok);
    }
    const ph = buildPhoneticKey(norm);
    if (ph && ph.length >= 2) pushTerm(`ph_${ph}`);
  }

  const countryAlias = normalizeCountryKey(input.country);
  if (countryAlias) pushTerm(countryAlias);

  if (terms.length === 0) {
    pushTerm('community');
  }
  return terms.slice(0, 24);
}

export interface CommunityDiscoverySearchHit {
  community: CommunityDiscovery;
  score: number;
  matchedFields: string[];
  matchKind: 'exact' | 'variant' | 'partial';
}

export function searchCommunities(
  discoveries: CommunityDiscovery[],
  queryText: string,
  kindFilter: Release2CommunityKind | 'all' = 'all',
): CommunityDiscoverySearchHit[] {
  const filteredByKind = discoveries.filter(
    (c) => kindFilter === 'all' || c.communityKind === kindFilter,
  );
  const normQuery = normalizeLocationText(queryText);
  if (!normQuery) {
    return [...filteredByKind]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((community) => ({
        community,
        score: 1,
        matchedFields: [],
        matchKind: 'exact',
      }));
  }

  const queryCountry = normalizeCountryKey(normQuery);
  const queryCompact = normQuery.replace(/\s+/g, '');
  const queryPhonetic = buildPhoneticKey(normQuery);
  const queryTokens = normQuery.split(' ').filter((t) => t.length >= 1);

  const hits: CommunityDiscoverySearchHit[] = [];

  for (const community of filteredByKind) {
    const fieldEntries: Array<{ key: string; value: string; weight: number }> = [
      { key: 'name', value: community.name, weight: 1.3 },
      { key: 'village', value: community.village, weight: 1.25 },
      { key: 'district', value: community.district, weight: 1.15 },
      { key: 'region', value: community.region, weight: 1.1 },
      { key: 'country', value: community.country, weight: 1.05 },
    ].filter((entry) => Boolean(entry.value && entry.value.trim()));

    const matchedFields = new Set<string>();
    let bestRank: 'exact' | 'variant' | 'partial' = 'partial';
    let bestScore = 0;

    // 1) Whole-query phrase or country alias check across any single field
    for (const entry of fieldEntries) {
      const fNorm = normalizeLocationText(entry.value);
      const fCompact = fNorm.replace(/\s+/g, '');
      const fPhonetic = buildPhoneticKey(entry.value);
      const fCountry = entry.key === 'country' ? normalizeCountryKey(entry.value) : '';

      if (fNorm === normQuery || fCompact === queryCompact || (fCountry && fCountry === queryCountry)) {
        matchedFields.add(entry.key);
        bestRank = 'exact';
        bestScore = Math.max(bestScore, 100 * entry.weight);
      } else if (fPhonetic && queryPhonetic && fPhonetic === queryPhonetic) {
        matchedFields.add(entry.key);
        if (bestRank !== 'exact') bestRank = 'variant';
        bestScore = Math.max(bestScore, 88 * entry.weight);
      } else if (normQuery.length >= 2 && (fNorm.includes(normQuery) || fCompact.includes(queryCompact))) {
        matchedFields.add(entry.key);
        bestScore = Math.max(bestScore, (fNorm.startsWith(normQuery) ? 84 : 74) * entry.weight);
      } else if (queryCompact.length >= 4) {
        const distRaw = editDistanceBounded(fCompact, queryCompact, queryCompact.length >= 7 ? 2 : 1);
        const distPh = editDistanceBounded(fPhonetic, queryPhonetic, queryPhonetic.length >= 6 ? 2 : 1);
        const minDist = Math.min(distRaw, distPh);
        if (minDist <= (queryCompact.length >= 7 ? 2 : 1)) {
          matchedFields.add(entry.key);
          if (bestRank !== 'exact') bestRank = 'variant';
          bestScore = Math.max(bestScore, (minDist <= 1 ? 78 : 66) * entry.weight);
        }
      }
    }

    // 2) Multi-token query match (e.g. "Ibusa Nigeria" or "Owerre Imo")
    if (queryTokens.length > 0) {
      let matchedTokensCount = 0;
      let tokenScoreSum = 0;

      for (const qt of queryTokens) {
        let qtBest = 0;
        let qtField = '';
        const qtCountry = normalizeCountryKey(qt);

        for (const entry of fieldEntries) {
          const candTokens = normalizeLocationText(entry.value).split(' ').filter(Boolean);
          if (entry.key === 'country' && normalizeCountryKey(entry.value) === qtCountry) {
            qtBest = Math.max(qtBest, 90 * entry.weight);
            qtField = entry.key;
            continue;
          }
          for (const ct of candTokens) {
            const matchType = tokenVariantMatch(qt, ct);
            if (matchType === 'exact') {
              const s = 92 * entry.weight;
              if (s > qtBest) {
                qtBest = s;
                qtField = entry.key;
              }
            } else if (matchType === 'variant') {
              const s = 78 * entry.weight;
              if (s > qtBest) {
                qtBest = s;
                qtField = entry.key;
                if (bestRank === 'partial') bestRank = 'variant';
              }
            } else if (matchType === 'prefix' || (qt.length >= 3 && ct.includes(qt))) {
              const s = 68 * entry.weight;
              if (s > qtBest) {
                qtBest = s;
                qtField = entry.key;
              }
            }
          }
        }

        if (qtBest > 0) {
          matchedTokensCount += 1;
          tokenScoreSum += qtBest;
          if (qtField) matchedFields.add(qtField);
        }
      }

      if (matchedTokensCount === queryTokens.length) {
        const avg = tokenScoreSum / queryTokens.length;
        bestScore = Math.max(bestScore, avg + (queryTokens.length > 1 ? 8 : 0));
      }
    }

    if (bestScore > 0) {
      hits.push({
        community,
        score: Math.round(bestScore * 10) / 10,
        matchedFields: Array.from(matchedFields),
        matchKind: bestRank,
      });
    }
  }

  return hits.sort((a, b) => b.score - a.score || a.community.name.localeCompare(b.community.name));
}

const HOME_PLACE_PRIORITY: Record<string, number> = {
  origin: 1,
  family_ancestral: 2,
  birthplace: 3,
  birth: 3,
  childhood: 4,
  other: 5,
  study: 6,
  work: 7,
  frequent_visit: 8,
};

export function isEligiblePrimaryHomePlace(place: Pick<PlaceWithConnection, 'connectionType'>): boolean {
  return place.connectionType !== 'residence';
}

export function resolvePrimaryHomePlace(
  places: PlaceWithConnection[],
  primaryHomePlaceId?: string | null,
): PlaceWithConnection | null {
  const eligible = places.filter(isEligiblePrimaryHomePlace);
  if (eligible.length === 0) return null;

  if (primaryHomePlaceId) {
    const explicit = eligible.find((p) => p.docId === primaryHomePlaceId || String(p.id) === primaryHomePlaceId);
    if (explicit) return explicit;
  }

  return [...eligible].sort((a, b) => {
    const pa = HOME_PLACE_PRIORITY[a.connectionType] ?? 99;
    const pb = HOME_PLACE_PRIORITY[b.connectionType] ?? 99;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name);
  })[0];
}

export function formatHomePlaceSummary(place: PlaceWithConnection): string {
  const parts = [
    place.villageLocality || place.townCity || place.name,
    place.districtLga && place.districtLga !== place.name ? place.districtLga : '',
    place.stateRegion || '',
    place.country,
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean);
  return Array.from(new Set(parts)).join(', ');
}

export function doesPrimaryHomePlaceMatchCommunity(
  homePlace: PlaceWithConnection | null,
  community: Pick<CommunityDiscovery, 'name' | 'communityKind' | 'country' | 'region' | 'district' | 'village'>,
): { matches: boolean; reason: string; matchedOn?: string } {
  if (!homePlace) {
    return {
      matches: false,
      reason: 'Add a primary home place in Places before joining or proposing a community (residence places stay separate).',
    };
  }
  if (!isEligiblePrimaryHomePlace(homePlace)) {
    return {
      matches: false,
      reason: 'Residence places stay separate. Choose an origin, ancestral, or birthplace record as your primary home place.',
    };
  }

  const homeCountry = normalizeCountryKey(homePlace.country);
  const commCountry = normalizeCountryKey(community.country);
  const countryMatches =
    Boolean(homeCountry && commCountry) &&
    (homeCountry === commCountry || tokenVariantMatch(homeCountry, commCountry) !== null);

  if (!countryMatches) {
    return {
      matches: false,
      reason: `Your primary home place is in ${homePlace.country}, so it does not match ${community.country}.`,
    };
  }

  const homeRegions = [homePlace.stateRegion, homePlace.districtLga].filter(Boolean) as string[];
  const homeLocalities = [
    homePlace.villageLocality,
    homePlace.townCity,
    homePlace.name,
    homePlace.districtLga,
  ].filter(Boolean) as string[];

  const hasCommunityVillage = Boolean(community.village?.trim());
  const hasCommunityDistrict = Boolean(community.district?.trim());
  const hasCommunityRegion = Boolean(community.region?.trim());

  const villageMatches =
    hasCommunityVillage &&
    homeLocalities.some((loc) => locationsVariantMatch(community.village, loc));

  const districtMatches =
    hasCommunityDistrict &&
    [...homeLocalities, ...homeRegions].some((loc) => locationsVariantMatch(community.district, loc));

  const regionMatches =
    hasCommunityRegion &&
    [...homeRegions, homePlace.name].some((loc) => locationsVariantMatch(community.region, loc));

  const regionContradicts =
    hasCommunityRegion &&
    Boolean(homePlace.stateRegion?.trim()) &&
    !locationsVariantMatch(community.region, homePlace.stateRegion);

  const nameMatchesHome = homeLocalities.some((loc) => locationsVariantMatch(community.name, loc));

  if (villageMatches && !regionContradicts) {
    return {
      matches: true,
      matchedOn: `${community.village}, ${community.country}`,
      reason: 'Matches your primary home village/town and country.',
    };
  }

  if (villageMatches && regionContradicts && districtMatches) {
    return {
      matches: true,
      matchedOn: `${community.village}, ${community.district}, ${community.country}`,
      reason: 'Matches your primary home village, district, and country.',
    };
  }

  if (!hasCommunityVillage && districtMatches && !regionContradicts) {
    return {
      matches: true,
      matchedOn: `${community.district}, ${community.country}`,
      reason: 'Matches your primary home district and country.',
    };
  }

  if (!hasCommunityVillage && !hasCommunityDistrict && regionMatches) {
    return {
      matches: true,
      matchedOn: `${community.region}, ${community.country}`,
      reason: 'Matches your primary home region and country.',
    };
  }

  if (!hasCommunityVillage && !hasCommunityDistrict && !hasCommunityRegion && nameMatchesHome) {
    return {
      matches: true,
      matchedOn: `${community.name}, ${community.country}`,
      reason: 'Matches your primary home place name and country.',
    };
  }

  const homeSummary = formatHomePlaceSummary(homePlace);
  const commTarget = [community.village, community.district, community.region, community.country]
    .filter(Boolean)
    .join(', ');

  return {
    matches: false,
    reason: `Your primary home place (${homeSummary}) does not match ${commTarget || community.name}. Update your primary home place in Places if this is your home community.`,
  };
}
