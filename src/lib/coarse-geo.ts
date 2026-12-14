/**
 * Coarse community/ward-level geographic utilities for the Community Heritage Map.
 *
 * GeoSmart policy:
 * - Origin links exist strictly at community or ward level, never individual houses,
 *   streets, compounds, or personal GPS coordinates.
 * - All stored coordinates are rounded to 1 decimal place (~11 km coarse grid)
 *   before persistence or display.
 */

export type HeritageViewportId =
  | 'global'
  | 'africa'
  | 'west_central_africa'
  | 'east_southern_africa'
  | 'europe'
  | 'americas';

export interface HeritageMapViewport {
  id: HeritageViewportId;
  label: string;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export const HERITAGE_MAP_VIEWPORTS: HeritageMapViewport[] = [
  { id: 'global', label: 'World', minLat: -56, maxLat: 72, minLng: -135, maxLng: 155 },
  { id: 'africa', label: 'Africa', minLat: -36, maxLat: 38, minLng: -20, maxLng: 53 },
  { id: 'west_central_africa', label: 'West & Central Africa', minLat: -14, maxLat: 20, minLng: -18, maxLng: 28 },
  { id: 'east_southern_africa', label: 'East & Southern Africa', minLat: -35, maxLat: 16, minLng: 12, maxLng: 52 },
  { id: 'europe', label: 'Europe & UK', minLat: 35, maxLat: 62, minLng: -12, maxLng: 32 },
  { id: 'americas', label: 'Americas', minLat: -52, maxLat: 62, minLng: -130, maxLng: -34 },
];

export function roundCoarseCoord(value: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, value));
  return Math.round(clamped * 10) / 10;
}

export function roundLat(lat: number): number {
  return roundCoarseCoord(lat, -85, 85);
}

export function roundLng(lng: number): number {
  return roundCoarseCoord(lng, -180, 180);
}

