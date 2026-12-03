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
