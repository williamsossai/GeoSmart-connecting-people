export type AvatarMode = 'initials' | 'illustrated' | 'photo';

export type AvatarCharacterId =
  | 'explorer'
  | 'storyteller'
  | 'gardener'
  | 'stargazer'
  | 'architect'
  | 'musician'
  | 'voyager'
  | 'elder'
  | 'scholar'
  | 'artisan'
  | 'phoenix'
  | 'baobab';

export type AvatarBackdropId =
  | 'ocean'
  | 'sunrise'
  | 'terracotta'
  | 'emerald'
  | 'lavender'
  | 'gold'
  | 'midnight'
  | 'coral';

export type AvatarFrameId =
  | 'none'
  | 'halo'
  | 'gold_laurel'
  | 'starburst'
  | 'mosaic'
  | 'heritage_ribbon';

export type AvatarFlairId =
  | 'none'
  | 'sparkle'
  | 'compass'
  | 'heart'
  | 'leaf'
  | 'sun'
  | 'music'
  | 'crown';

export interface AvatarStyle {
  mode: AvatarMode;
  character: AvatarCharacterId;
  backdrop: AvatarBackdropId;
  frame: AvatarFrameId;
  flair: AvatarFlairId;
}

export const DEFAULT_AVATAR_STYLE: AvatarStyle = {
  mode: 'initials',
  character: 'explorer',
  backdrop: 'ocean',
  frame: 'none',
  flair: 'none',
};

export interface AvatarCharacterOption {
  id: AvatarCharacterId;
  label: string;
  tagline: string;
}

export const AVATAR_CHARACTERS: AvatarCharacterOption[] = [
  { id: 'explorer', label: 'Explorer', tagline: 'Curious trailblazer' },
  { id: 'storyteller', label: 'Storyteller', tagline: 'Keeper of lore' },
  { id: 'stargazer', label: 'Stargazer', tagline: 'Dreamer & thinker' },
  { id: 'gardener', label: 'Gardener', tagline: 'Nurturer of roots' },
  { id: 'musician', label: 'Musician', tagline: 'Soulful rhythm' },
  { id: 'architect', label: 'Builder', tagline: 'Maker of homes' },
  { id: 'voyager', label: 'Voyager', tagline: 'Across oceans' },
  { id: 'scholar', label: 'Scholar', tagline: 'Lifelong learner' },
  { id: 'artisan', label: 'Artisan', tagline: 'Craft & colour' },
  { id: 'elder', label: 'Elder', tagline: 'Wise anchor' },
  { id: 'baobab', label: 'Baobab', tagline: 'Deep ancestry' },
  { id: 'phoenix', label: 'Sunbird', tagline: 'Radiant spirit' },
];

export interface AvatarBackdropOption {
  id: AvatarBackdropId;
  label: string;
  gradientClass: string;
  previewHex: string;
}

export const AVATAR_BACKDROPS: AvatarBackdropOption[] = [
  {
    id: 'ocean',
    label: 'Deep Ocean',
    gradientClass: 'bg-gradient-to-br from-[#05224C] via-[#0B3B78] to-[#0E7490]',
    previewHex: '#0B3B78',
  },
  {
    id: 'sunrise',
    label: 'Golden Dawn',
    gradientClass: 'bg-gradient-to-br from-[#F59E0B] via-[#EA580C] to-[#BE123C]',
    previewHex: '#EA580C',
  },
  {
    id: 'terracotta',
    label: 'Terracotta Clay',
    gradientClass: 'bg-gradient-to-br from-[#9A3412] via-[#C2410C] to-[#D97706]',
    previewHex: '#C2410C',
  },
  {
    id: 'emerald',
    label: 'Canopy Green',
    gradientClass: 'bg-gradient-to-br from-[#064E3B] via-[#047857] to-[#10B981]',
    previewHex: '#047857',
  },
  {
    id: 'lavender',
    label: 'Twilight Plum',
    gradientClass: 'bg-gradient-to-br from-[#4C1D95] via-[#6D28D9] to-[#DB2777]',
    previewHex: '#6D28D9',
  },
  {
    id: 'gold',
    label: 'Warm Amber',
    gradientClass: 'bg-gradient-to-br from-[#78350F] via-[#B45309] to-[#F59E0B]',
    previewHex: '#B45309',
  },
  {
    id: 'midnight',
    label: 'Starlight Slate',
    gradientClass: 'bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#334155]',
    previewHex: '#1E293B',
  },
  {
    id: 'coral',
    label: 'Coral Breeze',
    gradientClass: 'bg-gradient-to-br from-[#BE185D] via-[#E11D48] to-[#FB7185]',
    previewHex: '#E11D48',
  },
];

export interface AvatarFrameOption {
  id: AvatarFrameId;
  label: string;
  description: string;
}

export const AVATAR_FRAMES: AvatarFrameOption[] = [
  { id: 'none', label: 'Clean', description: 'Classic edge' },
  { id: 'halo', label: 'Sky Halo', description: 'Luminous blue glow' },
  { id: 'gold_laurel', label: 'Gold Laurel', description: 'Warm gilded crest' },
  { id: 'starburst', label: 'Starburst', description: 'Radiant sun rays' },
  { id: 'mosaic', label: 'Mosaic', description: 'Faceted tile ring' },
  { id: 'heritage_ribbon', label: 'Heritage', description: 'Double woven ring' },
];