const INDIVIDUAL_ADDRESS_KEYWORDS_RE =
  /\b(street|st\.?|road|rd\.?|avenue|ave\.?|boulevard|blvd\.?|lane|ln\.?|drive|dr\.?|alley|crescent|court|ct\.?|flat\s*\d+|apt\.?\s*\d+|apartment|suite\s*\d+|house\s*(no\.?|number|#)?\s*\d+|plot\s*(no\.?|#)?\s*\d+|compound\s*(no\.?|#)?\s*\d+|door\s*\d+|unit\s*\d+|postcode|postal\s*code|zip\s*code|p\.?o\.?\s*box|latitude|longitude|gps)\b/i;

const LEADING_HOUSE_NUMBER_RE = /^\s*\d{1,5}[a-z]?\s+[a-z]{2,}/i;
const RAW_COORDINATE_PAIR_RE = /-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}/;

export function validateWardOrCommunityOriginText(input: {
  originPlaceName: string;
  originWardOrArea?: string;
  originDistrict?: string;
  originRegion?: string;
  originCountry: string;
  communityWard?: string;
}): { valid: true; reason?: string } | { valid: false; reason: string } {
  const fields: Array<{ label: string; value: string }> = [
    { label: 'Origin community / settlement', value: input.originPlaceName || '' },
    { label: 'Origin ward or area', value: input.originWardOrArea || '' },
    { label: 'Origin district', value: input.originDistrict || '' },
    { label: 'Origin region', value: input.originRegion || '' },
    { label: 'Destination community ward', value: input.communityWard || '' },
  ];

  for (const field of fields) {
    const trimmed = field.value.trim();
    if (!trimmed) continue;
    if (RAW_COORDINATE_PAIR_RE.test(trimmed)) {
      return {
        valid: false,
        reason: `${field.label} cannot contain exact GPS coordinates. Heritage links operate at community or ward level only.`,
      };
    }
    if (INDIVIDUAL_ADDRESS_KEYWORDS_RE.test(trimmed) || LEADING_HOUSE_NUMBER_RE.test(trimmed)) {
      return {
        valid: false,
        reason: `${field.label} must name a community, village, town, or ward—never a street address, house number, compound, or postal code.`,
      };
    }
  }

  if (!input.originPlaceName.trim() || !input.originCountry.trim()) {
    return {
      valid: false,
      reason: 'Origin community name and country are required.',
    };
  }

  return { valid: true };
}

/**
 * Coarse centroids rounded to 1 decimal place (~11 km resolution) for community,
 * regional, and country fallback resolution when API lookup is offline or partial.
 */
const COARSE_PLACE_GAZETTEER: Record<string, [number, number]> = {
  // Specific Nigerian & West African heritage communities / regions
  'delta|nigeria': [5.7, 5.9],
  'asaba|nigeria': [6.2, 6.7],
  'oshimili|nigeria': [6.2, 6.7],
  'warri|nigeria': [5.5, 5.8],
  'ughelli|nigeria': [5.5, 6.0],
  'benin|nigeria': [6.3, 5.6],
  'edo|nigeria': [6.6, 5.9],
  'lagos|nigeria': [6.5, 3.4],
  'abuja|nigeria': [9.1, 7.5],
  'enugu|nigeria': [6.5, 7.5],
  'anambra|nigeria': [6.2, 7.1],
  'imo|nigeria': [5.5, 7.0],
  'rivers|nigeria': [4.8, 7.0],
  'oyo|nigeria': [7.8, 3.9],
  'kano|nigeria': [12.0, 8.5],
  'kaduna|nigeria': [10.5, 7.4],
  'accra|ghana': [5.6, -0.2],
  'kumasi|ghana': [6.7, -1.6],
  'ashanti|ghana': [6.7, -1.6],
  'cape coast|ghana': [5.1, -1.2],
  'abomey|benin': [7.2, 2.0],
  'cotonou|benin': [6.4, 2.4],
  'lome|togo': [6.1, 1.2],
  'dakar|senegal': [14.7, -17.4],
  'freetown|sierra leone': [8.5, -13.2],
  'monrovia|liberia': [6.3, -10.8],
  'abidjan|cote divoire': [5.3, -4.0],
  'yaounde|cameroon': [3.9, 11.5],
  'douala|cameroon': [4.1, 9.7],
  'bamenda|cameroon': [6.0, 10.2],
  // East, Central & Southern Africa
  'nairobi|kenya': [-1.3, 36.8],
  'kisumu|kenya': [-0.1, 34.8],
  'mombasa|kenya': [-4.0, 39.7],
  'kampala|uganda': [0.3, 32.6],
  'kigali|rwanda': [-1.9, 30.1],
  'addis ababa|ethiopia': [9.0, 38.7],
  'dar es salaam|tanzania': [-6.8, 39.3],
  'kinshasa|democratic republic of the congo': [-4.3, 15.3],
  'lusaka|zambia': [-15.4, 28.3],
  'harare|zimbabwe': [-17.8, 31.0],
  'johannesburg|south africa': [-26.2, 28.0],
  'cape town|south africa': [-33.9, 18.4],
  'durban|south africa': [-29.9, 31.0],
  // Europe, Americas & Diaspora Hubs
  'london|united kingdom': [51.5, -0.1],
  'manchester|united kingdom': [53.5, -2.2],
  'birmingham|united kingdom': [52.5, -1.9],
  'paris|france': [48.9, 2.4],
  'brussels|belgium': [50.8, 4.4],
  'amsterdam|netherlands': [52.4, 4.9],
  'berlin|germany': [52.5, 13.4],
  'new york|united states': [40.7, -74.0],
  'houston|united states': [29.8, -95.4],
  'atlanta|united states': [33.7, -84.4],
  'washington|united states': [38.9, -77.0],
  'toronto|canada': [43.7, -79.4],
  'montreal|canada': [45.5, -73.6],
  'kingston|jamaica': [18.0, -76.8],
  'bridgetown|barbados': [13.1, -59.6],
  'port of spain|trinidad and tobago': [10.7, -61.5],
  'salvador|brazil': [-13.0, -38.5],
  'rio de janeiro|brazil': [-22.9, -43.2],
};

const COARSE_COUNTRY_GAZETTEER: Record<string, [number, number]> = {
  nigeria: [9.1, 8.7],
  ghana: [7.9, -1.0],
  benin: [9.3, 2.3],
  togo: [8.6, 0.8],
  cameroon: [7.4, 12.4],
  senegal: [14.5, -14.5],
  'sierra leone': [8.5, -11.8],
  liberia: [6.4, -9.4],
  gambia: [13.4, -15.3],
  "cote d'ivoire": [7.5, -5.5],
  'ivory coast': [7.5, -5.5],
  mali: [17.6, -4.0],
  niger: [17.6, 8.1],
  chad: [15.5, 18.7],
  kenya: [-0.0, 37.9],
  uganda: [1.4, 32.3],
  tanzania: [-6.4, 34.9],
  rwanda: [-1.9, 29.9],
  burundi: [-3.4, 29.9],
  ethiopia: [9.1, 40.5],
  eritrea: [15.2, 39.8],
  somalia: [5.2, 46.2],
  sudan: [12.9, 30.2],
  'south sudan': [6.9, 31.3],
  egypt: [26.8, 30.8],
  morocco: [31.8, -7.1],
  algeria: [28.0, 1.7],
  tunisia: [33.9, 9.5],
  angola: [-11.2, 17.9],
  'democratic republic of the congo': [-4.0, 21.8],
  congo: [-0.2, 15.8],
  gabon: [-0.8, 11.6],
  zambia: [-13.1, 27.8],
  zimbabwe: [-19.0, 29.2],
  malawi: [-13.3, 34.3],
  mozambique: [-18.7, 35.5],
  botswana: [-22.3, 24.7],
  namibia: [-22.9, 18.5],
  'south africa': [-30.6, 22.9],
  madagascar: [-18.8, 46.9],
  'united kingdom': [54.0, -2.0],
  uk: [54.0, -2.0],
  ireland: [53.4, -8.2],
  france: [46.2, 2.2],
  germany: [51.2, 10.4],
  netherlands: [52.1, 5.3],
  belgium: [50.5, 4.5],
  spain: [40.5, -3.7],
  portugal: [39.4, -8.2],
  italy: [41.9, 12.6],
  switzerland: [46.8, 8.2],
  sweden: [60.1, 18.6],
  norway: [60.5, 8.5],
  'united states': [39.8, -98.6],
  usa: [39.8, -98.6],
  canada: [56.1, -106.3],
  mexico: [23.6, -102.6],
  jamaica: [18.1, -77.3],
  barbados: [13.2, -59.5],
  'trinidad and tobago': [10.7, -61.2],
  haiti: [19.0, -72.3],
  cuba: [21.5, -77.8],
  brazil: [-14.2, -51.9],
  colombia: [4.6, -74.3],
  india: [20.6, 79.0],
  pakistan: [30.4, 69.3],
  bangladesh: [23.7, 90.4],
  china: [35.9, 104.2],
  japan: [36.2, 138.3],
  philippines: [12.9, 121.8],
  indonesia: [-0.8, 113.9],
  australia: [-25.3, 133.8],
  'new zealand': [-40.9, 174.9],
};

function normGeoKey(s?: string): string {
  return (s || '')
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/\s+/g, ' ');
}

