export type TextSizeOption = 'small' | 'medium' | 'large';

export interface NotificationCategoryPreferences {
  connectionRequests: boolean;
  suggestedEdits: boolean;
  communityAnnouncements: boolean;
  adminApprovals: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationCategoryPreferences = {
  connectionRequests: true,
  suggestedEdits: true,
  communityAnnouncements: true,
  adminApprovals: true,
};

const TEXT_SIZE_KEY = 'geosmart_text_size';
const NOTIF_PREFS_PREFIX = 'geosmart_notif_prefs_';
const NOTIF_SEEN_PREFIX = 'geosmart_notif_seen_';
export const USER_PREFS_CHANGED_EVENT = 'geosmart:user-preferences-changed';

export function readTextSize(): TextSizeOption {
  if (typeof window === 'undefined') return 'medium';
  try {
    const raw = window.localStorage.getItem(TEXT_SIZE_KEY);
    if (raw === 'small' || raw === 'medium' || raw === 'large') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'medium';
}

export function applyTextSizeToDocument(size: TextSizeOption): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.textSize = size;
}

export function saveTextSize(size: TextSizeOption): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(TEXT_SIZE_KEY, size);
    } catch {
      // Ignore storage errors
    }
    applyTextSizeToDocument(size);
    window.dispatchEvent(new Event(USER_PREFS_CHANGED_EVENT));
  }
}

export function initSavedTextSize(): TextSizeOption {
  const size = readTextSize();
  applyTextSizeToDocument(size);
  return size;
}

export function formatTextSizeLabel(size: TextSizeOption): string {
  if (size === 'small') return 'small';
  if (size === 'large') return 'large';
  return 'medium';
}

export function readNotificationPrefs(uid?: string | null): NotificationCategoryPreferences {
  if (typeof window === 'undefined' || !uid) return { ...DEFAULT_NOTIFICATION_PREFS };
  try {
    const raw = window.localStorage.getItem(`${NOTIF_PREFS_PREFIX}${uid}`);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFS };
    const parsed = JSON.parse(raw) as Partial<NotificationCategoryPreferences>;
    return {
      connectionRequests:
        typeof parsed.connectionRequests === 'boolean'
          ? parsed.connectionRequests
          : DEFAULT_NOTIFICATION_PREFS.connectionRequests,
      suggestedEdits:
        typeof parsed.suggestedEdits === 'boolean'
          ? parsed.suggestedEdits
          : DEFAULT_NOTIFICATION_PREFS.suggestedEdits,
      communityAnnouncements:
        typeof parsed.communityAnnouncements === 'boolean'
          ? parsed.communityAnnouncements
          : DEFAULT_NOTIFICATION_PREFS.communityAnnouncements,
      adminApprovals:
        typeof parsed.adminApprovals === 'boolean'
          ? parsed.adminApprovals
          : DEFAULT_NOTIFICATION_PREFS.adminApprovals,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFS };
  }
}

export function saveNotificationPrefs(
  uid: string,
  next: NotificationCategoryPreferences,
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(`${NOTIF_PREFS_PREFIX}${uid}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new Event(USER_PREFS_CHANGED_EVENT));
}

export function readNotificationsLastSeenMs(uid?: string | null): number {
  if (typeof window === 'undefined' || !uid) return 0;
  try {
    const raw = window.localStorage.getItem(`${NOTIF_SEEN_PREFIX}${uid}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function markNotificationsSeenNow(uid: string): number {
  const now = Date.now();
  if (typeof window !== 'undefined' && uid) {
    try {
      window.localStorage.setItem(`${NOTIF_SEEN_PREFIX}${uid}`, String(now));
    } catch {
      // Ignore storage errors
    }
    window.dispatchEvent(new Event(USER_PREFS_CHANGED_EVENT));
  }
  return now;
}
