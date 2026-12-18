import { promises as fs } from 'node:fs';
import path from 'node:path';

const AVATAR_LOCAL_DIR = path.join(process.cwd(), '.geosmart-avatars');
const MAX_AVATAR_BYTES = 512 * 1024; // 512 KB

export const ALLOWED_AVATAR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export function detectImageMimeFromMagic(bytes: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF .... WEBP
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function getSupabaseAvatarConfig() {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const secretKey = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!rawUrl || !secretKey) return null;
  let baseUrl = rawUrl.replace(/\/+$/, '');
  try {
    baseUrl = new URL(rawUrl).origin;
  } catch {
    // Keep trimmed URL
  }
  const bucket = process.env.SUPABASE_AVATAR_BUCKET?.trim() || 'profile-avatars';
  return { baseUrl, secretKey, bucket };
}

function supabaseHeaders(secretKey: string, contentType?: string) {
  return {
    apikey: secretKey,
    ...(!secretKey.startsWith('sb_secret_') ? { Authorization: `Bearer ${secretKey}` } : {}),
    ...(contentType ? { 'Content-Type': contentType } : {}),
  };
}

async function ensureSupabaseAvatarBucket(baseUrl: string, secretKey: string, bucket: string): Promise<boolean> {
  try {
    const lookup = await fetch(`${baseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`, {
      headers: supabaseHeaders(secretKey),
    });
    if (lookup.ok) return true;

    if (lookup.status === 404 || lookup.status === 400) {
      const created = await fetch(`${baseUrl}/storage/v1/bucket`, {
        method: 'POST',
        headers: supabaseHeaders(secretKey, 'application/json'),
        body: JSON.stringify({
          id: bucket,
          name: bucket,
          public: false,
          file_size_limit: MAX_AVATAR_BYTES,
          allowed_mime_types: Array.from(ALLOWED_AVATAR_MIME_TYPES),
        }),
      });
      return created.ok || created.status === 409;
    }
    return false;
  } catch {
    return false;
  }
}

function safeAvatarFiles(uid: string) {
  const sanitized = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!sanitized || sanitized !== uid) {
    throw new Error('Invalid user identifier for avatar storage.');
  }
  return {
    imagePath: path.join(AVATAR_LOCAL_DIR, `${sanitized}.bin`),
    metaPath: path.join(AVATAR_LOCAL_DIR, `${sanitized}.json`),
  };
}

export async function saveProfileAvatar(
  uid: string,
  contentType: 'image/jpeg' | 'image/png' | 'image/webp',
  bytes: Buffer,
): Promise<void> {
  if (bytes.length === 0 || bytes.length > MAX_AVATAR_BYTES) {
    throw new Error('Profile image must be between 1 byte and 512 KB.');
  }

  // Always try Supabase Storage first if configured, with seamless local fallback so uploads never fail with 404.
  const supa = getSupabaseAvatarConfig();
  if (supa) {
    const ready = await ensureSupabaseAvatarBucket(supa.baseUrl, supa.secretKey, supa.bucket);
    if (ready) {
      try {
        const res = await fetch(
          `${supa.baseUrl}/storage/v1/object/${encodeURIComponent(supa.bucket)}/${encodeURIComponent(uid)}`,
          {
            method: 'POST',
            headers: {
              ...supabaseHeaders(supa.secretKey, contentType),
              'x-upsert': 'true',
            },
            body: new Uint8Array(bytes),
          },
        );
        if (res.ok) {
          // Also keep local mirror clean if it existed
          const { imagePath, metaPath } = safeAvatarFiles(uid);
          await fs.unlink(imagePath).catch(() => {});
          await fs.unlink(metaPath).catch(() => {});
          return;
        }
        console.warn(`[GeoSmart] Supabase avatar upload returned HTTP ${res.status}; using local fallback.`);
      } catch (err) {
        console.warn('[GeoSmart] Supabase avatar upload failed; using local fallback.', err instanceof Error ? err.message : '');
      }
    } else {
      console.warn('[GeoSmart] Supabase avatar bucket check failed; using local fallback.');
    }
  }

  await fs.mkdir(AVATAR_LOCAL_DIR, { recursive: true });
  const { imagePath, metaPath } = safeAvatarFiles(uid);
  await fs.writeFile(imagePath, bytes);
  await fs.writeFile(
    metaPath,
    JSON.stringify({ contentType, updatedAt: Date.now() }),
    'utf8',
  );
}

