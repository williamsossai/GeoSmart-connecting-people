import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { useAuth } from './AuthContext.tsx';

const mediaBlobCache = new Map<string, string>();
const mediaPendingMap = new Map<string, Promise<string | null>>();

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'GS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatListTimestamp(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const date = new Date(ms);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (24 * 60 * 60 * 1000));

  if (diffDays <= 0) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function formatMessageTime(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatDateMarker(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return 'Today';
  const date = new Date(ms);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / (24 * 60 * 60 * 1000));

  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const sameYear = date.getFullYear() === now.getFullYear();
  return date.toLocaleDateString(
    [],
    sameYear
      ? { day: 'numeric', month: 'short' }
      : { day: 'numeric', month: 'short', year: 'numeric' },
  );
}

export function getDateDayKey(ms: number): string {
  const d = new Date(ms || Date.now());
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function useProtectedMediaUrl(rawUrl: string | null | undefined): string | null {
  const { currentUser, idToken } = useAuth();
  const url = (rawUrl || '').trim();
  const isProtected = url.startsWith('/api/messages/') || url.startsWith('/api/profile/avatar/');

  const [resolved, setResolved] = useState<string | null>(() => {
    if (!url) return null;
    if (!isProtected) return url;
    return mediaBlobCache.get(url) || null;
  });

  useEffect(() => {
    if (!url) {
      setResolved(null);
      return;
    }
    if (!isProtected) {
      setResolved(url);
      return;
    }
    const cached = mediaBlobCache.get(url);
    if (cached) {
      setResolved(cached);
      return;
    }

    let cancelled = false;
    const load = async () => {
      try {
        let pending = mediaPendingMap.get(url);
        if (!pending) {
          pending = (async () => {
            const token = (await currentUser?.getIdToken?.()) || idToken;
            if (!token) return null;
            const res = await fetch(url, {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (!res.ok) return null;
            const blob = await res.blob();
            const objUrl = URL.createObjectURL(blob);
            mediaBlobCache.set(url, objUrl);
            return objUrl;
          })().finally(() => {
            mediaPendingMap.delete(url);
          });
          mediaPendingMap.set(url, pending);
        }
        const nextUrl = await pending;
        if (!cancelled) setResolved(nextUrl);
      } catch {
        if (!cancelled) setResolved(null);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [url, isProtected, currentUser, idToken]);

  return resolved;
}

interface ConversationAvatarProps {
  name: string;
  photoUrl?: string | null;
  isGroup?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const AVATAR_SIZE_CLASS: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-9 w-9 text-[12px]',
  md: 'h-10 w-10 text-[13px]',
  lg: 'h-11 w-11 text-[14px]',
};

export const ConversationAvatar: React.FC<ConversationAvatarProps> = ({
  name,
  photoUrl,
  isGroup = false,
  size = 'md',
  className = '',
}) => {
  const resolved = useProtectedMediaUrl(photoUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const shapeClass = isGroup ? 'rounded-xl' : 'rounded-full';
  const sizeClass = AVATAR_SIZE_CLASS[size];

  if (resolved && !failed) {
    return (
      <div
        className={`relative shrink-0 overflow-hidden bg-gs-field border border-gs-border ${shapeClass} ${sizeClass} ${className}`}
      >
        <img
          src={resolved}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative flex shrink-0 items-center justify-center font-semibold select-none ${shapeClass} ${sizeClass} ${
        isGroup
          ? 'bg-gs-green-tint text-gs-green'
          : 'bg-gs-green-tint text-gs-green'
      } ${className}`}
    >
      {isGroup ? (
        <Users className={size === 'xs' ? 'h-3.5 w-3.5' : 'h-5 w-5'} />
      ) : (
        <span>{getInitials(name)}</span>
      )}
    </div>
  );
};

interface ChatPhotoAttachmentProps {
  url: string;
  alt?: string;
  onOpenFull?: (resolvedUrl: string) => void;
}

export const ChatPhotoAttachment: React.FC<ChatPhotoAttachmentProps> = ({
  url,
  alt = 'Shared photo',
  onOpenFull,
}) => {
  const resolved = useProtectedMediaUrl(url);
  const [failed, setFailed] = useState(false);

  if (!resolved || failed) {
    return (
      <div className="flex h-36 w-48 max-w-full items-center justify-center rounded-lg bg-gs-field text-[12px] text-gs-muted">
        {failed ? 'Photo unavailable' : 'Loading photo...'}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onOpenFull?.(resolved)}
      className="block overflow-hidden rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-gs-green"
      aria-label="View shared photo"
    >
      <img
        src={resolved}
        alt={alt}
        onError={() => setFailed(true)}
        className="max-h-64 w-full max-w-[240px] rounded-lg object-cover"
      />
    </button>
  );
};
