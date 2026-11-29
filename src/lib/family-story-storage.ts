import { createReadStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { detectImageMimeFromMagic } from './avatar-storage.ts';

const DEFAULT_BUCKET = 'family-stories';
const STORY_BUCKET_LIMIT = 50 * 1024 * 1024;
const STORY_LOCAL_DIR = path.join(process.cwd(), '.geosmart-stories');

export const ALLOWED_STORY_PHOTO_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_STORY_AUDIO_MIME_TYPES = new Set([
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/webm',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
]);

export const ALLOWED_STORY_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
]);

export const STORY_MIME_TYPES = [
  ...ALLOWED_STORY_AUDIO_MIME_TYPES,
  ...ALLOWED_STORY_VIDEO_MIME_TYPES,
  ...ALLOWED_STORY_PHOTO_MIME_TYPES,
];

export { detectImageMimeFromMagic };

export function familyStoryStorageConfigured() {
  return Boolean(
    process.env.SUPABASE_URL &&
      (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
  );
}

function getStorageConfig() {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const secretKey = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!rawUrl || !secretKey) {
    return null;
  }
  let baseUrl = rawUrl.replace(/\/+$/, '');
  try {
    baseUrl = new URL(rawUrl).origin;
  } catch {
    // Keep trimmed string
  }
  return {
    baseUrl,
    secretKey,
    bucket: process.env.SUPABASE_STORY_BUCKET?.trim() || DEFAULT_BUCKET,
  };
}

function encodedPath(storagePath: string) {
  return storagePath.split('/').map(encodeURIComponent).join('/');
}

function storageHeaders(secretKey: string, contentType?: string) {
  return {
    apikey: secretKey,
    ...(!secretKey.startsWith('sb_secret_') ? { Authorization: `Bearer ${secretKey}` } : {}),
    ...(contentType ? { 'Content-Type': contentType } : {}),
  };
}

function resolveLocalStoryFiles(storagePath: string) {
  const parts = storagePath.split('/');
  if (parts.length !== 2) {
    throw new Error('Invalid storage path.');
  }
  const [rawUid, rawObjectId] = parts;
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const objectId = rawObjectId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!uid || !objectId || uid !== rawUid || objectId !== rawObjectId) {
    throw new Error('Invalid storage path.');
  }
  const dir = path.join(STORY_LOCAL_DIR, uid);
  return {
    dir,
    binPath: path.join(dir, `${objectId}.bin`),
    metaPath: path.join(dir, `${objectId}.json`),
  };
}

async function isSupabaseStoryBucketReady(): Promise<{
  ready: boolean;
  reason?: string;
}> {
  const config = getStorageConfig();
  if (!config) return { ready: false, reason: 'unconfigured' };

  const { baseUrl, secretKey, bucket } = config;
  try {
    let response = await fetch(`${baseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
      headers: storageHeaders(secretKey),
    });

    let bucketMissing = response.status === 404;
    if (response.status === 400) {
      const errBody = (await response.clone().json().catch(() => null)) as
        | { statusCode?: string | number; code?: string; message?: string; error?: string }
        | null;
      if (
        String(errBody?.statusCode || '') === '404' ||
        errBody?.code === 'NoSuchBucket' ||
        /not found/i.test(`${errBody?.message || ''} ${errBody?.error || ''}`)
      ) {
        bucketMissing = true;
      }
    }

    if (bucketMissing) {
      response = await fetch(`${baseUrl}/storage/v1/bucket`, {
        method: 'POST',
        headers: storageHeaders(secretKey, 'application/json'),
        body: JSON.stringify({
          id: bucket,
          name: bucket,
          public: false,
          file_size_limit: STORY_BUCKET_LIMIT,
          allowed_mime_types: STORY_MIME_TYPES,
        }),
      });
      if (response.status === 409 || response.ok) {
        response = await fetch(`${baseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
          headers: storageHeaders(secretKey),
        });
      }
    }

    if (!response.ok) {
      return { ready: false, reason: `HTTP ${response.status}` };
    }
    const details = (await response.json()) as { public?: boolean };
    if (details.public !== false) {
      return { ready: false, reason: 'bucket_not_private' };
    }
    return { ready: true };
  } catch {
    return { ready: false, reason: 'unreachable' };
  }
}

export async function getFamilyStoryStorageStatus() {
  const supaStatus = await isSupabaseStoryBucketReady();
  if (supaStatus.ready) {
    return {
      configured: true,
      ready: true,
      mode: 'cloud' as const,
      message: null,
    };
  }
  // Local persistent storage fallback keeps private family stories, photos & voice notes working smoothly.
  return {
    configured: true,
    ready: true,
    mode: 'local' as const,
    message: null,
  };
}

