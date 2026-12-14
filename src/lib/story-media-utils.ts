export const MAX_STORY_MEDIA_BYTES = 50 * 1024 * 1024;
export const MAX_STORY_PHOTO_BYTES = 15 * 1024 * 1024;

export const STORY_LANGUAGE_OPTIONS = [
  'English',
  'Igbo',
  'Yoruba',
  'Hausa',
  'Nigerian Pidgin',
  'Efik / Ibibio',
  'Edo / Bini',
  'Ijaw',
  'Tiv',
  'Urhobo',
  'French',
  'Spanish',
  'Arabic',
  'Swahili',
  'Twi / Akan',
  'Amharic',
  'Portuguese',
  'German',
] as const;

const EXTENSION_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  aac: 'audio/aac',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export function pickSupportedAudioRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/webm',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore probe error on older mobile WebViews
    }
  }
  return '';
}

export function resolveStoryUploadContentType(
  fileOrBlob: Blob,
  fileName?: string,
  hintMime?: string,
): string {
  const candidates = [fileOrBlob.type, hintMime]
    .map((val) => (val || '').split(';')[0].trim().toLowerCase())
    .filter(Boolean);

  for (const candidate of candidates) {
    if (candidate === 'video/webm' && fileName && fileName.toLowerCase().includes('voice')) {
      return 'audio/webm';
    }
    if (candidate === 'audio/wave' || candidate === 'audio/x-pn-wav') {
      return 'audio/wav';
    }
    if (candidate !== 'application/octet-stream') {
      return candidate;
    }
  }

  const ext = (fileName || '').split('.').pop()?.trim().toLowerCase() || '';
  return EXTENSION_MIME_MAP[ext] || 'application/octet-stream';
}

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatCompactFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Text only';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getLowBandwidthPhotoSettings(): { maxDimension: number; quality: number } {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  }) : undefined;
  const conn = nav?.connection;
  if (conn?.saveData || conn?.effectiveType === 'slow-2g' || conn?.effectiveType === '2g') {
    return { maxDimension: 960, quality: 0.68 };
  }
  if (conn?.effectiveType === '3g') {
    return { maxDimension: 1200, quality: 0.74 };
  }
  return { maxDimension: 1440, quality: 0.78 };
}

/**
 * Downscales large camera photos on mobile before uploading so uploads succeed
 * reliably on slow 2G/3G networks and low-RAM devices. Falls back cleanly to the
 * original file if canvas optimization is unavailable or unsupported.
 */
export async function optimizePhotoForLowBandwidth(
  file: File,
  maxDimension?: number,
  quality?: number,
): Promise<{ blob: Blob; contentType: string; fileName: string }> {
  const adaptive = getLowBandwidthPhotoSettings();
  const targetMaxDim = maxDimension ?? adaptive.maxDimension;
  const targetQuality = quality ?? adaptive.quality;

  const rawMime = resolveStoryUploadContentType(file, file.name);
  const isSupportedPhotoMime =
    rawMime === 'image/jpeg' || rawMime === 'image/png' || rawMime === 'image/webp';

  if (isSupportedPhotoMime && file.size <= 120 * 1024) {
    return { blob: file, contentType: rawMime, fileName: file.name || 'photo.jpg' };
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return {
      blob: file,
      contentType: isSupportedPhotoMime ? rawMime : 'image/jpeg',
      fileName: file.name || 'photo.jpg',
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = window.setTimeout(() => reject(new Error('Image decode timed out')), 8000);
      el.onload = () => {
        window.clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Could not read photo'));
      };
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Empty image dimensions');
    }

    const scale = Math.min(1, targetMaxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }

    // Fill white background before JPEG export so transparent PNGs render cleanly
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Clear img src promptly to release decoded bitmap memory on low-RAM devices
    img.src = '';

    const compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((out) => resolve(out), 'image/jpeg', targetQuality),
    );
    canvas.width = 0;
    canvas.height = 0;

    if (!compressed || compressed.size === 0) {
      throw new Error('Could not compress image');
    }

    if (isSupportedPhotoMime && compressed.size >= file.size) {
      return { blob: file, contentType: rawMime, fileName: file.name || 'photo.jpg' };
    }

    const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '');
    return {
      blob: compressed,
      contentType: 'image/jpeg',
      fileName: `${baseName}.jpg`,
    };
  } catch {
    return {
      blob: file,
      contentType: isSupportedPhotoMime ? rawMime : 'image/jpeg',
      fileName: file.name || 'photo.jpg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Shrinks high-megapixel camera photos before loading into the avatar cropper so
 * low-RAM phones do not run out of memory decoding 12MP+ bitmaps.
 */
export async function optimizeImageForAvatar(file: File): Promise<Blob> {
  if (file.size <= 200 * 1024) return file;
  const result = await optimizePhotoForLowBandwidth(file, 720, 0.82);
  return result.blob;
}

/**
 * Materializes a File/Blob (especially Android content:// URIs or cloud picker
 * handles) into an in-memory ArrayBuffer-backed Blob so fetch() never fails
 * mid-upload with NotReadableError / "Failed to fetch".
 */
export async function materializeBlobForUpload(
  blob: Blob,
  fallbackMime?: string,
): Promise<Blob> {
  const mime =
    (blob.type || fallbackMime || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase() || 'application/octet-stream';
  try {
    const buffer = await blob.arrayBuffer();
    if (buffer.byteLength > 0) {
      return new Blob([buffer], { type: mime });
    }
  } catch {
    // Fall back to original blob if arrayBuffer fails
  }
  return blob;
}

/**
 * Detects browser network errors, CORS/auth-bridge 302 redirects (opaqueredirect
 * or HTML login pages returned instead of JSON), and transient 5xx proxy errors.
 */
export function isLikelyFetchNetworkOrRedirectError(
  error: unknown,
  res?: Response | null,
): boolean {
  if (res) {
    if (res.type === 'opaqueredirect' || res.status === 0 || res.status >= 500) {
      return true;
    }
    if (res.redirected && res.url && /aistudio\.google\.com|accounts\.google\.com/i.test(res.url)) {
      return true;
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') && !res.ok) {
      return true;
    }
  }
  if (!error) return false;
  const msg = String(
    error instanceof Error ? `${error.name} ${error.message}` : error,
  ).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('load failed') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('fetch') ||
    msg.includes('timed out') ||
    msg.includes('abort') ||
    msg.includes('notreadableerror') ||
    msg.includes('unexpected token <') ||
    msg.includes('cors')
  );
}

/**
 * Translates raw browser fetch errors into plain-language feedback so users never
 * see raw "Failed to fetch" messages.
 */
export function formatMediaFetchError(error: unknown, fallbackMessage: string): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Reconnect to the internet and try again.';
  }
  if (isLikelyFetchNetworkOrRedirectError(error)) {
    return 'Could not reach the media service right now. Check your connection or refresh the page and try again.';
  }
  const msg = error instanceof Error ? error.message.trim() : String(error || '').trim();
  return msg || fallbackMessage;
}

