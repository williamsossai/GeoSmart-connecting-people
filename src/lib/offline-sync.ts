import {
  addCommunityConnectionFs,
  addFamilyMemberFs,
  addPlaceConnectionFs,
  getUserOverviewFs,
  updateUserProfileFs,
} from './firestore-repo.ts';
import {
  getOfflineProfileDraft,
  removeOfflineProfileDraft,
  type OfflineProfileValues,
} from './offline-vault.ts';
import {
  listPendingStoryUploads,
  processPendingStoryUpload,
} from './story-upload-queue.ts';
import {
  isValidAvatarUrlString,
  normalizeAvatarStyle,
} from './avatar-presets.ts';
import {
  normalizeFieldVisibility,
  normalizeLanguagesList,
  normalizeLifeHighlightsList,
} from './profile-visibility.ts';
import { normalizeUserTraitsList } from './trait-catalog.ts';

const DRAFT_PREFIX = 'geosmart_draft_';
const MAX_LOCAL_DRAFT_AGE_MS = 14 * 24 * 60 * 60 * 1000;

const DB_NAME = 'geosmart-offline-mutations';
const DB_VERSION = 1;
const STORE_NAME = 'mutations';

export type OfflineMutationKind = 'add_place' | 'add_community' | 'add_family_member';

export type OfflineMutationPayload =
  | {
      kind: 'add_place';
      label: string;
      data: Parameters<typeof addPlaceConnectionFs>[1];
    }
  | {
      kind: 'add_community';
      label: string;
      data: Parameters<typeof addCommunityConnectionFs>[1];
    }
  | {
      kind: 'add_family_member';
      label: string;
      data: Parameters<typeof addFamilyMemberFs>[1];
    };

export interface OfflineMutationItem {
  id: string;
  userId: string;
  kind: OfflineMutationKind;
  label: string;
  data: unknown;
  createdAt: number;
  attempts: number;
  lastError: string | null;
}

export interface OfflineSyncState {
  pendingCount: number;
  syncing: boolean;
  lastSyncedAt: number | null;
  lastSyncedCount: number;
  lastError: string | null;
}

export const OFFLINE_SYNC_COMPLETE_EVENT = 'geosmart:sync-complete';

let dbPromise: Promise<IDBDatabase> | null = null;
let activeSyncPromise: Promise<{ synced: number; remaining: number }> | null = null;

const syncListeners = new Set<(state: OfflineSyncState) => void>();
let currentSyncState: OfflineSyncState = {
  pendingCount: 0,
  syncing: false,
  lastSyncedAt: null,
  lastSyncedCount: 0,
  lastError: null,
};

function notifyListeners() {
  for (const listener of syncListeners) {
    listener({ ...currentSyncState });
  }
}

export function subscribeOfflineSync(listener: (state: OfflineSyncState) => void): () => void {
  syncListeners.add(listener);
  listener({ ...currentSyncState });
  return () => {
    syncListeners.delete(listener);
  };
}

export function isLikelyNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = String((err as { message?: string } | null)?.message || err || '').toLowerCase();
  return (
    err instanceof TypeError ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('timed out') ||
    msg.includes('unavailable')
  );
}

// ── Scoped local form draft auto-save (survives page reload / mobile tab kill) ───────────────

interface StoredFormDraft<T> {
  data: T;
  savedAt: number;
}

function buildDraftKey(userId: string, formKey: string): string {
  return `${DRAFT_PREFIX}${userId}:${formKey}`;
}

export function saveFormDraft<T>(userId: string | null | undefined, formKey: string, data: T): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const payload: StoredFormDraft<T> = { data, savedAt: Date.now() };
    window.localStorage.setItem(buildDraftKey(userId, formKey), JSON.stringify(payload));
  } catch {
    // Ignore quota / private mode failures
  }
}

export function loadFormDraft<T>(userId: string | null | undefined, formKey: string): StoredFormDraft<T> | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(buildDraftKey(userId, formKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredFormDraft<T>;
    if (!parsed || typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > MAX_LOCAL_DRAFT_AGE_MS) {
      window.localStorage.removeItem(buildDraftKey(userId, formKey));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearFormDraft(userId: string | null | undefined, formKey: string): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(buildDraftKey(userId, formKey));
  } catch {
    // Ignore
  }
}

export function clearAllFormDraftsForUser(userId: string | null | undefined): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const prefix = `${DRAFT_PREFIX}${userId}:`;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(prefix)) toRemove.push(k);
    }
    for (const k of toRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore
  }
}

// ── IndexedDB Offline Mutation Queue ──────────────────────────────────────────────────────────

function openMutationsDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Offline storage is unavailable in this browser.'));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by-user', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open offline mutation store.'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Offline store transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('Offline store transaction aborted.'));
  });
}

function makeMutationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `m_${crypto.randomUUID()}`;
  }
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function enqueueOfflineMutation(
  userId: string,
  payload: OfflineMutationPayload,
): Promise<OfflineMutationItem> {
  const item: OfflineMutationItem = {
    id: makeMutationId(),
    userId,
    kind: payload.kind,
    label: payload.label,
    data: payload.data,
    createdAt: Date.now(),
    attempts: 0,
    lastError: null,
  };

  try {
    const db = await openMutationsDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    await txDone(tx);
  } catch (err) {
    console.warn('Could not save offline mutation:', err);
  }

  await refreshPendingSyncCount(userId);
  return item;
}

export async function listOfflineMutations(userId: string): Promise<OfflineMutationItem[]> {
  try {
    const db = await openMutationsDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index('by-user');
    const items = await new Promise<OfflineMutationItem[]>((resolve, reject) => {
      const req = index.getAll(IDBKeyRange.only(userId));
      req.onsuccess = () => resolve((req.result as OfflineMutationItem[]) || []);
      req.onerror = () => reject(req.error || new Error('Failed to read offline queue.'));
    });
    return items.sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

async function updateOfflineMutation(item: OfflineMutationItem): Promise<void> {
  try {
    const db = await openMutationsDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    await txDone(tx);
  } catch {
    // Non-fatal
  }
}

export async function deleteOfflineMutation(id: string): Promise<void> {
  try {
    const db = await openMutationsDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    await txDone(tx);
  } catch {
    // Non-fatal
  }
}

export async function clearOfflineMutationsForUser(userId: string): Promise<void> {
  try {
    const items = await listOfflineMutations(userId);
    if (items.length === 0) return;
    const db = await openMutationsDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const item of items) {
      store.delete(item.id);
    }
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function countAllPendingChanges(userId: string): Promise<number> {
  const [mutations, storyQueue, profileDraft] = await Promise.all([
    listOfflineMutations(userId),
    listPendingStoryUploads(userId),
    getOfflineProfileDraft(userId),
  ]);
  return mutations.length + storyQueue.length + (profileDraft ? 1 : 0);
}

export async function refreshPendingSyncCount(userId: string | null | undefined): Promise<number> {
  if (!userId) {
    currentSyncState = { ...currentSyncState, pendingCount: 0 };
    notifyListeners();
    return 0;
  }
  const count = await countAllPendingChanges(userId);
  currentSyncState = { ...currentSyncState, pendingCount: count };
  notifyListeners();
  return count;
}

// ── Unified Auto-Sync Runner ──────────────────────────────────────────────────────────────────

export async function syncAllPendingChanges(
  userId: string,
  getToken: () => Promise<string>,
): Promise<{ synced: number; remaining: number }> {
  if (activeSyncPromise) return activeSyncPromise;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const remaining = await refreshPendingSyncCount(userId);
    return { synced: 0, remaining };
  }

  activeSyncPromise = (async () => {
    const initialCount = await countAllPendingChanges(userId);
    if (initialCount === 0) {
      currentSyncState = { ...currentSyncState, pendingCount: 0, syncing: false };
      notifyListeners();
      return { synced: 0, remaining: 0 };
    }

    currentSyncState = {
      ...currentSyncState,
      pendingCount: initialCount,
      syncing: true,
      lastError: null,
    };
    notifyListeners();

    let syncedCount = 0;
    let lastError: string | null = null;

    // 1. Auto-sync encrypted profile draft if no remote conflict exists
    try {
      const draft = await getOfflineProfileDraft(userId);
      if (draft) {
        const latest = await getUserOverviewFs(userId);
        const latestValues: OfflineProfileValues = {
          firstName: latest.person?.firstName || '',
          lastName: latest.person?.lastName || '',
          otherNames: latest.person?.otherNames || '',
          bio: latest.profile?.bio || '',
          tagline: latest.profile?.tagline || '',
          occupation: latest.profile?.occupation || '',
          currentCity: latest.profile?.currentCity || '',
          languages: latest.profile?.languages || [],
          traits: latest.profile?.traits || [],
          lifeHighlights: latest.profile?.lifeHighlights || [],
          birthDate: latest.profile?.birthDate || '',
          anniversaryDate: latest.profile?.anniversaryDate || '',
          fieldVisibility: latest.profile?.fieldVisibility,
          currentResidenceSummary: latest.profile?.currentResidenceSummary || '',
          originSummary: latest.profile?.originSummary || '',
          visibility: latest.profile?.visibility || 'private',
          avatarUrl: latest.profile?.avatarUrl || '',
          avatarStyle: normalizeAvatarStyle(latest.profile?.avatarStyle),
        };
        const hasRemoteChanges = (Object.keys(draft.baseline) as Array<keyof OfflineProfileValues>).some(
          (key) => JSON.stringify(latestValues[key] ?? null) !== JSON.stringify(draft.baseline[key] ?? null),
        );
        if (!hasRemoteChanges) {
          const safeUrl =
            draft.values.avatarUrl !== undefined
              ? isValidAvatarUrlString(draft.values.avatarUrl)
                ? draft.values.avatarUrl
                : ''
              : undefined;
          await updateUserProfileFs(userId, {
            firstName: draft.values.firstName,
            lastName: draft.values.lastName,
            otherNames: draft.values.otherNames,
            bio: draft.values.bio,
            tagline: draft.values.tagline,
            occupation: draft.values.occupation,
            currentCity: draft.values.currentCity,
            languages:
              draft.values.languages !== undefined
                ? normalizeLanguagesList(draft.values.languages)
                : undefined,
            traits:
              draft.values.traits !== undefined
                ? normalizeUserTraitsList(draft.values.traits)
                : undefined,
            lifeHighlights:
              draft.values.lifeHighlights !== undefined
                ? normalizeLifeHighlightsList(draft.values.lifeHighlights)
                : undefined,
            birthDate: draft.values.birthDate,
            anniversaryDate: draft.values.anniversaryDate,
            fieldVisibility:
              draft.values.fieldVisibility !== undefined
                ? normalizeFieldVisibility(draft.values.fieldVisibility, draft.values.visibility)
                : undefined,
            currentResidenceSummary: draft.values.currentResidenceSummary,
            originSummary: draft.values.originSummary,
            visibility: draft.values.visibility,
            avatarUrl: safeUrl,
            avatarStyle:
              draft.values.avatarStyle !== undefined
                ? normalizeAvatarStyle(draft.values.avatarStyle)
                : undefined,
          });
          await removeOfflineProfileDraft(userId);
          syncedCount += 1;
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not sync saved profile draft.';
      lastError = msg;
      const lower = msg.toLowerCase();
      if (
        !isLikelyNetworkFailure(err) &&
        (lower.includes('permission') || lower.includes('insufficient') || lower.includes('invalid'))
      ) {
        // Clear poisoned stale drafts that are permanently rejected by validation/rules
        await removeOfflineProfileDraft(userId);
      }
    }

    // 2. Auto-sync queued Places, Communities, and Family additions
    const mutations = await listOfflineMutations(userId);
    for (const item of mutations) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
      try {
        if (item.kind === 'add_place') {
          await addPlaceConnectionFs(
            userId,
            item.data as Parameters<typeof addPlaceConnectionFs>[1],
          );
        } else if (item.kind === 'add_community') {
          await addCommunityConnectionFs(
            userId,
            item.data as Parameters<typeof addCommunityConnectionFs>[1],
          );
        } else if (item.kind === 'add_family_member') {
          await addFamilyMemberFs(
            userId,
            item.data as Parameters<typeof addFamilyMemberFs>[1],
          );
        }
        await deleteOfflineMutation(item.id);
        syncedCount += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sync failed.';
        lastError = message;
        await updateOfflineMutation({
          ...item,
          attempts: item.attempts + 1,
          lastError: message,
        });
      }
    }

    // 3. Auto-sync queued Voice Notes, Photos, and Stories
    const storyQueue = await listPendingStoryUploads(userId);
    for (const item of storyQueue) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
      try {
        const res = await processPendingStoryUpload(item.id, userId, getToken);
        if (res.success) {
          syncedCount += 1;
        } else if ('error' in res) {
          lastError = res.error;
        }
      } catch (err) {
        lastError = err instanceof Error ? err.message : 'Could not upload saved story item.';
      }
    }

    const remaining = await countAllPendingChanges(userId);
    currentSyncState = {
      pendingCount: remaining,
      syncing: false,
      lastSyncedAt: syncedCount > 0 ? Date.now() : currentSyncState.lastSyncedAt,
      lastSyncedCount: syncedCount,
      lastError,
    };
    notifyListeners();

    if (syncedCount > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(OFFLINE_SYNC_COMPLETE_EVENT, { detail: { synced: syncedCount, remaining } }),
      );
    }

    return { synced: syncedCount, remaining };
  })();

  try {
    return await activeSyncPromise;
  } finally {
    activeSyncPromise = null;
  }
}