export async function uploadFamilyStoryObject(
  storagePath: string,
  contentType: string,
  bytes: Buffer,
) {
  const config = getStorageConfig();
  if (config) {
    const supaStatus = await isSupabaseStoryBucketReady();
    if (supaStatus.ready) {
      try {
        const response = await fetch(
          `${config.baseUrl}/storage/v1/object/${encodeURIComponent(config.bucket)}/${encodedPath(storagePath)}`,
          {
            method: 'POST',
            headers: { ...storageHeaders(config.secretKey, contentType), 'x-upsert': 'false' },
            body: new Uint8Array(bytes),
          },
        );
        if (response.ok) {
          return;
        }
      } catch {
        // Fall through to local persistent storage
      }
    }
  }

  const { dir, binPath, metaPath } = resolveLocalStoryFiles(storagePath);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(binPath, bytes);
  await fs.writeFile(
    metaPath,
    JSON.stringify({ contentType, size: bytes.length, createdAt: Date.now() }),
    'utf8',
  );
}

export async function deleteFamilyStoryObject(storagePath: string) {
  // Always clean local copy if present
  try {
    const { binPath, metaPath } = resolveLocalStoryFiles(storagePath);
    await fs.unlink(binPath).catch(() => {});
    await fs.unlink(metaPath).catch(() => {});
  } catch {
    // Ignore invalid local path cleanup
  }

  const config = getStorageConfig();
  if (config) {
    try {
      await fetch(
        `${config.baseUrl}/storage/v1/object/${encodeURIComponent(config.bucket)}`,
        {
          method: 'DELETE',
          headers: { ...storageHeaders(config.secretKey, 'application/json') },
          body: JSON.stringify({ prefixes: [storagePath] }),
        },
      );
    } catch {
      // Non-fatal if remote copy wasn't stored there
    }
  }
}

export interface StoryMediaFetchResult {
  ok: boolean;
  status: number;
  contentType: string | null;
  contentLength: string | null;
  contentRange: string | null;
  acceptRanges: string | null;
  stream?: NodeJS.ReadableStream | null;
  webBody?: ReadableStream<Uint8Array> | null;
}

export async function fetchFamilyStoryObject(
  storagePath: string,
  range?: string,
): Promise<StoryMediaFetchResult> {
  // 1. Check local persistent file first
  try {
    const { binPath, metaPath } = resolveLocalStoryFiles(storagePath);
    const stat = await fs.stat(binPath);
    const totalSize = stat.size;
    let contentType: string | null = null;
    try {
      const metaRaw = await fs.readFile(metaPath, 'utf8');
      const meta = JSON.parse(metaRaw) as { contentType?: string };
      contentType = meta.contentType || null;
    } catch {
      // Optional metadata
    }

    if (range && totalSize > 0) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
      if (match) {
        const start = match[1] ? Number.parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(totalSize - 1, Number.parseInt(match[2], 10)) : totalSize - 1;
        if (!Number.isNaN(start) && !Number.isNaN(end) && start >= 0 && start <= end && end < totalSize) {
          const chunkSize = end - start + 1;
          return {
            ok: true,
            status: 206,
            contentType,
            contentLength: String(chunkSize),
            contentRange: `bytes ${start}-${end}/${totalSize}`,
            acceptRanges: 'bytes',
            stream: createReadStream(binPath, { start, end }),
          };
        }
      }
    }

    return {
      ok: true,
      status: 200,
      contentType,
      contentLength: String(totalSize),
      contentRange: null,
      acceptRanges: 'bytes',
      stream: createReadStream(binPath),
    };
  } catch {
    // Fall through to Supabase Storage if configured
  }

  const config = getStorageConfig();
  if (!config) {
    return {
      ok: false,
      status: 404,
      contentType: null,
      contentLength: null,
      contentRange: null,
      acceptRanges: null,
    };
  }

  const signResponse = await fetch(
    `${config.baseUrl}/storage/v1/object/sign/${encodeURIComponent(config.bucket)}/${encodedPath(storagePath)}`,
    {
      method: 'POST',
      headers: storageHeaders(config.secretKey, 'application/json'),
      body: JSON.stringify({ expiresIn: 60 }),
    },
  );
  if (!signResponse.ok) {
    throw new Error(`Could not authorize media playback (${signResponse.status}).`);
  }
  const result = (await signResponse.json()) as { signedURL?: string; signedUrl?: string };
  const signedUrl = result.signedURL || result.signedUrl;
  if (!signedUrl) {
    throw new Error('Storage did not return a media URL.');
  }
  const mediaUrl =
    signedUrl.startsWith('http://') || signedUrl.startsWith('https://')
      ? signedUrl
      : signedUrl.startsWith('/storage/v1/')
        ? `${config.baseUrl}${signedUrl}`
        : `${config.baseUrl}/storage/v1${signedUrl.startsWith('/') ? signedUrl : `/${signedUrl}`}`;
  const response = await fetch(mediaUrl, { headers: range ? { Range: range } : undefined });
  return {
    ok: response.ok,
    status: response.status,
    contentType: response.headers.get('content-type'),
    contentLength: response.headers.get('content-length'),
    contentRange: response.headers.get('content-range'),
    acceptRanges: response.headers.get('accept-ranges'),
    webBody: response.body as ReadableStream<Uint8Array> | null,
  };
}
