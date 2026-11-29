import React, { useEffect, useMemo, useState } from 'react';
import {
  Compass,
  Crown,
  Heart,
  Leaf,
  Music,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  DEFAULT_AVATAR_STYLE,
  getBackdropOption,
  normalizeAvatarStyle,
  type AvatarCharacterId,
  type AvatarFlairId,
  type AvatarFrameId,
  type AvatarStyle,
} from '../lib/avatar-presets.ts';
import { useAuth } from './AuthContext.tsx';

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';

interface UserAvatarProps {
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  avatarStyle?: Partial<AvatarStyle> | null;
  size?: UserAvatarSize;
  showFrame?: boolean;
  showFlair?: boolean;
  fallbackClassName?: string;
  className?: string;
}

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-lg',
  xl: 'h-20 w-20 text-2xl',
  '2xl': 'h-28 w-28 text-3xl',
};

const FLAIR_WRAPPER_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'h-3.5 w-3.5 -bottom-0.5 -right-0.5',
  sm: 'h-4 w-4 -bottom-0.5 -right-0.5',
  md: 'h-5 w-5 -bottom-0.5 -right-0.5',
  lg: 'h-6 w-6 -bottom-0.5 -right-0.5',
  xl: 'h-7 w-7 bottom-0 right-0',
  '2xl': 'h-8 w-8 bottom-0.5 right-0.5',
};

const FLAIR_ICON_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'h-2 w-2',
  sm: 'h-2.5 w-2.5',
  md: 'h-3 w-3',
  lg: 'h-3.5 w-3.5',
  xl: 'h-4 w-4',
  '2xl': 'h-4 w-4',
};

const avatarBlobUrlCache = new Map<string, string>();
const avatarPendingRequests = new Map<string, Promise<string | null>>();