function encodeCanvasToDataUrl(
  canvas: HTMLCanvasElement,
  mime: 'image/jpeg' | 'image/webp',
  quality: number,
): string | null {
  try {
    const out = canvas.toDataURL(mime, quality);
    if (!out.startsWith(`data:${mime};base64,`)) {
      return null;
    }
    return out;
  } catch {
    return null;
  }
}

function estimateDataUrlBinarySize(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return 0;
  const b64 = dataUrl.slice(commaIdx + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(1, Math.floor((b64.length * 3) / 4) - padding);
}

/**
 * Compresses an image Blob into a compact base64 Data URL safe for Firestore
 * document fallback storage (well under the 1 MiB Firestore document cap).
 */
export async function compressPhotoForFirestore(
  blob: Blob,
  options?: {
    maxBinaryBytes?: number;
    maxDataUrlChars?: number;
    startMaxDim?: number;
    preferWebp?: boolean;
  },
): Promise<{ dataUrl: string; contentType: 'image/jpeg' | 'image/webp'; fileSize: number }> {
  const maxBinaryBytes = options?.maxBinaryBytes ?? 420 * 1024;
  const maxDataUrlChars = options?.maxDataUrlChars ?? 650000;
  const startMaxDim = options?.startMaxDim ?? 1280;
  const preferWebp = Boolean(options?.preferWebp);

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    throw new Error('Image compression requires a browser environment.');
  }

  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const timer = window.setTimeout(() => reject(new Error('Image decode timed out.')), 8000);
      el.onload = () => {
        window.clearTimeout(timer);
        resolve(el);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Could not read that photo.'));
      };
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Could not read photo dimensions.');
    }

    const dimCandidates = Array.from(
      new Set([startMaxDim, Math.min(startMaxDim, 960), Math.min(startMaxDim, 720), 480, 320]),
    ).sort((a, b) => b - a);
    const qualityCandidates = [0.78, 0.66, 0.54, 0.42];
    const mimeCandidates: Array<'image/webp' | 'image/jpeg'> = preferWebp
      ? ['image/webp', 'image/jpeg']
      : ['image/jpeg'];

    let bestCandidate: {
      dataUrl: string;
      contentType: 'image/jpeg' | 'image/webp';
      fileSize: number;
    } | null = null;

    for (const maxDim of dimCandidates) {
      const scale = Math.min(1, maxDim / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context unavailable.');
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const mime of mimeCandidates) {
        for (const quality of qualityCandidates) {
          const dataUrl = encodeCanvasToDataUrl(canvas, mime, quality);
          if (!dataUrl) continue;
          const fileSize = estimateDataUrlBinarySize(dataUrl);
          if (
            !bestCandidate ||
            dataUrl.length < bestCandidate.dataUrl.length
          ) {
            bestCandidate = { dataUrl, contentType: mime, fileSize };
          }
          if (dataUrl.length <= maxDataUrlChars && fileSize <= maxBinaryBytes) {
            canvas.width = 0;
            canvas.height = 0;
            img.src = '';
            return { dataUrl, contentType: mime, fileSize };
          }
        }
      }

      canvas.width = 0;
      canvas.height = 0;
    }

    img.src = '';
    if (
      bestCandidate &&
      bestCandidate.dataUrl.length <= maxDataUrlChars &&
      bestCandidate.fileSize <= maxBinaryBytes
    ) {
      return bestCandidate;
    }
    throw new Error('Photo is still too large to store directly. Please choose a smaller photo.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