export function resolveCoarseCentroidFallback(query: {
  country?: string;
  region?: string;
  district?: string;
  place?: string;
}): { lat: number; lng: number } {
  const cKey = normGeoKey(query.country);
  const candidates = [query.place, query.district, query.region]
    .map(normGeoKey)
    .filter(Boolean);

  for (const cand of candidates) {
    const exact = COARSE_PLACE_GAZETTEER[`${cand}|${cKey}`];
    if (exact) return { lat: roundLat(exact[0]), lng: roundLng(exact[1]) };
    const partial = Object.entries(COARSE_PLACE_GAZETTEER).find(([key]) => {
      const [p, c] = key.split('|');
      return c === cKey && (cand.includes(p) || p.includes(cand));
    });
    if (partial) return { lat: roundLat(partial[1][0]), lng: roundLng(partial[1][1]) };
  }

  if (COARSE_COUNTRY_GAZETTEER[cKey]) {
    const [la, ln] = COARSE_COUNTRY_GAZETTEER[cKey];
    return { lat: roundLat(la), lng: roundLng(ln) };
  }
  const fuzzyCountry = Object.entries(COARSE_COUNTRY_GAZETTEER).find(
    ([c]) => cKey && (c.includes(cKey) || cKey.includes(c)),
  );
  if (fuzzyCountry) {
    return { lat: roundLat(fuzzyCountry[1][0]), lng: roundLng(fuzzyCountry[1][1]) };
  }

  // Deterministic coarse landmass fallback in Atlantic/West African shelf (never 0,0)
  return { lat: 6.5, lng: 3.4 };
}