function getInitials(
  firstName?: string | null,
  lastName?: string | null,
  displayName?: string | null,
): string {
  const f = (firstName || '').trim();
  const l = (lastName || '').trim();
  if (f && l) return `${f.charAt(0)}${l.charAt(0)}`.toUpperCase();
  if (f) return f.slice(0, 2).toUpperCase();
  const d = (displayName || '').trim();
  if (!d) return 'GS';
  const parts = d.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[1].charAt(0)}`.toUpperCase();
  }
  return d.slice(0, 2).toUpperCase();
}

export const UserAvatar = ({
  firstName,
  lastName,
  displayName,
  avatarUrl,
  avatarStyle,
  size: sizeProp,
  showFrame = true,
  showFlair = true,
  fallbackClassName = 'bg-[#05224C] text-white',
  className = '',
}: UserAvatarProps) => {
  const size: UserAvatarSize = sizeProp || 'md';
  const { currentUser, idToken } = useAuth();
  const style = useMemo(
    () => normalizeAvatarStyle(avatarStyle || DEFAULT_AVATAR_STYLE),
    [avatarStyle],
  );
  const initials = useMemo(
    () => getInitials(firstName, lastName, displayName),
    [firstName, lastName, displayName],
  );

  const shouldRenderPhoto =
    Boolean(avatarUrl) && (style.mode === 'photo' || !avatarStyle);
  const isProtectedApiUrl = Boolean(avatarUrl?.startsWith('/api/profile/avatar/'));

  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() => {
    if (!shouldRenderPhoto || !avatarUrl) return null;
    if (!isProtectedApiUrl) return avatarUrl;
    return avatarBlobUrlCache.get(avatarUrl) || null;
  });
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    if (!shouldRenderPhoto || !avatarUrl) {
      setResolvedSrc(null);
      return;
    }
    if (!isProtectedApiUrl) {
      setResolvedSrc(avatarUrl);
      return;
    }

    const cached = avatarBlobUrlCache.get(avatarUrl);
    if (cached) {
      setResolvedSrc(cached);
      return;
    }

    let cancelled = false;
    const loadProtectedAvatar = async () => {
      try {
        let pending = avatarPendingRequests.get(avatarUrl);
        if (!pending) {
          pending = (async () => {
            const token = (await currentUser?.getIdToken?.()) || idToken;
            if (!token) return null;
            const res = await fetch(avatarUrl, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok) return null;
            const blob = await res.blob();
            const objectUrl = URL.createObjectURL(blob);
            avatarBlobUrlCache.set(avatarUrl, objectUrl);
            return objectUrl;
          })().finally(() => {
            avatarPendingRequests.delete(avatarUrl);
          });
          avatarPendingRequests.set(avatarUrl, pending);
        }

        const result = await pending;
        if (cancelled) return;
        if (result) {
          setResolvedSrc(result);
        } else {
          setImgFailed(true);
        }
      } catch {
        if (!cancelled) setImgFailed(true);
      }
    };

    void loadProtectedAvatar();
    return () => {
      cancelled = true;
    };
  }, [avatarUrl, currentUser, idToken, isProtectedApiUrl, shouldRenderPhoto]);

  const backdrop = getBackdropOption(style.backdrop);
  const useCustomBackdrop =
    style.mode === 'illustrated' ||
    (style.mode === 'initials' && (style.backdrop !== 'ocean' || style.frame !== 'none' || style.flair !== 'none'));

  const activeFrame: AvatarFrameId = showFrame ? style.frame : 'none';
  const activeFlair: AvatarFlairId =
    showFlair && size !== 'xs' && style.flair !== 'none' ? style.flair : 'none';

  const frameClasses = getFrameRingClasses(activeFrame, size);

  return (
    <div
      className={`relative inline-flex shrink-0 select-none items-center justify-center rounded-full ${SIZE_CLASSES[size]} ${className}`}
    >
      {/* Decorative outer SVG frame when needed */}
      {activeFrame !== 'none' && <AvatarFrameOverlay frame={activeFrame} />}

      {/* Main circular surface */}
      <div
        className={`relative flex h-full w-full items-center justify-center overflow-hidden rounded-full font-bold tracking-wider ${frameClasses} ${
          shouldRenderPhoto && resolvedSrc && !imgFailed
            ? 'bg-slate-200'
            : style.mode === 'illustrated' || (shouldRenderPhoto && imgFailed && style.character)
              ? `${backdrop.gradientClass} text-white`
              : useCustomBackdrop
                ? `${backdrop.gradientClass} text-white`
                : fallbackClassName
        }`}
      >
        {shouldRenderPhoto && resolvedSrc && !imgFailed ? (
          <img
            src={resolvedSrc}
            alt={displayName || `${firstName || ''} ${lastName || ''}`.trim() || 'Profile avatar'}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : style.mode === 'illustrated' ? (
          <CharacterIllustration character={style.character} />
        ) : (
          <span>{initials}</span>
        )}
      </div>

      {/* Playful corner flair badge */}
      {activeFlair !== 'none' && (
        <span
          aria-hidden="true"
          className={`absolute z-10 flex items-center justify-center rounded-full border-2 border-white shadow-sm ${FLAIR_WRAPPER_CLASSES[size]} ${getFlairBadgeStyle(activeFlair)}`}
        >
          <FlairIcon flair={activeFlair} className={FLAIR_ICON_CLASSES[size]} />
        </span>
      )}
    </div>
  );
};

function getFrameRingClasses(frame: AvatarFrameId, size: UserAvatarSize): string {
  const isTiny = size === 'xs' || size === 'sm';
  switch (frame) {
    case 'halo':
      return isTiny
        ? 'ring-2 ring-sky-400'
        : 'ring-[3px] ring-sky-400 ring-offset-2 ring-offset-white';
    case 'gold_laurel':
      return isTiny
        ? 'ring-2 ring-amber-400'
        : 'ring-[3px] ring-amber-400 ring-offset-2 ring-offset-amber-50';
    case 'starburst':
      return isTiny
        ? 'ring-2 ring-orange-400'
        : 'ring-[3px] ring-orange-400 ring-offset-2 ring-offset-white';
    case 'mosaic':
      return isTiny
        ? 'ring-2 ring-emerald-400'
        : 'ring-[3px] ring-teal-500 ring-offset-2 ring-offset-white';
    case 'heritage_ribbon':
      return isTiny
        ? 'ring-2 ring-rose-400'
        : 'ring-[3px] ring-[#05224C] ring-offset-2 ring-offset-amber-200';
    default:
      return '';
  }
}

const AvatarFrameOverlay: React.FC<{ frame: AvatarFrameId }> = ({ frame }) => {
  if (frame === 'gold_laurel') {
    return (
      <svg
        viewBox="0 0 100 100"
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[10%] z-10 h-[120%] w-[120%]"
      >
        <path
          d="M16 58 C16 79 31 92 48 93"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M84 58 C84 79 69 92 52 93"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <ellipse cx="14" cy="56" rx="4" ry="2.2" transform="rotate(-35 14 56)" fill="#FBBF24" />
        <ellipse cx="19" cy="69" rx="4" ry="2.2" transform="rotate(-15 19 69)" fill="#FBBF24" />
        <ellipse cx="29" cy="81" rx="4" ry="2.2" transform="rotate(10 29 81)" fill="#F59E0B" />
        <ellipse cx="86" cy="56" rx="4" ry="2.2" transform="rotate(35 86 56)" fill="#FBBF24" />
        <ellipse cx="81" cy="69" rx="4" ry="2.2" transform="rotate(15 81 69)" fill="#FBBF24" />
        <ellipse cx="71" cy="81" rx="4" ry="2.2" transform="rotate(-10 71 81)" fill="#F59E0B" />
      </svg>
    );
  }

  if (frame === 'starburst') {
    return (
      <svg
        viewBox="0 0 100 100"
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[10%] z-10 h-[120%] w-[120%]"
      >
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke="#FB923C"
          strokeWidth="2.5"
          strokeDasharray="4 6"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (frame === 'mosaic') {
    return (
      <svg
        viewBox="0 0 100 100"
        aria-hidden="true"
        className="pointer-events-none absolute -inset-[8%] z-10 h-[116%] w-[116%]"
      >
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke="#0EA5E9"
          strokeWidth="2.5"
          strokeDasharray="14 28"
          strokeLinecap="round"
        />
        <circle
          cx="50"
          cy="50"
          r="46"
          fill="none"
          stroke="#F59E0B"
          strokeWidth="2.5"
          strokeDasharray="10 32"
          strokeDashoffset="16"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  return null;
};

function getFlairBadgeStyle(flair: AvatarFlairId): string {
  switch (flair) {
    case 'sparkle':
      return 'bg-amber-400 text-amber-950';
    case 'compass':
      return 'bg-sky-500 text-white';
    case 'heart':
      return 'bg-rose-500 text-white';
    case 'leaf':
      return 'bg-emerald-500 text-white';
    case 'sun':
      return 'bg-orange-400 text-white';
    case 'music':
      return 'bg-violet-500 text-white';
    case 'crown':
      return 'bg-yellow-400 text-yellow-950';
    default:
      return 'bg-[#05224C] text-white';
  }
}

export const FlairIcon: React.FC<{ flair: AvatarFlairId; className?: string }> = ({
  flair,
  className = 'h-3.5 w-3.5',
}) => {
  switch (flair) {
    case 'sparkle':
      return <Sparkles className={className} />;
    case 'compass':
      return <Compass className={className} />;
    case 'heart':
      return <Heart className={className} />;
    case 'leaf':
      return <Leaf className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'music':
      return <Music className={className} />;
    case 'crown':
      return <Crown className={className} />;
    default:
      return null;
  }
};

export const CharacterIllustration: React.FC<{ character: AvatarCharacterId }> = ({ character }) => {
  switch (character) {
    case 'explorer':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          {/* Shoulders */}
          <path d="M22 96 C24 75 76 75 78 96 Z" fill="#FDE68A" opacity="0.92" />
          <path d="M38 78 L50 88 L62 78" fill="none" stroke="#92400E" strokeWidth="3" strokeLinecap="round" />
          {/* Head */}
          <circle cx="50" cy="49" r="20" fill="#FDBA74" />
          {/* Explorer Hat */}
          <ellipse cx="50" cy="34" rx="28" ry="6" fill="#B45309" />
          <path d="M33 34 C34 19 66 19 67 34 Z" fill="#D97706" />
          <path d="M34 32 H66" stroke="#FEF3C7" strokeWidth="2.5" />
          {/* Eyes & Smile */}
          <circle cx="43" cy="49" r="2.6" fill="#1E293B" />
          <circle cx="57" cy="49" r="2.6" fill="#1E293B" />
          <circle cx="38" cy="54" r="2.8" fill="#FB7185" opacity="0.45" />
          <circle cx="62" cy="54" r="2.8" fill="#FB7185" opacity="0.45" />
          <path d="M43 57 Q50 63 57 57" fill="none" stroke="#7C2D12" strokeWidth="2.6" strokeLinecap="round" />
        </svg>
      );

    case 'storyteller':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          <path d="M20 96 C22 74 78 74 80 96 Z" fill="#E0F2FE" />
          <path d="M34 77 Q50 88 66 77" fill="none" stroke="#0284C7" strokeWidth="4" strokeLinecap="round" />
          {/* Hair puff */}
          <circle cx="50" cy="32" r="19" fill="#1E293B" />
          <circle cx="33" cy="42" r="10" fill="#1E293B" />
          <circle cx="67" cy="42" r="10" fill="#1E293B" />
          {/* Face */}
          <circle cx="50" cy="51" r="19" fill="#C68642" />
          {/* Warm round glasses */}
          <circle cx="42.5" cy="50" r="6" fill="#FFFFFF" fillOpacity="0.2" stroke="#FEF08A" strokeWidth="2.2" />
          <circle cx="57.5" cy="50" r="6" fill="#FFFFFF" fillOpacity="0.2" stroke="#FEF08A" strokeWidth="2.2" />
          <line x1="48.5" y1="50" x2="51.5" y2="50" stroke="#FEF08A" strokeWidth="2.2" />
          <circle cx="42.5" cy="50" r="2.2" fill="#0F172A" />
          <circle cx="57.5" cy="50" r="2.2" fill="#0F172A" />
          <path d="M43 59 Q50 65 57 59" fill="none" stroke="#451A03" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'stargazer':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          {/* Stars */}
          <circle cx="20" cy="24" r="2" fill="#FEF08A" />
          <circle cx="80" cy="22" r="2.4" fill="#FEF08A" />
          <circle cx="84" cy="44" r="1.5" fill="#BAE6FD" />
          {/* Cozy collar */}
          <path d="M22 96 C24 75 76 75 78 96 Z" fill="#C4B5FD" />
          {/* Hair & Face */}
          <path d="M29 49 C29 27 71 27 71 49 L71 58 L29 58 Z" fill="#312E81" />
          <circle cx="50" cy="51" r="18" fill="#FDE68A" />
          <path d="M32 42 Q50 31 68 42" fill="#312E81" />
          {/* Eyes looking up happily */}
          <circle cx="43" cy="50" r="2.5" fill="#1E1B4B" />
          <circle cx="57" cy="50" r="2.5" fill="#1E1B4B" />
          <circle cx="44" cy="49" r="0.9" fill="#FFFFFF" />
          <circle cx="58" cy="49" r="0.9" fill="#FFFFFF" />
          <path d="M44 58 Q50 63 56 58" fill="none" stroke="#9A3412" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'gardener':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          <path d="M20 96 C24 75 76 75 80 96 Z" fill="#BBF7D0" />
          {/* Leaf crown */}
          <ellipse cx="42" cy="27" rx="8" ry="4" transform="rotate(-25 42 27)" fill="#4ADE80" />
          <ellipse cx="58" cy="27" rx="8" ry="4" transform="rotate(25 58 27)" fill="#22C55E" />
          <circle cx="50" cy="27" r="4" fill="#FACC15" />
          {/* Head */}
          <circle cx="50" cy="52" r="19" fill="#E0AC69" />
          <path d="M31 46 C33 32 67 32 69 46" fill="#451A03" />
          <circle cx="43" cy="52" r="2.5" fill="#1E293B" />
          <circle cx="57" cy="52" r="2.5" fill="#1E293B" />
          <circle cx="37" cy="56" r="3" fill="#FDA4AF" opacity="0.55" />
          <circle cx="63" cy="56" r="3" fill="#FDA4AF" opacity="0.55" />
          <path d="M43 60 Q50 66 57 60" fill="none" stroke="#451A03" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'musician':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          <path d="M22 96 C24 75 76 75 78 96 Z" fill="#FCE7F3" />
          {/* Headphones */}
          <path d="M27 50 C27 25 73 25 73 50" fill="none" stroke="#F43F5E" strokeWidth="5" strokeLinecap="round" />
          <rect x="23" y="44" width="8" height="16" rx="4" fill="#E11D48" />
          <rect x="69" y="44" width="8" height="16" rx="4" fill="#E11D48" />
          {/* Head */}
          <circle cx="50" cy="52" r="18.5" fill="#8D5524" />
          <path d="M33 43 C36 33 64 33 67 43" fill="#0F172A" />
          {/* Shades */}
          <rect x="35" y="47" width="13" height="8" rx="3" fill="#0F172A" />
          <rect x="52" y="47" width="13" height="8" rx="3" fill="#0F172A" />
          <line x1="48" y1="50" x2="52" y2="50" stroke="#FDE047" strokeWidth="2" />
          <path d="M43 60 Q50 66 57 60" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'architect':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          <path d="M22 96 C24 75 76 75 78 96 Z" fill="#FDE047" />
          <path d="M38 78 L50 94 L62 78" fill="#0F172A" opacity="0.2" />
          <circle cx="50" cy="52" r="19" fill="#FFDBAC" />
          {/* Beret / Cap */}
          <path d="M30 42 C30 26 70 26 70 42 Z" fill="#0EA5E9" />
          <rect x="30" y="39" width="40" height="5" rx="2" fill="#0284C7" />
          <circle cx="43" cy="52" r="2.5" fill="#0F172A" />
          <circle cx="57" cy="52" r="2.5" fill="#0F172A" />
          <path d="M44 60 Q50 64 56 60" fill="none" stroke="#7C2D12" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'voyager':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          {/* Waves */}
          <path d="M10 82 Q30 74 50 82 T90 82 L90 100 L10 100 Z" fill="#BAE6FD" opacity="0.45" />
          <path d="M24 96 C26 76 74 76 76 96 Z" fill="#F8FAFC" />
          {/* Scarf */}
          <path d="M34 76 Q50 84 66 76" fill="none" stroke="#EF4444" strokeWidth="6" strokeLinecap="round" />
          <circle cx="50" cy="50" r="19" fill="#D2996C" />
          <path d="M31 44 C34 27 66 27 69 44" fill="#1E293B" />
          <circle cx="43" cy="50" r="2.5" fill="#0F172A" />
          <circle cx="57" cy="50" r="2.5" fill="#0F172A" />
          <path d="M43 58 Q50 64 57 58" fill="none" stroke="#451A03" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case 'scholar':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          <path d="M22 96 C24 75 76 75 78 96 Z" fill="#1E293B" />
          <path d="M44 76 L50 88 L56 76 Z" fill="#F43F5E" />
          <circle cx="50" cy="53" r="18.5" fill="#F1C27D" />
          {/* Mortarboard */}
          <polygon points="50,20 78,31 50,41 22,31" fill="#0F172A" />
          <line x1="72" y1="33" x2="74" y2="47" stroke="#FACC15" strokeWidth="2.4" />
          <circle cx="74" cy="48" r="2.4" fill="#FACC15" />
          {/* Eyes */}
          <circle cx="43" cy="53" r="2.5" fill="#0F172A" />
          <circle cx="57" cy="53" r="2.5" fill="#0F172A" />
          <path d="M43 61 Q50 66 57 61" fill="none" stroke="#78350F" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'artisan':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          <path d="M22 96 C24 75 76 75 78 96 Z" fill="#FEF3C7" />
          {/* Headwrap */}
          <ellipse cx="50" cy="34" rx="22" ry="13" fill="#EC4899" />
          <ellipse cx="50" cy="27" rx="11" ry="7" fill="#F472B6" />
          <circle cx="50" cy="53" r="18.5" fill="#8D5524" />
          <circle cx="43" cy="52" r="2.4" fill="#0F172A" />
          <circle cx="57" cy="52" r="2.4" fill="#0F172A" />
          <circle cx="31" cy="56" r="3" fill="#FACC15" />
          <circle cx="69" cy="56" r="3" fill="#FACC15" />
          <path d="M43 60 Q50 66 57 60" fill="none" stroke="#FFFBEB" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'elder':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          <path d="M20 96 C22 74 78 74 80 96 Z" fill="#FDE68A" />
          <path d="M36 77 L50 93 L64 77" fill="#D97706" opacity="0.6" />
          {/* Silver Hair */}
          <circle cx="50" cy="48" r="22" fill="#E2E8F0" />
          {/* Face */}
          <circle cx="50" cy="52" r="18" fill="#B47B48" />
          {/* Silver Beard / Smile */}
          <path d="M34 57 C36 71 64 71 66 57 C60 63 40 63 34 57 Z" fill="#F1F5F9" />
          <circle cx="43" cy="50" r="2.4" fill="#0F172A" />
          <circle cx="57" cy="50" r="2.4" fill="#0F172A" />
          <path d="M44 58 Q50 62 56 58" fill="none" stroke="#451A03" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );

    case 'baobab':
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          {/* Glowing sun behind tree */}
          <circle cx="50" cy="40" r="22" fill="#FDE047" opacity="0.35" />
          {/* Ground */}
          <path d="M12 85 Q50 75 88 85 L88 100 L12 100 Z" fill="#FEF3C7" opacity="0.35" />
          {/* Trunk & Branches */}
          <path
            d="M44 84 L45 55 L30 42 M56 84 L55 55 L70 42 M50 56 L50 38"
            fill="none"
            stroke="#FEF3C7"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Canopy */}
          <ellipse cx="50" cy="34" rx="28" ry="12" fill="#86EFAC" />
          <ellipse cx="32" cy="40" rx="14" ry="8" fill="#4ADE80" />
          <ellipse cx="68" cy="40" rx="14" ry="8" fill="#4ADE80" />
        </svg>
      );

    case 'phoenix':
    default:
      return (
        <svg viewBox="0 0 100 100" aria-hidden="true" className="h-full w-full">
          {/* Wings */}
          <path d="M50 64 C30 56 18 42 22 28 C30 34 40 42 50 52 C60 42 70 34 78 28 C82 42 70 56 50 64 Z" fill="#FDE047" />
          <path d="M50 70 C36 64 26 54 28 42 C36 47 44 53 50 60 C56 53 64 47 72 42 C74 54 64 64 50 70 Z" fill="#FB923C" />
          {/* Body & Crest */}
          <circle cx="50" cy="46" r="10" fill="#FFFBEB" />
          <path d="M46 37 L50 24 L54 37 Z" fill="#FEF08A" />
          <circle cx="47" cy="45" r="1.8" fill="#0F172A" />
          <circle cx="53" cy="45" r="1.8" fill="#0F172A" />
          <polygon points="48,48 52,48 50,52" fill="#EA580C" />
          {/* Tail spark */}
          <path d="M47 68 L50 86 L53 68 Z" fill="#FEF08A" />
        </svg>
      );
  }
};
