import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Dices,
  FlipHorizontal,
  ImagePlus,
  Lock,
  RotateCw,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  AVATAR_BACKDROPS,
  AVATAR_CHARACTERS,
  AVATAR_FLAIRS,
  AVATAR_FRAMES,
  PHOTO_FILTER_PRESETS,
  createRandomAvatarStyle,
  getBackdropOption,
  getCharacterOption,
  getFrameOption,
  normalizeAvatarStyle,
  type AvatarStyle,
} from '../lib/avatar-presets.ts';
import {
  compressPhotoForFirestore,
  formatMediaFetchError,
  isLikelyFetchNetworkOrRedirectError,
  materializeBlobForUpload,
  optimizeImageForAvatar,
} from '../lib/story-media-utils.ts';
import { CharacterIllustration, FlairIcon, UserAvatar } from './UserAvatar.tsx';
import { useAuth } from './AuthContext.tsx';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';
import { PROFILE_AUDIENCE_OPTIONS } from '../lib/profile-sections.ts';
import type { ProfileAudienceLevel } from '../types.ts';

interface AvatarStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
  initialAvatarUrl?: string | null;
  initialAvatarStyle?: Partial<AvatarStyle> | null;
  initialPhotoAudience?: ProfileAudienceLevel;
  onSave: (result: {
    avatarUrl: string | null;
    avatarStyle: AvatarStyle;
    photoAudience: ProfileAudienceLevel;
  }) => Promise<void> | void;
}

type StudioTab = 'characters' | 'frames' | 'photo';

const CROP_CANVAS_SIZE = 256;