export async function resolveCoarseLocationCentroid(query: {
  country: string;
  region?: string;
  district?: string;
  place?: string;
}): Promise<{ lat: number; lng: number }> {
  const c = (query.country || '').trim();
  if (!c) return resolveCoarseCentroidFallback(query);

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const params = new URLSearchParams({ country: c });
      if (query.region?.trim()) params.set('region', query.region.trim());
      if (query.district?.trim()) params.set('district', query.district.trim());
      if (query.place?.trim()) params.set('place', query.place.trim());
      const res = await fetch(`/api/locations/centroid?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        if (typeof json?.lat === 'number' && typeof json?.lng === 'number') {
          return { lat: roundLat(json.lat), lng: roundLng(json.lng) };
        }
      }
    } catch {
      // Offline / sandbox fallback handled cleanly below
    }
  }

  return resolveCoarseCentroidFallback(query);
}

/**
 * Simplified low-vertex landmass polygons ([lng, lat]) for lightweight offline SVG cartography.
 */
export const WORLD_LANDMASS_POLYGONS: Array<{ id: string; points: Array<[number, number]> }> = [
  {
    id: 'north_america',
    points: [
      [-168, 66], [-156, 71], [-135, 70], [-115, 70], [-95, 73], [-80, 72], [-65, 62],
      [-55, 52], [-67, 45], [-75, 36], [-81, 25], [-89, 21], [-84, 10], [-78, 8],
      [-85, 11], [-94, 15], [-105, 20], [-112, 28], [-122, 37], [-125, 48], [-137, 58],
      [-152, 60], [-164, 55],
    ],
  },
  {
    id: 'greenland',
    points: [
      [-52, 60], [-42, 60], [-22, 70], [-18, 81], [-50, 82], [-68, 76], [-54, 67],
    ],
  },
  {
    id: 'caribbean_cuba',
    points: [[-85, 22], [-74, 20], [-74, 21], [-83, 23]],
  },
  {
    id: 'south_america',
    points: [
      [-78, 9], [-72, 12], [-61, 10], [-50, 1], [-35, -6], [-38, -14], [-40, -22],
      [-48, -28], [-54, -34], [-63, -41], [-68, -54], [-74, -52], [-73, -38],
      [-71, -18], [-81, -5], [-79, 2],
    ],
  },
  {
    id: 'europe_mainland',
    points: [
      [-9, 37], [-9, 43], [-2, 44], [-5, 48], [2, 51], [8, 54], [8, 58], [5, 61],
      [14, 68], [28, 71], [32, 69], [28, 60], [21, 55], [14, 54], [24, 50],
      [29, 46], [28, 41], [23, 37], [16, 38], [13, 45], [7, 44], [3, 41], [-5, 36],
    ],
  },
  {
    id: 'uk_ireland',
    points: [
      [-6, 50], [1, 51], [1, 53], [-2, 58], [-6, 58], [-6, 54], [-10, 54], [-10, 52], [-5, 50],
    ],
  },
  {
    id: 'africa',
    points: [
      [-6, 36], [10, 37], [12, 33], [24, 32], [33, 31], [39, 22], [43, 12], [51, 12],
      [48, 4], [41, -2], [40, -11], [35, -20], [32, -26], [28, -33], [19, -35],
      [15, -26], [12, -16], [12, -6], [9, 4], [3, 6], [-8, 5], [-15, 11], [-17, 15],
      [-16, 23], [-10, 31],
    ],
  },
  {
    id: 'madagascar',
    points: [[49, -12], [50, -16], [47, -25], [44, -25], [44, -18], [47, -14]],
  },
  {
    id: 'asia',
    points: [
      [28, 41], [36, 37], [35, 31], [43, 13], [55, 17], [59, 22], [56, 27], [67, 25],
      [73, 18], [78, 8], [82, 16], [90, 22], [97, 16], [103, 2], [104, 10], [109, 13],
      [108, 21], [116, 23], [122, 31], [120, 38], [128, 36], [131, 43], [141, 53],
      [162, 60], [175, 66], [150, 71], [110, 74], [75, 72], [55, 69], [38, 66],
      [32, 60], [35, 47], [41, 42],
    ],
  },
  {
    id: 'australia',
    points: [
      [114, -22], [122, -17], [131, -12], [136, -12], [142, -11], [146, -18],
      [153, -27], [150, -37], [141, -38], [135, -35], [126, -33], [115, -34], [113, -26],
    ],
  },
];

export function projectLatLngToSvg(
  lat: number,
  lng: number,
  viewport: HeritageMapViewport,
  width: number,
  height: number,
): { x: number; y: number } {
  const x = ((lng - viewport.minLng) / (viewport.maxLng - viewport.minLng)) * width;
  const y = ((viewport.maxLat - lat) / (viewport.maxLat - viewport.minLat)) * height;
  return {
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
  };
}

export function pickDefaultMapViewport(
  points: Array<{ lat: number; lng: number }>,
): HeritageViewportId {
  if (points.length === 0) return 'global';
  const fits = (vp: HeritageMapViewport) =>
    points.every(
      (p) =>
        p.lat >= vp.minLat + 2 &&
        p.lat <= vp.maxLat - 2 &&
        p.lng >= vp.minLng + 2 &&
        p.lng <= vp.maxLng - 2,
    );
  const westCentral = HERITAGE_MAP_VIEWPORTS.find((v) => v.id === 'west_central_africa')!;
  if (fits(westCentral)) return 'west_central_africa';
  const eastSouthern = HERITAGE_MAP_VIEWPORTS.find((v) => v.id === 'east_southern_africa')!;
  if (fits(eastSouthern)) return 'east_southern_africa';
  const africa = HERITAGE_MAP_VIEWPORTS.find((v) => v.id === 'africa')!;
  if (fits(africa)) return 'africa';
  const europe = HERITAGE_MAP_VIEWPORTS.find((v) => v.id === 'europe')!;
  if (fits(europe)) return 'europe';
  const americas = HERITAGE_MAP_VIEWPORTS.find((v) => v.id === 'americas')!;
  if (fits(americas)) return 'americas';
  return 'global';
}
