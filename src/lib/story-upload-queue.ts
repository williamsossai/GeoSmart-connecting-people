import { formatFirestoreUiError } from './firebase.ts';
import {
  createFamilyStoryFs,
  deleteStoryPhotoFallbackFs,
  saveStoryPhotoFallbackFs,
} from './firestore-repo.ts';
import {
  compressPhotoForFirestore,
  isLikelyFetchNetworkOrRedirectError,
  materializeBlobForUpload,
} from './story-media-utils.ts';
import type {
  ElderConsentMethod,
  StoryItemKind,
  StoryMediaType,
  StoryNarratorMode,
} from '../types.ts';

const DB_NAME = 'geosmart-story-upload-queue';
const DB_VERSION = 1;
const STORE_NAME = 'pending-uploads';
const UPLOAD_TIMEOUT_MS = 90000;

export type PendingUploadStatus = 'queued' | 'uploading' | 'failed';

export interface PendingStoryUploadItem {
  id: string;
  userId: string;
  itemKind: StoryItemKind;
  mediaType: StoryMediaType;
  title: string;
  description: string;
  language: string;
  personNumericId: number;
  personName: string;
  visibility: 'private' | 'family';
  consentConfirmed: boolean;
  promptId?: string;
  promptQuestion?: string;
  narratorMode?: StoryNarratorMode;
  narratorName?: string;
  dictatedByPersonNumericId?: number;
  elderConsentMethod?: ElderConsentMethod;
  elderConsentNote?: string;
  fileBlob: Blob | null;
  fileName: string;
  contentType: string;
  fileSize: number;
  uploadedStoragePath: string | null;
  attempts: number;
  status: PendingUploadStatus;
  lastError: string | null;
  createdAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openQueueDb(): Promise<IDBDatabase> {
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
    req.onerror = () => reject(req.error || new Error('Could not open local upload queue.'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Local upload queue write failed.'));
    tx.onabort = () => reject(tx.error || new Error('Local upload queue write aborted.'));
  });
}

function makeQueueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `q_${crypto.randomUUID()}`;
  }
  return `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatUploadErrorForUser(error: unknown): string {
  const raw =
    typeof error === 'string'
      ? error
      : formatFirestoreUiError(error, 'Upload failed.');
  const lower = raw.toLowerCase();
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Saved safely on this device — tap Retry upload when connected.';
  }
  if (lower.includes('you appear to be offline')) {
    return 'You appear to be offline. Saved safely on this device — tap Retry upload when connected.';
  }
  if (lower.includes('timed out') || lower.includes('abort')) {
    return 'Upload timed out. Saved safely on this device — tap Retry upload.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    isLikelyFetchNetworkOrRedirectError(error)
  ) {
    return 'Could not reach the upload server. Saved safely on this device — tap Retry upload.';
  }
  return raw;
}

export async function enqueuePendingStoryUpload(input: {
  userId: string;
  itemKind: StoryItemKind;
  mediaType: StoryMediaType;
  title: string;
  description: string;
  language: string;
  personNumericId: number;
  personName: string;
  visibility?: 'private' | 'family';
  consentConfirmed: boolean;
  promptId?: string;
  promptQuestion?: string;
  narratorMode?: StoryNarratorMode;
  narratorName?: string;
  dictatedByPersonNumericId?: number;
  elderConsentMethod?: ElderConsentMethod;
  elderConsentNote?: string;
  fileBlob: Blob | null;
  fileName: string;
  contentType: string;
  fileSize: number;
}): Promise<PendingStoryUploadItem> {
  const item: PendingStoryUploadItem = {
    id: makeQueueId(),
    userId: input.userId,
    itemKind: input.itemKind,
    mediaType: input.mediaType,
    title: input.title,
    description: input.description,
    language: input.language,
    personNumericId: input.personNumericId,
    personName: input.personName,
    visibility: input.visibility === 'family' ? 'family' : 'private',
    consentConfirmed: input.consentConfirmed,
    promptId: input.promptId || '',
    promptQuestion: input.promptQuestion || '',
    narratorMode: input.narratorMode || 'self',
    narratorName: input.narratorName || '',
    dictatedByPersonNumericId: input.dictatedByPersonNumericId || 0,
    elderConsentMethod: input.elderConsentMethod,
    elderConsentNote: input.elderConsentNote || '',
    fileBlob: input.fileBlob,
    fileName: input.fileName,
    contentType: input.contentType,
    fileSize: input.fileSize,
    uploadedStoragePath: null,
    attempts: 0,
    status: 'queued',
    lastError: null,
    createdAt: Date.now(),
  };

  try {
    const db = await openQueueDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    await txDone(tx);
  } catch (err) {
    console.warn('Could not persist pending story in IndexedDB:', err);
  }
  return item;
}

export async function listPendingStoryUploads(userId: string): Promise<PendingStoryUploadItem[]> {
  try {
    const db = await openQueueDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index('by-user');
    const items = await new Promise<PendingStoryUploadItem[]>((resolve, reject) => {
      const req = index.getAll(IDBKeyRange.only(userId));
      req.onsuccess = () => resolve((req.result as PendingStoryUploadItem[]) || []);
      req.onerror = () => reject(req.error || new Error('Could not read upload queue.'));
    });
    return items.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

async function getPendingStoryUpload(id: string): Promise<PendingStoryUploadItem | null> {
  try {
    const db = await openQueueDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const item = await new Promise<PendingStoryUploadItem | undefined>((resolve, reject) => {
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result as PendingStoryUploadItem | undefined);
      req.onerror = () => reject(req.error);
    });
    return item || null;
  } catch {
    return null;
  }
}

async function updatePendingStoryUpload(item: PendingStoryUploadItem): Promise<void> {
  try {
    const db = await openQueueDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    await txDone(tx);
  } catch {
    // Non-fatal if IndexedDB unavailable
  }
}

export async function deletePendingStoryUpload(
  id: string,
  getToken?: () => Promise<string>,
): Promise<void> {
  const existing = await getPendingStoryUpload(id);
  if (existing?.uploadedStoragePath) {
    await deleteStoryPhotoFallbackFs(existing.userId, existing.uploadedStoragePath);
    if (getToken) {
      try {
        const token = await getToken();
        await fetch('/api/family/stories/media', {
          method: 'DELETE',
          redirect: 'manual',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ storagePath: existing.uploadedStoragePath }),
        }).catch(() => {});
      } catch {
        // Ignore cleanup errors if offline
      }
    }
  }
  try {
    const db = await openQueueDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function processPendingStoryUpload(
  itemOrId: string | PendingStoryUploadItem,
  userId: string,
  getToken: () => Promise<string>,
): Promise<{ success: true; storyId: string } | { success: false; item: PendingStoryUploadItem; error: string }> {
  const loaded =
    typeof itemOrId === 'string' ? await getPendingStoryUpload(itemOrId) : itemOrId;
  if (!loaded || loaded.userId !== userId) {
    throw new Error('Pending upload was not found.');
  }

  let current: PendingStoryUploadItem = {
    ...loaded,
    status: 'uploading',
    attempts: loaded.attempts + 1,
    lastError: null,
  };
  await updatePendingStoryUpload(current);

  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('You appear to be offline.');
    }

    let storagePath = current.uploadedStoragePath || '';
    let resolvedContentType = current.contentType || 'text/plain';
    let resolvedMediaType: StoryMediaType = current.mediaType;
    let resolvedFileSize = current.fileSize || 0;

    if (current.mediaType !== 'text') {
      if (!storagePath) {
        if (!current.fileBlob || current.fileBlob.size === 0) {
          throw new Error('Recorded or selected file is no longer available on this device.');
        }

        const uploadBody = await materializeBlobForUpload(current.fileBlob, resolvedContentType);
        const token = await getToken();
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);

        let uploadRes: Response | null = null;
        let fetchError: unknown = null;
        try {
          uploadRes = await fetch('/api/family/stories/media', {
            method: 'POST',
            redirect: 'manual',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': resolvedContentType,
            },
            body: uploadBody,
            signal: controller.signal,
          });
        } catch (err: any) {
          fetchError = err;
        } finally {
          window.clearTimeout(timeoutId);
        }

        let usedFallback = false;
        let uploadPayload: {
          storagePath?: string;
          contentType?: string;
          mediaType?: StoryMediaType;
          fileSize?: number;
          error?: string;
        } = {};

        if (uploadRes && uploadRes.type !== 'opaqueredirect') {
          uploadPayload = (await uploadRes.json().catch(() => ({}))) as typeof uploadPayload;
        }

        const shouldTryFirestorePhotoFallback =
          current.mediaType === 'photo' &&
          (!uploadRes ||
            isLikelyFetchNetworkOrRedirectError(fetchError, uploadRes) ||
            (!uploadRes.ok && !uploadPayload.error));

        if (uploadRes && uploadRes.ok && uploadPayload.storagePath) {
          storagePath = uploadPayload.storagePath;
          resolvedContentType = uploadPayload.contentType || resolvedContentType;
          resolvedMediaType = uploadPayload.mediaType || resolvedMediaType;
          resolvedFileSize = uploadPayload.fileSize || uploadBody.size;
        } else if (shouldTryFirestorePhotoFallback) {
          const compressed = await compressPhotoForFirestore(uploadBody);
          const fallbackSaved = await saveStoryPhotoFallbackFs(userId, compressed);
          storagePath = fallbackSaved.storagePath;
          resolvedContentType = fallbackSaved.contentType;
          resolvedMediaType = 'photo';
          resolvedFileSize = fallbackSaved.fileSize;
          usedFallback = true;
        } else if (fetchError) {
          if ((fetchError as any)?.name === 'AbortError') {
            throw new Error('Upload timed out on a slow connection.');
          }
          throw fetchError;
        } else if (!uploadRes || isLikelyFetchNetworkOrRedirectError(null, uploadRes)) {
          throw new Error('Could not reach the upload server.');
        } else {
          throw new Error(uploadPayload.error || `Upload failed (${uploadRes.status}).`);
        }

        if (!storagePath && !usedFallback) {
          throw new Error(uploadPayload.error || 'Upload did not complete.');
        }

        // Checkpoint uploadedStoragePath immediately so retries after a dropped Firestore call skip re-uploading bytes
        current = {
          ...current,
          uploadedStoragePath: storagePath,
          contentType: resolvedContentType,
          mediaType: resolvedMediaType,
          fileSize: resolvedFileSize,
        };
        await updatePendingStoryUpload(current);
      }
    }

    const saved = await createFamilyStoryFs(userId, {
      title: current.title,
      description: current.description,
      storagePath: current.mediaType === 'text' ? '' : storagePath,
      contentType: current.mediaType === 'text' ? 'text/plain' : resolvedContentType,
      mediaType: resolvedMediaType,
      itemKind: current.itemKind,
      fileSize: current.mediaType === 'text' ? 0 : resolvedFileSize,
      personNumericId: current.personNumericId,
      personName: current.personName,
      language: current.language,
      visibility: current.visibility,
      promptId: current.promptId,
      promptQuestion: current.promptQuestion,
      narratorMode: current.narratorMode,
      narratorName: current.narratorName,
      dictatedByPersonNumericId: current.dictatedByPersonNumericId,
      elderConsentMethod: current.elderConsentMethod,
      elderConsentNote: current.elderConsentNote,
    });

    // Cleanly remove from pending queue now that Firestore confirmed persistence
    try {
      const db = await openQueueDb();
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(current.id);
      await txDone(tx);
    } catch {
      // Ignore queue cleanup errors
    }

    return { success: true, storyId: saved.storyId };
  } catch (err) {
    const friendly = formatUploadErrorForUser(err);
    const failedItem: PendingStoryUploadItem = {
      ...current,
      status: 'failed',
      lastError: friendly,
    };
    await updatePendingStoryUpload(failedItem);
    return { success: false, item: failedItem, error: friendly };
  }
}