export const AvatarStudioModal: React.FC<AvatarStudioModalProps> = ({
  isOpen,
  onClose,
  firstName,
  lastName,
  displayName,
  initialAvatarUrl,
  initialAvatarStyle,
  initialPhotoAudience = 'only_me',
  onSave,
}) => {
  const { currentUser, idToken } = useAuth();
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStateRef = useRef<{ dragging: boolean; lastX: number; lastY: number }>({
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  const [tab, setTab] = useState<StudioTab>('characters');
  const [style, setStyle] = useState<AvatarStyle>(() => normalizeAvatarStyle(initialAvatarStyle));
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialAvatarUrl || null);
  const [photoAudience, setPhotoAudience] = useState<ProfileAudienceLevel>(initialPhotoAudience);
  const [popKey, setPopKey] = useState(0);
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Staged local photo editor state
  const [stagedImage, setStagedImage] = useState<HTMLImageElement | null>(null);
  const [stagedObjectUrl, setStagedObjectUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1.1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [filterId, setFilterId] = useState<string>('natural');
  const [editedPreviewDataUrl, setEditedPreviewDataUrl] = useState<string | null>(null);

  const googlePhotoUrl = currentUser?.photoURL?.startsWith('https://') ? currentUser.photoURL : null;

  useEffect(() => {
    if (!isOpen) return;
    const normalized = normalizeAvatarStyle(initialAvatarStyle);
    setStyle(normalized);
    setAvatarUrl(initialAvatarUrl || null);
    setPhotoAudience(initialPhotoAudience);
    setErrorMsg(null);
    setStagedImage(null);
    setEditedPreviewDataUrl(null);
    setZoom(1.1);
    setOffsetX(0);
    setOffsetY(0);
    setRotationDeg(0);
    setFlipX(false);
    setFilterId('natural');
    setTab(normalized.mode === 'photo' && initialAvatarUrl ? 'photo' : 'characters');
  }, [isOpen, initialAvatarStyle, initialAvatarUrl, initialPhotoAudience]);

  useEffect(() => {
    return () => {
      if (stagedObjectUrl) URL.revokeObjectURL(stagedObjectUrl);
    };
  }, [stagedObjectUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, saving, onClose]);

  const drawStagedToCanvas = (canvas: HTMLCanvasElement, img: HTMLImageElement, targetSize: number) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = targetSize;
    canvas.height = targetSize;
    ctx.clearRect(0, 0, targetSize, targetSize);

    const activePreset = PHOTO_FILTER_PRESETS.find((p) => p.id === filterId) || PHOTO_FILTER_PRESETS[0];
    ctx.filter = activePreset.cssFilter;

    const minDim = Math.min(img.naturalWidth, img.naturalHeight) || 1;
    const baseScale = targetSize / minDim;
    const scale = baseScale * zoom;

    ctx.save();
    ctx.translate(targetSize / 2 + offsetX, targetSize / 2 + offsetY);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.scale(flipX ? -scale : scale, scale);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    ctx.restore();
    ctx.filter = 'none';
  };

  useEffect(() => {
    if (!stagedImage) {
      setEditedPreviewDataUrl(null);
      return;
    }
    const canvas = previewCanvasRef.current || document.createElement('canvas');
    drawStagedToCanvas(canvas, stagedImage, CROP_CANVAS_SIZE);
    try {
      setEditedPreviewDataUrl(canvas.toDataURL('image/webp', 0.86));
    } catch {
      setEditedPreviewDataUrl(canvas.toDataURL('image/jpeg', 0.86));
    }
  }, [stagedImage, zoom, offsetX, offsetY, rotationDeg, flipX, filterId]);

  if (!isOpen) return null;

  const handleSurpriseMe = () => {
    setStagedImage(null);
    setEditedPreviewDataUrl(null);
    setStyle((prev) => createRandomAvatarStyle(prev));
    setPopKey((k) => k + 1);
  };

  const handleSelectFile = async (selectedFile: File | null | undefined) => {
    if (!selectedFile) return;
    setErrorMsg(null);
    if (!selectedFile.type.startsWith('image/')) {
      setErrorMsg('Please select a JPEG, PNG, WebP, or GIF image file.');
      return;
    }
    if (selectedFile.size > 15 * 1024 * 1024) {
      setErrorMsg('Please choose an image smaller than 15 MB.');
      return;
    }

    setPreparingPhoto(true);
    try {
      const optimizedBlob = await optimizeImageForAvatar(selectedFile);
      const nextObjectUrl = URL.createObjectURL(optimizedBlob);
      const img = new Image();
      img.onload = () => {
        if (stagedObjectUrl) URL.revokeObjectURL(stagedObjectUrl);
        setStagedObjectUrl(nextObjectUrl);
        setStagedImage(img);
        setZoom(1.1);
        setOffsetX(0);
        setOffsetY(0);
        setRotationDeg(0);
        setFlipX(false);
        setFilterId('natural');
        setStyle((prev) => ({ ...prev, mode: 'photo' }));
        setPopKey((k) => k + 1);
        setPreparingPhoto(false);
      };
      img.onerror = () => {
        URL.revokeObjectURL(nextObjectUrl);
        setPreparingPhoto(false);
        setErrorMsg('Could not read that image file. Try another photo.');
      };
      img.src = nextObjectUrl;
    } catch {
      setPreparingPhoto(false);
      setErrorMsg('Could not prepare that photo. Try another image.');
    }
  };

  const exportCroppedBlob = async (img: HTMLImageElement): Promise<{ blob: Blob; contentType: 'image/webp' | 'image/jpeg' }> => {
    const offscreen = document.createElement('canvas');
    drawStagedToCanvas(offscreen, img, CROP_CANVAS_SIZE);

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      offscreen.toBlob(resolve, 'image/webp', 0.78),
    );
    if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size <= 512 * 1024) {
      offscreen.width = 0;
      offscreen.height = 0;
      return { blob: webpBlob, contentType: 'image/webp' };
    }

    const jpegBlob = await new Promise<Blob | null>((resolve) =>
      offscreen.toBlob(resolve, 'image/jpeg', 0.78),
    );
    offscreen.width = 0;
    offscreen.height = 0;
    if (!jpegBlob) {
      throw new Error('Could not process this image in your browser.');
    }
    return { blob: jpegBlob, contentType: 'image/jpeg' };
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      let finalUrl = avatarUrl;
      const nextStyle: AvatarStyle = { ...style };

      if (stagedImage && nextStyle.mode === 'photo') {
        if (!navigator.onLine) {
          throw new Error('Photo upload needs an internet connection. You can pick an illustrated character right now and it will save immediately.');
        }
        const token = (await currentUser?.getIdToken?.()) || idToken;
        if (!token) {
          throw new Error('Sign in again before uploading a photo.');
        }
        const { blob, contentType } = await exportCroppedBlob(stagedImage);
        const uploadBlob = await materializeBlobForUpload(blob, contentType);
        let uploadRes: Response | null = null;
        let fetchErr: unknown = null;
        try {
          uploadRes = await fetch('/api/profile/avatar', {
            method: 'POST',
            redirect: 'manual',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': contentType,
            },
            body: uploadBlob,
          });
        } catch (err) {
          fetchErr = err;
        }

        let payload: { avatarUrl?: string; error?: string } = {};
        if (uploadRes && uploadRes.type !== 'opaqueredirect') {
          payload = (await uploadRes.json().catch(() => ({}))) as typeof payload;
        }

        if (uploadRes && uploadRes.ok && payload.avatarUrl) {
          finalUrl = payload.avatarUrl;
        } else if (
          !uploadRes ||
          isLikelyFetchNetworkOrRedirectError(fetchErr, uploadRes) ||
          (!uploadRes.ok && !payload.error)
        ) {
          const compact = await compressPhotoForFirestore(uploadBlob, {
            maxBinaryBytes: 112 * 1024,
            maxDataUrlChars: 155000,
            startMaxDim: 256,
            preferWebp: true,
          });
          finalUrl = compact.dataUrl;
        } else {
          throw new Error(payload.error || 'Could not upload your profile photo.');
        }
      }

      if (nextStyle.mode !== 'photo') {
        // Keep previously uploaded url null if switching to illustrated/initials, or clear if removed
        if (!finalUrl && initialAvatarUrl?.startsWith('/api/profile/avatar/') && navigator.onLine) {
          const token = (await currentUser?.getIdToken?.()) || idToken;
          if (token) {
            await fetch('/api/profile/avatar', {
              method: 'DELETE',
              redirect: 'manual',
              headers: { Authorization: `Bearer ${token}` },
            }).catch(() => {});
          }
        }
      }

      await onSave({
        avatarUrl: nextStyle.mode === 'photo' ? finalUrl : finalUrl || null,
        avatarStyle: nextStyle,
        photoAudience,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(
        isLikelyFetchNetworkOrRedirectError(err)
          ? formatMediaFetchError(err, 'Could not save your profile picture.')
          : formatFirestoreUiError(err, 'Could not save your profile picture.'),
      );
    } finally {
      setSaving(false);
    }
  };

  const activeBackdrop = getBackdropOption(style.backdrop);
  const activeCharacter = getCharacterOption(style.character);
  const activeFrame = getFrameOption(style.frame);

  const previewAvatarUrl =
    style.mode === 'photo'
      ? editedPreviewDataUrl || avatarUrl
      : null;

  const statusLine =
    style.mode === 'photo'
      ? `Photo${activeFrame.id !== 'none' ? ` · ${activeFrame.label}` : ''}`
      : style.mode === 'illustrated'
        ? `${activeCharacter.label} · ${activeBackdrop.label}${activeFrame.id !== 'none' ? ` · ${activeFrame.label}` : ''}`
        : `Initials · ${activeBackdrop.label}`;

  return (
    <div
      className="fixed inset-0 z-[60] bg-gs-text/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-studio-title"
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gs-border bg-gs-surface shadow-2xl"
      >
        {/* Header */}
        <div className="shrink-0 bg-gs-green px-4 sm:px-6 py-4 text-gs-surface flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-gs-surface/15 flex items-center justify-center text-gs-on-green-body shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="avatar-studio-title" className="font-bold text-base truncate">
                {t('avatar.title')}
              </h3>
              <p className="text-xs text-gs-on-green-label truncate">
                {t('avatar.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label={t('common.close')}
            disabled={saving}
            onClick={onClose}
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-gs-on-green-label hover:bg-gs-surface/10 hover:text-gs-surface transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Studio Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Live Stage Preview + Surprise Me */}
          <div className="rounded-2xl border border-gs-border bg-gs-bg p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div key={popKey} className="transition-transform duration-200">
                <UserAvatar
                  firstName={firstName}
                  lastName={lastName}
                  displayName={displayName}
                  avatarUrl={previewAvatarUrl}
                  avatarStyle={style}
                  size="xl"
                />
              </div>

              <div className="space-y-1">
                <p className="text-sm font-bold text-gs-text">
                  {displayName || `${firstName || ''} ${lastName || ''}`.trim() || 'Your Look'}
                </p>
                <p className="text-xs font-medium text-gs-green">{statusLine}</p>
                {/* Live mini previews for Nav & Family Tree */}
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-gs-muted">{t('avatar.previewLabel')}</span>
                  <UserAvatar
                    firstName={firstName}
                    lastName={lastName}
                    displayName={displayName}
                    avatarUrl={previewAvatarUrl}
                    avatarStyle={style}
                    size="xs"
                  />
                  <UserAvatar
                    firstName={firstName}
                    lastName={lastName}
                    displayName={displayName}
                    avatarUrl={previewAvatarUrl}
                    avatarStyle={style}
                    size="sm"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleSurpriseMe}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-warning-bg hover:opacity-90 text-gs-warning-fg px-4 py-2 text-xs font-bold transition active:scale-95"
              >
                <Dices className="w-4 h-4" />
                <span>{t('avatar.surpriseMe')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStagedImage(null);
                  setEditedPreviewDataUrl(null);
                  setStyle((prev) => ({ ...prev, mode: 'initials' }));
                  setPopKey((k) => k + 1);
                }}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-semibold transition ${
                  style.mode === 'initials'
                    ? 'border-gs-green bg-gs-green-tint text-gs-green'
                    : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-bg'
                }`}
              >
                <UserIcon className="w-3.5 h-3.5" />
                <span>{t('avatar.initials')}</span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-gs-error-bg border border-gs-error-fg/25 text-gs-error-fg text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-gs-border bg-gs-field p-1">
            <button
              type="button"
              onClick={() => setTab('characters')}
              className={`min-h-11 rounded-lg px-2 py-2 text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                tab === 'characters'
                  ? 'bg-gs-surface text-gs-green shadow-xs'
                  : 'text-gs-muted hover:text-gs-text'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{t('avatar.tabCharacters')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('frames')}
              className={`min-h-11 rounded-lg px-2 py-2 text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                tab === 'frames'
                  ? 'bg-gs-surface text-gs-green shadow-xs'
                  : 'text-gs-muted hover:text-gs-text'
              }`}
            >
              <FlairIcon flair="crown" className="w-3.5 h-3.5 shrink-0" />
              <span>{t('avatar.tabFrames')}</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('photo')}
              className={`min-h-11 rounded-lg px-2 py-2 text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                tab === 'photo'
                  ? 'bg-gs-surface text-gs-green shadow-xs'
                  : 'text-gs-muted hover:text-gs-text'
              }`}
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>{t('avatar.tabPhoto')}</span>
            </button>
          </div>

          {/* TAB 1: CHARACTERS & BACKDROPS */}
          {tab === 'characters' && (
            <div className="space-y-5">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-gs-muted">
                    Pick a Character
                  </span>
                  <span className="text-[11px] text-gs-muted">
                    {activeCharacter.tagline}
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                  {AVATAR_CHARACTERS.map((char) => {
                    const selected = style.mode === 'illustrated' && style.character === char.id;
                    return (
                      <button
                        key={char.id}
                        type="button"
                        onClick={() => {
                          setStagedImage(null);
                          setEditedPreviewDataUrl(null);
                          setStyle((prev) => ({ ...prev, mode: 'illustrated', character: char.id }));
                          setPopKey((k) => k + 1);
                        }}
                        className={`p-2.5 rounded-xl border text-center transition flex flex-col items-center gap-1.5 min-h-[88px] ${
                          selected
                            ? 'border-gs-green bg-gs-green-tint ring-2 ring-gs-green/20'
                            : 'border-gs-border bg-gs-surface hover:bg-gs-bg'
                        }`}
                      >
                        <div className={`w-11 h-11 rounded-full overflow-hidden shadow-xs ${activeBackdrop.gradientClass}`}>
                          <CharacterIllustration character={char.id} />
                        </div>
                        <span className="text-xs font-semibold text-gs-text">{char.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-gs-muted mb-2">
                  Backdrop Colour
                </span>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                  {AVATAR_BACKDROPS.map((bg) => {
                    const selected = style.backdrop === bg.id;
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        title={bg.label}
                        onClick={() => {
                          setStyle((prev) => ({
                            ...prev,
                            mode: prev.mode === 'photo' ? 'illustrated' : prev.mode,
                            backdrop: bg.id,
                          }));
                        }}
                        className={`min-h-11 rounded-xl p-1 border flex flex-col items-center justify-center gap-1 transition ${
                          selected
                            ? 'border-gs-green bg-gs-green-tint ring-2 ring-gs-green/20'
                            : 'border-gs-border bg-gs-surface hover:bg-gs-bg'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-gs-surface ${bg.gradientClass}`}
                        >
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <span className="text-[10px] font-medium text-gs-muted truncate max-w-full">
                          {bg.label.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: FRAMES & CORNER FLAIR */}
          {tab === 'frames' && (
            <div className="space-y-5">
              <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-gs-muted mb-2">
                  Decorative Ring Frame
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {AVATAR_FRAMES.map((frame) => {
                    const selected = style.frame === frame.id;
                    return (
                      <button
                        key={frame.id}
                        type="button"
                        onClick={() => {
                          setStyle((prev) => ({ ...prev, frame: frame.id }));
                          setPopKey((k) => k + 1);
                        }}
                        className={`p-3 rounded-xl border text-left transition flex items-center gap-3 min-h-[64px] ${
                          selected
                            ? 'border-gs-green bg-gs-green-tint ring-2 ring-gs-green/20'
                            : 'border-gs-border bg-gs-surface hover:bg-gs-bg'
                        }`}
                      >
                        <UserAvatar
                          firstName={firstName}
                          lastName={lastName}
                          avatarUrl={previewAvatarUrl}
                          avatarStyle={{ ...style, frame: frame.id }}
                          size="md"
                          showFlair={false}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-gs-text truncate">{frame.label}</p>
                          <p className="text-[11px] text-gs-muted truncate">{frame.description}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-gs-muted mb-2">
                  Corner Badge Flair
                </span>
                <div className="grid grid-cols-4 gap-2">
                  {AVATAR_FLAIRS.map((flair) => {
                    const selected = style.flair === flair.id;
                    return (
                      <button
                        key={flair.id}
                        type="button"
                        onClick={() => {
                          setStyle((prev) => ({ ...prev, flair: flair.id }));
                          setPopKey((k) => k + 1);
                        }}
                        className={`min-h-12 px-2 py-2 rounded-xl border text-xs font-semibold transition flex flex-col items-center justify-center gap-1 ${
                          selected
                            ? 'border-gs-green bg-gs-green text-gs-surface'
                            : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-bg'
                        }`}
                      >
                        {flair.id === 'none' ? (
                          <X className="w-4 h-4 opacity-70" />
                        ) : (
                          <FlairIcon flair={flair.id} className="w-4 h-4" />
                        )}
                        <span className="text-[11px]">{flair.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: UPLOAD & FUN PHOTO EDITOR */}
          {tab === 'photo' && (
            <div className="space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  void handleSelectFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={preparingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-gs-green bg-gs-green-tint hover:opacity-90 text-gs-green px-4 py-2 text-xs font-semibold transition disabled:opacity-60"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>{preparingPhoto ? t('avatar.preparingPhoto') : stagedImage ? t('avatar.chooseAnother') : t('avatar.uploadPhoto')}</span>
                </button>

                {googlePhotoUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setStagedImage(null);
                      setEditedPreviewDataUrl(null);
                      setAvatarUrl(googlePhotoUrl);
                      setStyle((prev) => ({ ...prev, mode: 'photo' }));
                      setPopKey((k) => k + 1);
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-gs-text px-4 py-2 text-xs font-semibold transition"
                  >
                    <Camera className="w-3.5 h-3.5 text-gs-green" />
                    <span>{t('avatar.useGooglePhoto')}</span>
                  </button>
                )}

                {(avatarUrl || stagedImage) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStagedImage(null);
                      setEditedPreviewDataUrl(null);
                      setAvatarUrl(null);
                      setStyle((prev) => ({ ...prev, mode: 'illustrated' }));
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-error-fg/25 bg-gs-error-bg hover:opacity-90 text-gs-error-fg px-4 py-2 text-xs font-semibold transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('avatar.removePhoto')}</span>
                  </button>
                )}
              </div>

              {preparingPhoto ? (
                <div className="rounded-2xl border border-gs-border bg-gs-bg p-6 text-center text-xs font-medium text-gs-muted">
                  {t('avatar.preparingPhoto')}
                </div>
              ) : stagedImage ? (
                <div className="rounded-2xl border border-gs-border bg-gs-bg p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row items-center gap-5">
                    {/* Interactive Drag-to-Pan Circular Cropper */}
                    <div className="space-y-1.5 text-center shrink-0">
                      <canvas
                        ref={previewCanvasRef}
                        width={CROP_CANVAS_SIZE}
                        height={CROP_CANVAS_SIZE}
                        onPointerDown={(e) => {
                          e.currentTarget.setPointerCapture(e.pointerId);
                          dragStateRef.current = { dragging: true, lastX: e.clientX, lastY: e.clientY };
                        }}
                        onPointerMove={(e) => {
                          if (!dragStateRef.current.dragging) return;
                          const dx = e.clientX - dragStateRef.current.lastX;
                          const dy = e.clientY - dragStateRef.current.lastY;
                          dragStateRef.current.lastX = e.clientX;
                          dragStateRef.current.lastY = e.clientY;
                          setOffsetX((x) => Math.max(-180, Math.min(180, x + dx * 1.4)));
                          setOffsetY((y) => Math.max(-180, Math.min(180, y + dy * 1.4)));
                        }}
                        onPointerUp={() => {
                          dragStateRef.current.dragging = false;
                        }}
                        className="h-44 w-44 rounded-full border-4 border-gs-surface shadow-md cursor-grab active:cursor-grabbing touch-none bg-gs-field"
                      />
                      <p className="text-[11px] text-gs-muted">{t('avatar.dragToReposition')}</p>
                    </div>

                    {/* Zoom / Rotate / Flip / Mood Filter Controls */}
                    <div className="flex-1 w-full space-y-3">
                      <div>
                        <div className="flex items-center justify-between text-xs font-semibold text-gs-text mb-1">
                          <span>{t('avatar.zoom')}</span>
                          <span className="tabular-nums">{zoom.toFixed(1)}×</span>
                        </div>
                        <input
                          type="range"
                          min="1"
                          max="2.8"
                          step="0.05"
                          value={zoom}
                          onChange={(e) => setZoom(Number(e.target.value))}
                          className="w-full accent-gs-green"
                        />
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setRotationDeg((deg) => (deg + 90) % 360)}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface px-3.5 py-1.5 text-xs font-semibold text-gs-text hover:bg-gs-field"
                        >
                          <RotateCw className="w-3.5 h-3.5" />
                          <span>{t('avatar.rotate90')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFlipX((f) => !f)}
                          className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
                            flipX
                              ? 'border-gs-green bg-gs-green-tint text-gs-green'
                              : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                          }`}
                        >
                          <FlipHorizontal className="w-3.5 h-3.5" />
                          <span>{t('avatar.flip')}</span>
                        </button>
                      </div>

                      <div>
                        <span className="block text-xs font-semibold text-gs-text mb-1.5">
                          {t('avatar.photoFilter')}
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {PHOTO_FILTER_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setFilterId(preset.id)}
                              className={`min-h-11 rounded-full border px-2 py-1 text-[11px] font-semibold transition ${
                                filterId === preset.id
                                  ? 'border-gs-green bg-gs-green-tint text-gs-green'
                                  : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className="rounded-2xl border-2 border-dashed border-gs-border bg-gs-bg hover:bg-gs-field hover:border-gs-green/50 p-6 text-center cursor-pointer transition space-y-2"
                >
                  <div className="w-11 h-11 rounded-full bg-gs-surface border border-gs-border text-gs-green flex items-center justify-center mx-auto shadow-2xs">
                    <ImagePlus className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-bold text-gs-text">
                    {t('avatar.tapChoosePhoto')}
                  </p>
                  <p className="text-[11px] text-gs-muted">
                    {t('avatar.tapChoosePhotoHint')}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Photo Visibility Control (Private by default; owner explicitly chooses who sees it) */}
          <div className="rounded-2xl border border-gs-border bg-gs-bg p-3.5 sm:p-4 space-y-2.5">
            <div className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-gs-text">Who can see your profile photo?</p>
                <p className="mt-0.5 text-[11px] leading-snug text-gs-muted">
                  Photos start private by default. Choose who is allowed to see yours in the family
                  tree and on your profile.
                </p>
              </div>
            </div>
            <div
              role="radiogroup"
              aria-label="Who can see your profile photo?"
              className="space-y-1.5"
            >
              {PROFILE_AUDIENCE_OPTIONS.map((opt) => {
                const selected = photoAudience === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setPhotoAudience(opt.value)}
                    className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                      selected
                        ? 'border-2 border-gs-green bg-gs-green-tint'
                        : 'border border-gs-border bg-gs-surface hover:bg-gs-field'
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-gs-text">{opt.label}</span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-gs-muted">
                        {opt.description}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                        selected ? 'border-gs-green' : 'border-gs-muted'
                      }`}
                    >
                      {selected && <span className="h-2.5 w-2.5 rounded-full bg-gs-green" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 bg-gs-bg px-4 sm:px-6 py-3 border-t border-gs-border flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="min-h-11 px-4 py-2 rounded-full border border-gs-border bg-gs-surface text-xs sm:text-sm font-medium text-gs-text hover:bg-gs-field"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={saving || preparingPhoto}
            onClick={() => void handleSave()}
            className="min-h-11 px-5 py-2 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs sm:text-sm font-semibold transition shadow-xs disabled:opacity-60"
          >
            {saving ? t('avatar.saving') : t('avatar.apply')}
          </button>
        </div>
      </div>
    </div>
  );
};