export async function readProfileAvatar(
  uid: string,
): Promise<{ bytes: Buffer; contentType: string } | null> {
  // Check local directory first for fast reads
  try {
    const { imagePath, metaPath } = safeAvatarFiles(uid);
    const [bytes, metaRaw] = await Promise.all([
      fs.readFile(imagePath),
      fs.readFile(metaPath, 'utf8'),
    ]);
    const meta = JSON.parse(metaRaw) as { contentType?: string };
    const ct = meta.contentType && ALLOWED_AVATAR_MIME_TYPES.has(meta.contentType)
      ? meta.contentType
      : 'image/webp';
    return { bytes, contentType: ct };
  } catch {
    // Check Supabase if configured
  }

  const supa = getSupabaseAvatarConfig();
  if (supa) {
    try {
      const signRes = await fetch(
        `${supa.baseUrl}/storage/v1/object/sign/${encodeURIComponent(supa.bucket)}/${encodeURIComponent(uid)}`,
        {
          method: 'POST',
          headers: supabaseHeaders(supa.secretKey, 'application/json'),
          body: JSON.stringify({ expiresIn: 60 }),
        },
      );
      if (signRes.ok) {
        const signed = (await signRes.json()) as { signedURL?: string; signedUrl?: string };
        const rawSigned = signed.signedURL || signed.signedUrl;
        if (rawSigned) {
          const mediaUrl =
            rawSigned.startsWith('http://') || rawSigned.startsWith('https://')
              ? rawSigned
              : rawSigned.startsWith('/storage/v1/')
                ? `${supa.baseUrl}${rawSigned}`
                : `${supa.baseUrl}/storage/v1${rawSigned.startsWith('/') ? rawSigned : `/${rawSigned}`}`;
          const imgRes = await fetch(mediaUrl);
          if (imgRes.ok) {
            const arr = await imgRes.arrayBuffer();
            const contentType = imgRes.headers.get('content-type') || 'image/webp';
            return { bytes: Buffer.from(arr), contentType };
          }
        }
      }

      const directRes = await fetch(
        `${supa.baseUrl}/storage/v1/object/authenticated/${encodeURIComponent(supa.bucket)}/${encodeURIComponent(uid)}`,
        {
          headers: supabaseHeaders(supa.secretKey),
        },
      );
      if (directRes.ok) {
        const arr = await directRes.arrayBuffer();
        const contentType = directRes.headers.get('content-type') || 'image/webp';
        return { bytes: Buffer.from(arr), contentType };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function deleteProfileAvatar(uid: string): Promise<void> {
  try {
    const { imagePath, metaPath } = safeAvatarFiles(uid);
    await fs.unlink(imagePath).catch(() => {});
    await fs.unlink(metaPath).catch(() => {});
  } catch {
    // Ignore invalid path
  }

  const supa = getSupabaseAvatarConfig();
  if (supa) {
    await fetch(`${supa.baseUrl}/storage/v1/object/${encodeURIComponent(supa.bucket)}`, {
      method: 'DELETE',
      headers: supabaseHeaders(supa.secretKey, 'application/json'),
      body: JSON.stringify({ prefixes: [uid] }),
    }).catch(() => {});
  }
}

const MSG_MEDIA_LOCAL_DIR = path.join(process.cwd(), '.geosmart-msg-media');
export const MAX_MESSAGE_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_GROUP_PHOTO_BYTES = 512 * 1024; // 512 KB

function safeMessageMediaFiles(convId: string, mediaId: string) {
  const safeConv = convId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeMedia = mediaId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeConv || safeConv !== convId || !safeMedia || safeMedia !== mediaId) {
    throw new Error('Invalid conversation or media identifier.');
  }
  const convDir = path.join(MSG_MEDIA_LOCAL_DIR, safeConv);
  return {
    convDir,
    imagePath: path.join(convDir, `${safeMedia}.bin`),
    metaPath: path.join(convDir, `${safeMedia}.json`),
  };
}

export async function saveMessageMedia(
  convId: string,
  mediaId: string,
  contentType: 'image/jpeg' | 'image/png' | 'image/webp',
  bytes: Buffer,
  uploaderUid: string,
  maxBytes = MAX_MESSAGE_PHOTO_BYTES,
): Promise<void> {
  if (bytes.length === 0 || bytes.length > maxBytes) {
    throw new Error('Image exceeds the allowed size limit.');
  }
  const { convDir, imagePath, metaPath } = safeMessageMediaFiles(convId, mediaId);
  await fs.mkdir(convDir, { recursive: true });
  await fs.writeFile(imagePath, bytes);
  await fs.writeFile(
    metaPath,
    JSON.stringify({ contentType, uploaderUid, createdAt: Date.now() }),
    'utf8',
  );
}

export async function readMessageMedia(
  convId: string,
  mediaId: string,
): Promise<{ bytes: Buffer; contentType: string; uploaderUid: string } | null> {
  try {
    const { imagePath, metaPath } = safeMessageMediaFiles(convId, mediaId);
    const [bytes, metaRaw] = await Promise.all([
      fs.readFile(imagePath),
      fs.readFile(metaPath, 'utf8'),
    ]);
    const meta = JSON.parse(metaRaw) as { contentType?: string; uploaderUid?: string };
    const ct = meta.contentType && ALLOWED_AVATAR_MIME_TYPES.has(meta.contentType)
      ? meta.contentType
      : 'image/webp';
    return { bytes, contentType: ct, uploaderUid: String(meta.uploaderUid || '') };
  } catch {
    return null;
  }
}