export interface AvatarFlairOption {
  id: AvatarFlairId;
  label: string;
}

export const AVATAR_FLAIRS: AvatarFlairOption[] = [
  { id: 'none', label: 'None' },
  { id: 'sparkle', label: 'Sparkle' },
  { id: 'compass', label: 'Compass' },
  { id: 'heart', label: 'Heart' },
  { id: 'leaf', label: 'Roots' },
  { id: 'sun', label: 'Sunshine' },
  { id: 'music', label: 'Melody' },
  { id: 'crown', label: 'Crown' },
];

export interface PhotoFilterPreset {
  id: string;
  label: string;
  cssFilter: string;
}

export const PHOTO_FILTER_PRESETS: PhotoFilterPreset[] = [
  { id: 'natural', label: 'Natural', cssFilter: 'none' },
  { id: 'golden', label: 'Golden Hour', cssFilter: 'sepia(0.18) saturate(1.32) contrast(1.04) brightness(1.04)' },
  { id: 'film', label: 'Warm Film', cssFilter: 'contrast(1.08) saturate(1.12) sepia(0.1) brightness(1.02)' },
  { id: 'pop', label: 'Studio Pop', cssFilter: 'contrast(1.14) saturate(1.28) brightness(1.03)' },
  { id: 'heritage', label: 'Vintage', cssFilter: 'sepia(0.55) contrast(1.08) brightness(0.98)' },
  { id: 'noir', label: 'Noir Classic', cssFilter: 'grayscale(1) contrast(1.18) brightness(1.03)' },
];

const CHARACTER_SET = new Set<AvatarCharacterId>(AVATAR_CHARACTERS.map((c) => c.id));
const BACKDROP_SET = new Set<AvatarBackdropId>(AVATAR_BACKDROPS.map((b) => b.id));
const FRAME_SET = new Set<AvatarFrameId>(AVATAR_FRAMES.map((f) => f.id));
const FLAIR_SET = new Set<AvatarFlairId>(AVATAR_FLAIRS.map((f) => f.id));

export function normalizeAvatarStyle(raw?: Partial<AvatarStyle> | null): AvatarStyle {
  const mode: AvatarMode =
    raw?.mode === 'illustrated' || raw?.mode === 'photo' || raw?.mode === 'initials'
      ? raw.mode
      : 'initials';
  const character: AvatarCharacterId =
    raw?.character && CHARACTER_SET.has(raw.character) ? raw.character : 'explorer';
  const backdrop: AvatarBackdropId =
    raw?.backdrop && BACKDROP_SET.has(raw.backdrop) ? raw.backdrop : 'ocean';
  const frame: AvatarFrameId =
    raw?.frame && FRAME_SET.has(raw.frame) ? raw.frame : 'none';
  const flair: AvatarFlairId =
    raw?.flair && FLAIR_SET.has(raw.flair) ? raw.flair : 'none';

  return { mode, character, backdrop, frame, flair };
}

export function isValidAvatarUrlString(url: string | null | undefined): boolean {
  if (!url) return true;
  if (/[\r\n]/.test(url)) return false;
  if (url.length <= 500) {
    if (url.startsWith('https://')) return true;
    if (/^\/api\/profile\/avatar\/[a-zA-Z0-9_-]{1,128}(\?v=[0-9]+)?$/.test(url)) return true;
  }
  if (url.length <= 160000) {
    return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
  }
  return false;
}

export function getBackdropOption(id?: AvatarBackdropId): AvatarBackdropOption {
  return AVATAR_BACKDROPS.find((b) => b.id === id) || AVATAR_BACKDROPS[0];
}

export function getCharacterOption(id?: AvatarCharacterId): AvatarCharacterOption {
  return AVATAR_CHARACTERS.find((c) => c.id === id) || AVATAR_CHARACTERS[0];
}

export function getFrameOption(id?: AvatarFrameId): AvatarFrameOption {
  return AVATAR_FRAMES.find((f) => f.id === id) || AVATAR_FRAMES[0];
}

export function createRandomAvatarStyle(current?: AvatarStyle): AvatarStyle {
  const pick = <T,>(items: T[], avoid?: T): T => {
    const pool = avoid && items.length > 1 ? items.filter((item) => item !== avoid) : items;
    return pool[Math.floor(Math.random() * pool.length)];
  };

  const nonEmptyFrames = AVATAR_FRAMES.map((f) => f.id).filter((id) => id !== 'none');
  const nonEmptyFlairs = AVATAR_FLAIRS.map((f) => f.id).filter((id) => id !== 'none');

  return {
    mode: 'illustrated',
    character: pick(AVATAR_CHARACTERS.map((c) => c.id), current?.character),
    backdrop: pick(AVATAR_BACKDROPS.map((b) => b.id), current?.backdrop),
    frame: pick(nonEmptyFrames, current?.frame),
    flair: pick(nonEmptyFlairs, current?.flair),
  };
}
