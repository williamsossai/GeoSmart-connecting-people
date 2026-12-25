import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  Lock,
  Maximize2,
  Mic,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldOff,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { ComposerAttachMenu } from './ComposerAttachMenu.tsx';
import { FamilyPromptsPanel } from './FamilyPromptsPanel.tsx';
import { OverflowMenu } from './OverflowMenu.tsx';
import { ZoomablePhotoStage } from './ZoomablePhotoStage.tsx';
import type {
  ElderConsentMethod,
  FamilyMemberWithPerson,
  FamilyStorySummary,
  StoryItemKind,
  StoryMediaType,
  StoryNarratorMode,
} from '../types.ts';
import {
  deleteFamilyStoryFs,
  getFamilyStoriesFs,
  getStoryPhotoFallbackFs,
  listSkippedPromptIdsFs,
  revokeConsentRecordFs,
  skipFamilyPromptFs,
  unskipFamilyPromptFs,
  updateFamilyStoryContentFs,
  updateFamilyStorySharingFs,
} from '../lib/firestore-repo.ts';
import { getPromptById, type FamilyPromptItem } from '../lib/family-prompts.ts';
import {
  formatCompactFileSize,
  formatDurationSeconds,
  formatMediaFetchError,
  MAX_STORY_MEDIA_BYTES,
  MAX_STORY_PHOTO_BYTES,
  materializeBlobForUpload,
  optimizePhotoForLowBandwidth,
  pickSupportedAudioRecorderMime,
  resolveStoryUploadContentType,
  STORY_LANGUAGE_OPTIONS,
} from '../lib/story-media-utils.ts';
import {
  deletePendingStoryUpload,
  enqueuePendingStoryUpload,
  listPendingStoryUploads,
  processPendingStoryUpload,
  type PendingStoryUploadItem,
} from '../lib/story-upload-queue.ts';
import {
  clearFormDraft,
  loadFormDraft,
  OFFLINE_SYNC_COMPLETE_EVENT,
  refreshPendingSyncCount,
  saveFormDraft,
} from '../lib/offline-sync.ts';
import { useTranslation } from '../i18n/LanguageContext.tsx';

type ComposerKind = 'voice_note' | 'photo' | 'story' | 'video';

interface PersonOption {
  personNumericId: number;
  label: string;
  shortName: string;
}

interface PersonMemoriesPanelProps {
  /** Lock panel to one person (used inside FamilyMemberDetailModal). Omit for full Stories Hub. */
  lockedPersonNumericId?: number;
  lockedPersonName?: string;
  /** Optional linked account UID when viewing a joined relative's profile so their own shared stories appear */
  lockedPersonLinkedUid?: string;
  /** Optional tree personId for Self so legacy/self items match both 0 and selfPersonId */
  selfTreePersonId?: number;
  /** Available family members when not locked */
  members?: FamilyMemberWithPerson[];
  selfDisplayName?: string;
  /** Pre-loaded stories or optional change callback */
  onStoriesChanged?: (stories: FamilyStorySummary[]) => void;
  /** Compact embedding inside a modal vs full page view */
  variant?: 'modal' | 'page';
  /** Show the Gentle Family Prompts library and Prompt of the Week */
  showPrompts?: boolean;
  /** Optional right-side header action when rendered as a standalone Family tab */
  headerAction?: React.ReactNode;
  /** Optional: open directly into the story/memory composer */
  initialOpenComposer?: boolean;
  /** Optional: pre-select the composer kind when opening directly */
  initialComposerKind?: ComposerKind;
  /** Optional: pre-select a specific gentle prompt ID when opening directly */
  initialPromptId?: string | null;
  /** Hide the inner heading when wrapped in a sheet that already has a header bar */
  hideHeader?: boolean;
  /** Render only the inline story composer form (used inside Share an update sheet, no nested modal) */
  composerOnly?: boolean;
  /** Called when Cancel is clicked in composerOnly mode */
  onComposerCancel?: () => void;
  /** Called after a story is saved in composerOnly mode */
  onComposerSaved?: (message: string) => void;
  /** Notifies parent when the inline full-page story composer opens or closes */
  onComposerOpenChange?: (open: boolean) => void;
}

export const PersonMemoriesPanel: React.FC<PersonMemoriesPanelProps> = ({
  lockedPersonNumericId,
  lockedPersonName,
  lockedPersonLinkedUid,
  selfTreePersonId,
  members = [],
  selfDisplayName = 'You',
  onStoriesChanged,
  variant = 'page',
  showPrompts = false,
  headerAction,
  initialOpenComposer = false,
  initialComposerKind = 'voice_note',
  initialPromptId = null,
  hideHeader = false,
  composerOnly = false,
  onComposerCancel,
  onComposerSaved,
  onComposerOpenChange,
}) => {
  const { currentUser, idToken } = useAuth();
  const { t } = useTranslation();
  const isPersonLocked = typeof lockedPersonNumericId === 'number';
  const MEMORY_DRAFT_KEY = `memory-composer-${isPersonLocked ? lockedPersonNumericId : 'hub'}`;
  const initialPromptItem = initialPromptId ? getPromptById(initialPromptId) : null;

  interface MemoryComposerDraft {
    composerKind: ComposerKind;
    selectedPersonId: number;
    title: string;
    description: string;
    languageChoice: string;
    customLanguage: string;
    visibility: 'private' | 'family';
    promptId?: string;
    narratorMode?: StoryNarratorMode;
    elderPersonNumericId?: number;
    elderManualName?: string;
    elderConsentMethod?: ElderConsentMethod;
    elderConsentNote?: string;
  }

  // Data state
  const [stories, setStories] = useState<FamilyStorySummary[]>([]);
  const [pendingItems, setPendingItems] = useState<PendingStoryUploadItem[]>([]);
  const [skippedPromptIds, setSkippedPromptIds] = useState<string[]>([]);
  const [busyPromptId, setBusyPromptId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Composer state
  const [composerOpen, setComposerOpen] = useState(
    Boolean(composerOnly || initialOpenComposer || initialPromptItem),
  );
  const [composerKind, setComposerKind] = useState<ComposerKind>(
    composerOnly ? 'story' : initialPromptItem ? 'story' : initialComposerKind,
  );
  const [selectedPersonId, setSelectedPersonId] = useState<number>(
    isPersonLocked ? lockedPersonNumericId! : 0,
  );
  const [title, setTitle] = useState(initialPromptItem ? initialPromptItem.question.slice(0, 120) : '');
  const [description, setDescription] = useState('');
  const [languageChoice, setLanguageChoice] = useState<string>('');
  const [customLanguage, setCustomLanguage] = useState<string>('');
  const [visibility, setVisibility] = useState<'private' | 'family'>('private');
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [selectedPrompt, setSelectedPrompt] = useState<FamilyPromptItem | null>(initialPromptItem);
  const [narratorMode, setNarratorMode] = useState<StoryNarratorMode>('self');
  const [elderPersonNumericId, setElderPersonNumericId] = useState<number>(0);
  const [elderManualName, setElderManualName] = useState('');
  const [elderConsentMethod, setElderConsentMethod] =
    useState<ElderConsentMethod>('verbal_in_person');
  const [elderConsentNote, setElderConsentNote] = useState('');
  const [draftRestored, setDraftRestored] = useState(false);

  // File / Voice recording state
  const [selectedBlob, setSelectedBlob] = useState<Blob | null>(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [selectedContentType, setSelectedContentType] = useState('');
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);

  // Lightweight 1-tap voice note recorder (minimal CPU/memory for low-end phones)
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);
  const recorderTimerRef = useRef<number | null>(null);
  const recorderStartMsRef = useRef<number>(0);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const audioVideoInputRef = useRef<HTMLInputElement | null>(null);
  const composerPageTopRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (composerOnly) return;
    onComposerOpenChange?.(composerOpen);
    if (composerOpen) {
      composerPageTopRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [composerOpen, composerOnly, onComposerOpenChange]);

  // Filter state (when page variant)
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterPersonId, setFilterPersonId] = useState<'all' | number>('all');
  const [filterKind, setFilterKind] = useState<'all' | StoryItemKind>('all');

  // Playback & media preview state
  const [activeMediaStoryId, setActiveMediaStoryId] = useState<number | null>(null);
  const [loadedMediaMap, setLoadedMediaMap] = useState<Record<number, string>>({});
  const [loadingMediaIds, setLoadingMediaIds] = useState<Record<number, boolean>>({});
  const loadedMediaRef = useRef<Record<number, string>>({});
  loadedMediaRef.current = loadedMediaMap;
  const mediaRequestedRef = useRef<Set<number>>(new Set());
  const [pendingLocalPreviewId, setPendingLocalPreviewId] = useState<string | null>(null);
  const [pendingLocalPreviewUrl, setPendingLocalPreviewUrl] = useState<string | null>(null);
  const [lightboxMedia, setLightboxMedia] = useState<{
    mediaType: 'photo' | 'video';
    src: string;
    title: string;
  } | null>(null);

  // Item actions
  const [sharingId, setSharingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [revokingConsentId, setRevokingConsentId] = useState<string | null>(null);
  const [retryingQueueId, setRetryingQueueId] = useState<string | null>(null);
  const [editingStoryId, setEditingStoryId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editLanguage, setEditLanguage] = useState('');
  const [savingEditStoryId, setSavingEditStoryId] = useState<number | null>(null);
  const [pendingShareStory, setPendingShareStory] = useState<FamilyStorySummary | null>(null);
  const [pendingDeleteStory, setPendingDeleteStory] = useState<FamilyStorySummary | null>(null);
  const [pendingRevokeConsentStory, setPendingRevokeConsentStory] =
    useState<FamilyStorySummary | null>(null);
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );

  const personOptions = useMemo<PersonOption[]>(() => {
    if (isPersonLocked) {
      return [
        {
          personNumericId: lockedPersonNumericId!,
          label: lockedPersonName || (lockedPersonNumericId === 0 ? 'You' : 'Selected person'),
          shortName: lockedPersonName || (lockedPersonNumericId === 0 ? 'You' : 'Relative'),
        },
      ];
    }
    const list: PersonOption[] = [
      {
        personNumericId: 0,
        label: `You (${selfDisplayName})`,
        shortName: 'You',
      },
    ];
    for (const m of members) {
      const full = `${m.firstName} ${m.lastName}`.trim();
      if (!full) continue;
      list.push({
        personNumericId: m.personId,
        label: full,
        shortName: m.firstName || full,
      });
    }
    return list;
  }, [isPersonLocked, lockedPersonNumericId, lockedPersonName, members, selfDisplayName]);

  useEffect(() => {
    if (isPersonLocked && typeof lockedPersonNumericId === 'number') {
      setSelectedPersonId(lockedPersonNumericId);
    }
  }, [isPersonLocked, lockedPersonNumericId]);

  const getFreshToken = async (): Promise<string> => {
    const token = (await currentUser?.getIdToken?.()) || idToken;
    if (!token) {
      throw new Error('Your session expired. Sign in again to continue.');
    }
    return token;
  };

  const loadAll = async () => {
    if (!currentUser?.uid) return;
    setLoading(true);
    try {
      const [remoteStories, queued, skips] = await Promise.all([
        getFamilyStoriesFs(currentUser.uid),
        listPendingStoryUploads(currentUser.uid),
        showPrompts
          ? listSkippedPromptIdsFs(currentUser.uid).catch(() => [] as string[])
          : Promise.resolve([] as string[]),
      ]);
      setStories(remoteStories);
      setPendingItems(queued);
      if (showPrompts) {
        setSkippedPromptIds(skips);
      }
      onStoriesChanged?.(remoteStories);
    } catch (loadErr: any) {
      console.error('Could not load saved memories:', loadErr);
      setError("We couldn't load saved memories right now. Check your connection and try again.");
      if (currentUser?.uid) {
        const queued = await listPendingStoryUploads(currentUser.uid);
        setPendingItems(queued);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [currentUser?.uid]);

  // Network listeners so user gets immediate connectivity awareness & retry option
  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
      void loadAll();
    };
    const onSynced = () => {
      void loadAll();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSynced);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener(OFFLINE_SYNC_COMPLETE_EVENT, onSynced);
    };
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!composerOpen || !currentUser?.uid) return;
    if (
      !title.trim() &&
      !description.trim() &&
      !languageChoice &&
      !customLanguage.trim() &&
      !selectedPrompt &&
      narratorMode === 'self'
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      saveFormDraft<MemoryComposerDraft>(currentUser.uid, MEMORY_DRAFT_KEY, {
        composerKind,
        selectedPersonId,
        title,
        description,
        languageChoice,
        customLanguage,
        visibility,
        promptId: selectedPrompt?.id || '',
        narratorMode,
        elderPersonNumericId,
        elderManualName,
        elderConsentMethod,
        elderConsentNote,
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    composerOpen,
    currentUser?.uid,
    MEMORY_DRAFT_KEY,
    composerKind,
    selectedPersonId,
    title,
    description,
    languageChoice,
    customLanguage,
    visibility,
    selectedPrompt,
    narratorMode,
    elderPersonNumericId,
    elderManualName,
    elderConsentMethod,
    elderConsentNote,
  ]);

  // Clean up preview URLs & microphone streams on unmount
  useEffect(() => {
    return () => {
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    };
  }, [previewObjectUrl]);

  useEffect(() => {
    return () => {
      if (pendingLocalPreviewUrl) URL.revokeObjectURL(pendingLocalPreviewUrl);
    };
  }, [pendingLocalPreviewUrl]);

  useEffect(() => {
    return () => {
      (Object.values(loadedMediaRef.current) as string[]).forEach((url) => {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      });
    };
  }, []);

  const stopRecorderTracks = () => {
    if (recorderTimerRef.current !== null) {
      window.clearInterval(recorderTimerRef.current);
      recorderTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore
        }
      }
      stopRecorderTracks();
    };
  }, []);

  const clearDraftMedia = () => {
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      setPreviewObjectUrl(null);
    }
    setSelectedBlob(null);
    setSelectedFileName('');
    setSelectedContentType('');
    if (photoInputRef.current) photoInputRef.current.value = '';
    if (videoInputRef.current) videoInputRef.current.value = '';
    if (audioVideoInputRef.current) audioVideoInputRef.current.value = '';
  };

  const resetComposer = (clearStoredDraft = false) => {
    clearDraftMedia();
    setTitle('');
    setDescription('');
    setLanguageChoice('');
    setCustomLanguage('');
    setVisibility('private');
    setConsentConfirmed(false);
    setSelectedPrompt(null);
    setNarratorMode('self');
    setElderPersonNumericId(0);
    setElderManualName('');
    setElderConsentMethod('verbal_in_person');
    setElderConsentNote('');
    setRecorderError(null);
    setRecordingSeconds(0);
    setDraftRestored(false);
    if (clearStoredDraft && currentUser?.uid) {
      clearFormDraft(currentUser.uid, MEMORY_DRAFT_KEY);
    }
  };

  const activePersonName = useMemo(() => {
    if (isPersonLocked) {
      return lockedPersonName || (lockedPersonNumericId === 0 ? 'You' : 'Selected relative');
    }
    const found = personOptions.find((p) => p.personNumericId === selectedPersonId);
    return found?.label || 'You';
  }, [isPersonLocked, lockedPersonName, lockedPersonNumericId, personOptions, selectedPersonId]);

  const activeShortPersonName = useMemo(() => {
    if (isPersonLocked) {
      return (lockedPersonName || 'You').split(' ')[0];
    }
    const found = personOptions.find((p) => p.personNumericId === selectedPersonId);
    return found?.shortName || 'You';
  }, [isPersonLocked, lockedPersonName, personOptions, selectedPersonId]);

  // ONE-TAP voice recording optimized for low-end phones (mono, 24kbps, 1s chunked, zero heavy canvas loops)
  const handleOneTapRecordToggle = async () => {
    setRecorderError(null);
    setError(null);

    if (isRecording && mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        stopRecorderTracks();
        setIsRecording(false);
      }
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setRecorderError(
        'Live microphone recording is not supported on this browser. Choose an existing audio file below instead.',
      );
      setComposerKind('voice_note');
      setComposerOpen(true);
      return;
    }

    try {
      clearDraftMedia();
      setComposerKind('voice_note');
      setComposerOpen(true);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;

      const preferredMime = pickSupportedAudioRecorderMime();
      const recorderOptions: MediaRecorderOptions = {
        audioBitsPerSecond: 24000,
      };
      if (preferredMime) {
        recorderOptions.mimeType = preferredMime;
      }

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, recorderOptions);
      } catch {
        // Ultra-safe fallback for older Android browsers rejecting bitrate/mime options
        recorder = new MediaRecorder(stream);
      }

      recorderChunksRef.current = [];
      mediaRecorderRef.current = recorder;
      recorderStartMsRef.current = Date.now();
      setRecordingSeconds(0);
      setIsRecording(true);

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          recorderChunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        stopRecorderTracks();
        setIsRecording(false);
        setRecorderError('Recording stopped unexpectedly. Try again or upload an audio file.');
      };

      recorder.onstop = () => {
        const rawMime =
          recorder.mimeType ||
          preferredMime ||
          recorderChunksRef.current[0]?.type ||
          'audio/webm';
        const cleanMime = rawMime.split(';')[0].trim().toLowerCase() || 'audio/webm';
        const finalMime = cleanMime === 'video/webm' ? 'audio/webm' : cleanMime;
        const blob = new Blob(recorderChunksRef.current, { type: finalMime });
        recorderChunksRef.current = [];
        stopRecorderTracks();
        setIsRecording(false);

        if (blob.size === 0) {
          setRecorderError('No audio was captured. Tap Record and speak near the microphone.');
          return;
        }

        const ext = finalMime.includes('mp4')
          ? 'm4a'
          : finalMime.includes('ogg')
            ? 'ogg'
            : finalMime.includes('wav')
              ? 'wav'
              : 'webm';
        const fileName = `voice-note-${Date.now()}.${ext}`;
        const localUrl = URL.createObjectURL(blob);
        if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
        setPreviewObjectUrl(localUrl);
        setSelectedBlob(blob);
        setSelectedFileName(fileName);
        setSelectedContentType(finalMime);

        setTitle((prev) => {
          if (prev.trim()) return prev;
          const dateLabel = new Date().toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
          });
          return selectedPersonId === 0
            ? `Voice note · ${dateLabel}`
            : `Voice note for ${activeShortPersonName} · ${dateLabel}`;
        });
      };

      // Chunk every 1000ms so low-RAM devices do not buffer everything in memory
      recorder.start(1000);
      recorderTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recorderStartMsRef.current) / 1000);
        setRecordingSeconds(elapsed);
        if (elapsed >= 600 && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 1000);
    } catch (err: any) {
      stopRecorderTracks();
      setIsRecording(false);
      const msg = String(err?.name || err?.message || '').toLowerCase();
      if (msg.includes('notallowed') || msg.includes('permission') || msg.includes('denied')) {
        setRecorderError('Microphone permission was blocked. Allow mic access or upload an audio file.');
      } else {
        setRecorderError('Could not start microphone. You can still attach an audio file below.');
      }
      setComposerKind('voice_note');
      setComposerOpen(true);
    }
  };

  const handlePhotoSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setRecorderError(null);
    setOptimizingPhoto(true);
    try {
      const optimized = await optimizePhotoForLowBandwidth(file);
      const materialized = await materializeBlobForUpload(
        optimized.blob,
        optimized.contentType,
      );
      if (materialized.size > MAX_STORY_PHOTO_BYTES) {
        setError('Please choose a photo smaller than 15 MB.');
        return;
      }
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      const localUrl = URL.createObjectURL(materialized);
      setPreviewObjectUrl(localUrl);
      setSelectedBlob(materialized);
      setSelectedFileName(optimized.fileName);
      setSelectedContentType(optimized.contentType);
      setTitle((prev) => {
        if (prev.trim()) return prev;
        const dateLabel = new Date().toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        });
        return selectedPersonId === 0
          ? `Family photo · ${dateLabel}`
          : `Photo of ${activeShortPersonName} · ${dateLabel}`;
      });
    } finally {
      setOptimizingPhoto(false);
    }
  };

  const handleAudioOrVideoFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setRecorderError(null);
    if (file.size === 0 || file.size > MAX_STORY_MEDIA_BYTES) {
      setError('Choose a non-empty file smaller than 50 MB.');
      return;
    }
    const contentType = resolveStoryUploadContentType(file, file.name);
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    const localUrl = URL.createObjectURL(file);
    setPreviewObjectUrl(localUrl);
    setSelectedBlob(file);
    setSelectedFileName(file.name);
    setSelectedContentType(contentType);
    if (contentType.startsWith('video/')) {
      setComposerKind('video');
    } else if (contentType.startsWith('audio/')) {
      setComposerKind('voice_note');
    }
  };

  const resolvedLanguage = useMemo(() => {
    if (languageChoice === '__custom__') return customLanguage.trim().slice(0, 60);
    return languageChoice.trim().slice(0, 60);
  }, [languageChoice, customLanguage]);

  const elderMemberOptions = useMemo(() => {
    return members
      .map((m) => ({
        personId: m.personId,
        label: `${m.firstName} ${m.lastName}`.trim(),
        isLiving: m.isLiving,
      }))
      .filter((m) => m.label.length > 0);
  }, [members]);

  const resolvedElderName = useMemo(() => {
    if (narratorMode !== 'elder_dictation') return '';
    if (elderPersonNumericId > 0) {
      const matched = elderMemberOptions.find((m) => m.personId === elderPersonNumericId);
      if (matched) return matched.label;
      if (isPersonLocked && lockedPersonNumericId === elderPersonNumericId && lockedPersonName) {
        return lockedPersonName;
      }
    }
    return elderManualName.trim().slice(0, 120);
  }, [
    narratorMode,
    elderPersonNumericId,
    elderMemberOptions,
    elderManualName,
    isPersonLocked,
    lockedPersonNumericId,
    lockedPersonName,
  ]);

  const handleSaveItem = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser?.uid) return;

    const cleanTitle = title.trim();
    if (!cleanTitle || cleanTitle.length > 120) {
      setError('Enter a short title (up to 120 characters).');
      return;
    }

    const cleanDescription = description.trim();
    let mediaType: StoryMediaType = 'text';
    let itemKind: StoryItemKind = 'story';

    if (composerKind === 'story') {
      if (!cleanDescription) {
        setError('Write the story or memory before saving.');
        return;
      }
      mediaType = 'text';
      itemKind = 'story';
    } else if (composerKind === 'photo') {
      if (!selectedBlob) {
        setError('Choose or take a photo first.');
        return;
      }
      mediaType = 'photo';
      itemKind = 'photo';
    } else if (composerKind === 'voice_note') {
      if (!selectedBlob) {
        setError('Tap Record to capture a voice note or choose an audio file.');
        return;
      }
      mediaType = 'audio';
      itemKind = 'voice_note';
    } else {
      if (!selectedBlob) {
        setError('Choose a video file to upload.');
        return;
      }
      mediaType = selectedContentType.startsWith('audio/') ? 'audio' : 'video';
      itemKind = mediaType === 'audio' ? 'voice_note' : 'video';
    }

    if (narratorMode === 'elder_dictation' && !resolvedElderName) {
      setError('Select a family elder or enter the name of the elder who dictated this answer.');
      return;
    }

    if (!consentConfirmed) {
      setError(
        narratorMode === 'elder_dictation'
          ? `Confirm that ${resolvedElderName || 'the elder'} agreed to record this answer and save the permission record.`
          : 'Confirm you have permission from any living people included in this item.',
      );
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);

    const targetPersonId = isPersonLocked ? lockedPersonNumericId! : selectedPersonId;
    const targetPersonName =
      targetPersonId === 0
        ? 'You'
        : isPersonLocked
          ? lockedPersonName || 'Relative'
          : personOptions.find((p) => p.personNumericId === targetPersonId)?.label || 'Relative';

    try {
      const queued = await enqueuePendingStoryUpload({
        userId: currentUser.uid,
        itemKind,
        mediaType,
        title: cleanTitle,
        description: cleanDescription,
        language: resolvedLanguage,
        personNumericId: targetPersonId,
        personName: targetPersonName,
        visibility,
        consentConfirmed,
        promptId: selectedPrompt?.id || '',
        promptQuestion: selectedPrompt?.question || '',
        narratorMode,
        narratorName: narratorMode === 'elder_dictation' ? resolvedElderName : '',
        dictatedByPersonNumericId:
          narratorMode === 'elder_dictation' ? elderPersonNumericId : 0,
        elderConsentMethod: narratorMode === 'elder_dictation' ? elderConsentMethod : undefined,
        elderConsentNote: narratorMode === 'elder_dictation' ? elderConsentNote.trim() : '',
        fileBlob: mediaType === 'text' ? null : selectedBlob,
        fileName: mediaType === 'text' ? 'story.txt' : selectedFileName || 'upload',
        contentType: mediaType === 'text' ? 'text/plain' : selectedContentType,
        fileSize: mediaType === 'text' ? 0 : selectedBlob?.size || 0,
      });

      setPendingItems((prev) => [queued, ...prev]);
      clearFormDraft(currentUser.uid, MEMORY_DRAFT_KEY);
      setDraftRestored(false);
      void refreshPendingSyncCount(currentUser.uid);

      const result = await processPendingStoryUpload(queued, currentUser.uid, getFreshToken);
      const updatedQueue = await listPendingStoryUploads(currentUser.uid);
      setPendingItems(updatedQueue);
      void refreshPendingSyncCount(currentUser.uid);

      if (result.success) {
        const wasElderDictation = narratorMode === 'elder_dictation';
        const chosenVisibility = visibility;
        const savedNotice = wasElderDictation
          ? chosenVisibility === 'family'
            ? 'Saved with elder permission recorded and shared with direct family connections.'
            : 'Saved privately to your profile with elder permission recorded.'
          : chosenVisibility === 'family'
            ? 'Saved and shared with direct family connections.'
            : 'Saved privately.';
        resetComposer(true);
        if (!composerOnly) {
          setComposerOpen(false);
        }
        const refreshed = await getFamilyStoriesFs(currentUser.uid);
        setStories(refreshed);
        onStoriesChanged?.(refreshed);
        setNotice(savedNotice);
        if (composerOnly) {
          onComposerSaved?.(savedNotice);
        }
      } else {
        if (!composerOnly) {
          resetComposer(true);
          setComposerOpen(false);
        }
        setError('error' in result ? result.error : 'Upload failed.');
      }
    } catch (saveErr: any) {
      setError(formatMediaFetchError(saveErr, 'Could not save this item.'));
    } finally {
      setSaving(false);
    }
  };

  const handleRetryQueueItem = async (item: PendingStoryUploadItem) => {
    if (!currentUser?.uid) return;
    setRetryingQueueId(item.id);
    setError(null);
    setNotice(null);
    try {
      const result = await processPendingStoryUpload(item.id, currentUser.uid, getFreshToken);
      const updatedQueue = await listPendingStoryUploads(currentUser.uid);
      setPendingItems(updatedQueue);
      void refreshPendingSyncCount(currentUser.uid);
      if (result.success) {
        const refreshed = await getFamilyStoriesFs(currentUser.uid);
        setStories(refreshed);
        onStoriesChanged?.(refreshed);
        setNotice(`"${item.title}" uploaded successfully.`);
      } else {
        setError('error' in result ? result.error : 'Retry failed.');
      }
    } catch (retryErr: any) {
      console.error('Retry memory upload failed:', retryErr);
      setError("We couldn't upload that item yet. Check your connection and try again.");
    } finally {
      setRetryingQueueId(null);
    }
  };

  const handleDiscardQueueItem = async (item: PendingStoryUploadItem) => {
    if (!currentUser?.uid) return;
    await deletePendingStoryUpload(item.id, getFreshToken);
    if (pendingLocalPreviewId === item.id && pendingLocalPreviewUrl) {
      URL.revokeObjectURL(pendingLocalPreviewUrl);
      setPendingLocalPreviewId(null);
      setPendingLocalPreviewUrl(null);
    }
    const updatedQueue = await listPendingStoryUploads(currentUser.uid);
    setPendingItems(updatedQueue);
    void refreshPendingSyncCount(currentUser.uid);
  };

  const handlePreviewPendingBlob = (item: PendingStoryUploadItem) => {
    if (!item.fileBlob) return;
    if (pendingLocalPreviewUrl) {
      URL.revokeObjectURL(pendingLocalPreviewUrl);
    }
    const url = URL.createObjectURL(item.fileBlob);
    setPendingLocalPreviewId(item.id);
    setPendingLocalPreviewUrl(url);
  };

  const fetchStoryMedia = useCallback(
    async (
      story: FamilyStorySummary,
      options?: {
        forceRetry?: boolean;
        isCancelled?: () => boolean;
        showErrorOnFailure?: boolean;
        openLightbox?: boolean;
      },
    ) => {
      if (!currentUser?.uid || !story.storyId || !story.storagePath) return;
      const existingUrl = loadedMediaRef.current[story.id];
      if (existingUrl) {
        setActiveMediaStoryId(story.id);
        if (options?.openLightbox && (story.mediaType === 'photo' || story.mediaType === 'video')) {
          setLightboxMedia({ mediaType: story.mediaType, src: existingUrl, title: story.title });
        }
        return;
      }
      if (!options?.forceRetry && mediaRequestedRef.current.has(story.id)) return;

      const isCancelled = options?.isCancelled || (() => false);
      mediaRequestedRef.current.add(story.id);
      setLoadingMediaIds((prev) => ({ ...prev, [story.id]: true }));
      if (options?.showErrorOnFailure) setError(null);

      try {
        if (story.mediaType === 'photo' && story.storagePath.includes('/smedia_')) {
          const directUrl = await getStoryPhotoFallbackFs(currentUser.uid, {
            storyId: story.storyId,
            ownerUid: story.ownerUid,
            storagePath: story.storagePath,
          });
          if (!isCancelled() && directUrl) {
            setLoadedMediaMap((prev) => (prev[story.id] ? prev : { ...prev, [story.id]: directUrl }));
            setActiveMediaStoryId(story.id);
            if (options?.openLightbox) {
              setLightboxMedia({ mediaType: 'photo', src: directUrl, title: story.title });
            }
            return;
          }
        }

        const token = await getFreshToken();
        const ownerQuery =
          story.ownerUid && story.ownerUid !== currentUser.uid
            ? `?ownerUid=${encodeURIComponent(story.ownerUid)}`
            : '';
        let response: Response | null = null;
        let fetchErr: unknown = null;
        try {
          response = await fetch(
            `/api/family/stories/${encodeURIComponent(story.storyId)}/media${ownerQuery}`,
            {
              redirect: 'manual',
              headers: { Authorization: `Bearer ${token}` },
            },
          );
        } catch (err) {
          fetchErr = err;
        }

        if (!response || !response.ok || response.type === 'opaqueredirect') {
          if (story.mediaType === 'photo') {
            const fallbackUrl = await getStoryPhotoFallbackFs(currentUser.uid, {
              storyId: story.storyId,
              ownerUid: story.ownerUid,
              storagePath: story.storagePath,
            });
            if (!isCancelled() && fallbackUrl) {
              setLoadedMediaMap((prev) =>
                prev[story.id] ? prev : { ...prev, [story.id]: fallbackUrl },
              );
              setActiveMediaStoryId(story.id);
              if (options?.openLightbox) {
                setLightboxMedia({ mediaType: 'photo', src: fallbackUrl, title: story.title });
              }
              return;
            }
          }
          if (fetchErr) throw fetchErr;
          if (!response || response.type === 'opaqueredirect') {
            throw new Error('Could not reach the media service.');
          }
          const errPayload = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(errPayload.error || 'Could not load this file.');
        }

        const blob = await response.blob();
        if (!isCancelled() && blob.size > 0) {
          const objectUrl = URL.createObjectURL(blob);
          setLoadedMediaMap((prev) => {
            if (prev[story.id]) {
              URL.revokeObjectURL(objectUrl);
              return prev;
            }
            return { ...prev, [story.id]: objectUrl };
          });
          setActiveMediaStoryId(story.id);
          if (options?.openLightbox && (story.mediaType === 'photo' || story.mediaType === 'video')) {
            setLightboxMedia({ mediaType: story.mediaType, src: objectUrl, title: story.title });
          }
        }
      } catch (mediaErr: any) {
        if (!isCancelled() && options?.showErrorOnFailure) {
          setError(formatMediaFetchError(mediaErr, 'Could not load this media item.'));
        }
      } finally {
        if (isCancelled() && !loadedMediaRef.current[story.id]) {
          mediaRequestedRef.current.delete(story.id);
        }
        if (!isCancelled()) {
          setLoadingMediaIds((prev) => {
            if (!prev[story.id]) return prev;
            const next = { ...prev };
            delete next[story.id];
            return next;
          });
        }
      }
    },
    [currentUser?.uid, idToken],
  );

  const loadRemoteMedia = async (story: FamilyStorySummary) => {
    await fetchStoryMedia(story, {
      forceRetry: true,
      showErrorOnFailure: true,
      openLightbox: story.mediaType === 'photo',
    });
  };

  const startEditingStory = (story: FamilyStorySummary) => {
    setError(null);
    setNotice(null);
    setEditingStoryId(story.id);
    setEditTitle(story.title);
    setEditDescription(story.description || '');
    setEditLanguage(story.language || '');
  };

  const cancelEditingStory = () => {
    setEditingStoryId(null);
    setEditTitle('');
    setEditDescription('');
    setEditLanguage('');
  };

  const executeSaveStoryEdit = async (story: FamilyStorySummary) => {
    if (!currentUser?.uid) return;
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      setError('Please add a title before saving.');
      return;
    }
    setSavingEditStoryId(story.id);
    setError(null);
    setNotice(null);
    try {
      const saved = await updateFamilyStoryContentFs(currentUser.uid, story.id, {
        title: trimmedTitle,
        description: editDescription.trim(),
        language: editLanguage.trim(),
      });
      const next = stories.map((item) =>
        item.id === story.id
          ? {
              ...item,
              title: saved.title,
              description: saved.description,
              language: saved.language || null,
            }
          : item,
      );
      setStories(next);
      onStoriesChanged?.(next);
      cancelEditingStory();
      setNotice('Changes saved.');
    } catch (editErr: any) {
      console.error('Could not save story edit:', editErr);
      setError(
        editErr instanceof Error && editErr.message
          ? editErr.message
          : "We couldn't save your changes right now. Check your connection and try again.",
      );
    } finally {
      setSavingEditStoryId(null);
    }
  };

  const executeStorySharing = async (
    story: FamilyStorySummary,
    nextVisibility: 'private' | 'family',
  ) => {
    if (!currentUser?.uid || nextVisibility === story.visibility) return;
    setSharingId(story.id);
    setError(null);
    setNotice(null);
    try {
      await updateFamilyStorySharingFs(currentUser.uid, story.id, nextVisibility);
      const next = stories.map((item) =>
        item.id === story.id ? { ...item, visibility: nextVisibility } : item,
      );
      setStories(next);
      onStoriesChanged?.(next);
      setNotice(
        nextVisibility === 'private'
          ? 'Updated to private. Only you can view this item.'
          : 'Shared with your direct family connections.',
      );
    } catch (shareErr: any) {
      console.error('Could not update story sharing:', shareErr);
      setError("We couldn't update who can see this item. Check your connection and try again.");
    } finally {
      setSharingId(null);
      setPendingShareStory(null);
    }
  };

  const executeDeleteStory = async (story: FamilyStorySummary) => {
    if (!currentUser?.uid) return;
    setDeletingId(story.id);
    setError(null);
    setNotice(null);
    try {
      const deleted = await deleteFamilyStoryFs(currentUser.uid, story.id);
      if (deleted.storagePath) {
        const token = await getFreshToken();
        await fetch('/api/family/stories/media', {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ storagePath: deleted.storagePath }),
        }).catch(() => {});
      }
      if (loadedMediaMap[story.id]) {
        if (loadedMediaMap[story.id].startsWith('blob:')) {
          URL.revokeObjectURL(loadedMediaMap[story.id]);
        }
        setLoadedMediaMap((prev) => {
          const copy = { ...prev };
          delete copy[story.id];
          return copy;
        });
      }
      mediaRequestedRef.current.delete(story.id);
      if (activeMediaStoryId === story.id) {
        setActiveMediaStoryId(null);
      }
      const next = stories.filter((item) => item.id !== story.id);
      setStories(next);
      onStoriesChanged?.(next);
      setNotice('Item deleted.');
    } catch (deleteErr: any) {
      console.error('Could not delete story:', deleteErr);
      setError("We couldn't delete this item right now. Check your connection and try again.");
    } finally {
      setDeletingId(null);
      setPendingDeleteStory(null);
    }
  };

  const executeRevokeElderConsent = async (story: FamilyStorySummary) => {
    if (!currentUser?.uid || !story.elderConsentId) return;
    setRevokingConsentId(story.elderConsentId);
    setError(null);
    setNotice(null);
    try {
      await revokeConsentRecordFs(currentUser.uid, story.elderConsentId);
      const refreshed = await getFamilyStoriesFs(currentUser.uid);
      setStories(refreshed);
      onStoriesChanged?.(refreshed);
      setNotice(
        story.visibility === 'family'
          ? 'Elder permission revoked and this story has been returned to private.'
          : 'Elder permission revoked.',
      );
    } catch (revokeErr: any) {
      console.error('Could not revoke elder permission:', revokeErr);
      setError("We couldn't revoke that permission right now. Check your connection and try again.");
    } finally {
      setRevokingConsentId(null);
      setPendingRevokeConsentStory(null);
    }
  };

  const handleSkipPrompt = async (promptId: string) => {
    if (!currentUser?.uid) return;
    setBusyPromptId(promptId);
    setError(null);
    try {
      await skipFamilyPromptFs(currentUser.uid, promptId);
      setSkippedPromptIds((prev) => (prev.includes(promptId) ? prev : [...prev, promptId]));
    } catch (skipErr: any) {
      console.error('Could not skip prompt:', skipErr);
      setError("We couldn't skip that prompt right now. Try again in a moment.");
    } finally {
      setBusyPromptId(null);
    }
  };

  const handleUnskipPrompt = async (promptId: string) => {
    if (!currentUser?.uid) return;
    setBusyPromptId(promptId);
    setError(null);
    try {
      await unskipFamilyPromptFs(currentUser.uid, promptId);
      setSkippedPromptIds((prev) => prev.filter((id) => id !== promptId));
    } catch (unskipErr: any) {
      console.error('Could not restore prompt:', unskipErr);
      setError("We couldn't restore that prompt right now. Try again in a moment.");
    } finally {
      setBusyPromptId(null);
    }
  };

  const matchesPerson = (personNumericId: number, dictatedByPersonNumericId?: number) => {
    if (isPersonLocked) {
      if (lockedPersonNumericId === 0) {
        return personNumericId === 0 || (selfTreePersonId ? personNumericId === selfTreePersonId : false);
      }
      return (
        personNumericId === lockedPersonNumericId ||
        dictatedByPersonNumericId === lockedPersonNumericId
      );
    }
    if (filterPersonId === 'all') return true;
    if (filterPersonId === 0) {
      return personNumericId === 0 || (selfTreePersonId ? personNumericId === selfTreePersonId : false);
    }
    return (
      personNumericId === filterPersonId ||
      dictatedByPersonNumericId === filterPersonId
    );
  };

  const answeredPromptIds = useMemo(() => {
    const ids = new Set<string>();
    for (const s of stories) {
      if (s.isOwner && s.promptId) {
        ids.add(s.promptId);
      }
    }
    return ids;
  }, [stories]);

  const visiblePendingItems = useMemo(
    () =>
      pendingItems.filter((item) =>
        matchesPerson(item.personNumericId, item.dictatedByPersonNumericId),
      ),
    [pendingItems, isPersonLocked, lockedPersonNumericId, filterPersonId, selfTreePersonId],
  );

  const visibleStories = useMemo(
    () =>
      stories.filter((story) => {
        if (isPersonLocked) {
          if (lockedPersonNumericId === 0) {
            // Own profile: match stories owned by you about yourself
            return (
              story.isOwner &&
              (story.personNumericId === 0 ||
                (selfTreePersonId ? story.personNumericId === selfTreePersonId : false))
            );
          }
          // Relative's profile: match your stories about/dictated by them,
          // plus authorized shared stories that a joined relative wrote about themselves
          const matchesOwnRecord =
            story.isOwner &&
            (story.personNumericId === lockedPersonNumericId ||
              story.dictatedByPersonNumericId === lockedPersonNumericId);
          const matchesJoinedRelativeSelfStory =
            Boolean(lockedPersonLinkedUid) &&
            story.ownerUid === lockedPersonLinkedUid &&
            story.personNumericId === 0;
          return matchesOwnRecord || matchesJoinedRelativeSelfStory;
        }
        if (!matchesPerson(story.personNumericId, story.dictatedByPersonNumericId)) return false;
        if (filterKind !== 'all' && story.itemKind !== filterKind) return false;
        return true;
      }),
    [
      stories,
      isPersonLocked,
      lockedPersonNumericId,
      lockedPersonLinkedUid,
      filterPersonId,
      filterKind,
      selfTreePersonId,
    ],
  );

  // Auto-load inline photo and video previews for visible stories
  useEffect(() => {
    if (!currentUser?.uid || composerOnly || isOffline || visibleStories.length === 0) return;
    let cancelled = false;
    const toPreview = visibleStories.filter(
      (s) =>
        (s.mediaType === 'photo' || s.mediaType === 'video') &&
        Boolean(s.storyId) &&
        Boolean(s.storagePath) &&
        !loadedMediaRef.current[s.id] &&
        !mediaRequestedRef.current.has(s.id),
    );
    if (toPreview.length === 0) return;
    toPreview.forEach((story) => {
      void fetchStoryMedia(story, { isCancelled: () => cancelled });
    });
    return () => {
      cancelled = true;
    };
  }, [visibleStories, currentUser?.uid, composerOnly, isOffline, fetchStoryMedia]);

  const renderKindIcon = (kind: StoryItemKind) => {
    switch (kind) {
      case 'photo':
        return <ImageIcon className="h-4 w-4" />;
      case 'voice_note':
        return <Mic className="h-4 w-4" />;
      case 'video':
        return <Video className="h-4 w-4" />;
      default:
        return <BookOpen className="h-4 w-4" />;
    }
  };

  const renderKindLabel = (kind: StoryItemKind) => {
    switch (kind) {
      case 'photo':
        return 'Photo';
      case 'voice_note':
        return 'Voice note';
      case 'video':
        return 'Video';
      default:
        return 'Story';
    }
  };

  const openQuickAction = (kind: ComposerKind) => {
    setError(null);
    setRecorderError(null);
    if (!composerOpen && !title.trim() && !description.trim()) {
      const saved = loadFormDraft<MemoryComposerDraft>(currentUser?.uid, MEMORY_DRAFT_KEY);
      if (saved?.data) {
        if (!isPersonLocked && typeof saved.data.selectedPersonId === 'number') {
          setSelectedPersonId(saved.data.selectedPersonId);
        }
        setTitle(saved.data.title || '');
        setDescription(saved.data.description || '');
        setLanguageChoice(saved.data.languageChoice || '');
        setCustomLanguage(saved.data.customLanguage || '');
        setVisibility(saved.data.visibility === 'family' ? 'family' : 'private');
        setSelectedPrompt(getPromptById(saved.data.promptId) || null);
        setNarratorMode(saved.data.narratorMode === 'elder_dictation' ? 'elder_dictation' : 'self');
        setElderPersonNumericId(saved.data.elderPersonNumericId || 0);
        setElderManualName(saved.data.elderManualName || '');
        setElderConsentMethod(saved.data.elderConsentMethod || 'verbal_in_person');
        setElderConsentNote(saved.data.elderConsentNote || '');
        setDraftRestored(true);
      }
    }
    setComposerKind(kind);
    setComposerOpen(true);
    if (kind !== composerKind) {
      clearDraftMedia();
    }
  };

  const openPromptComposer = (
    prompt: FamilyPromptItem,
    mode: 'story' | 'photo' | 'voice_note',
    elderMode = false,
  ) => {
    setError(null);
    setRecorderError(null);
    clearDraftMedia();
    setSelectedPrompt(prompt);
    if (!isPersonLocked) {
      setSelectedPersonId(0);
    }
    setComposerKind(mode);
    setTitle(prompt.question.slice(0, 120));
    setDescription('');
    setVisibility('private');
    setConsentConfirmed(false);
    setDraftRestored(false);
    if (elderMode) {
      setNarratorMode('elder_dictation');
      if (isPersonLocked && lockedPersonNumericId && lockedPersonNumericId > 0) {
        setElderPersonNumericId(lockedPersonNumericId);
        setElderManualName(lockedPersonName || '');
      }
    } else {
      setNarratorMode('self');
    }
    setComposerOpen(true);
  };

  const renderUnifiedStoryFields = () => (
    <>
      {isOffline && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg px-3.5 py-2.5 text-[13px] text-gs-warning-fg"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-gs-warning-fg mt-0.5" />
          <span>{t('stories.offlineNotice')}</span>
        </div>
      )}

      {draftRestored && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-gs-border bg-gs-green-tint px-3.5 py-2 text-[13px] text-gs-text"
        >
          <span>{t('connectivity.draftRestored')}</span>
          <button
            type="button"
            onClick={() => resetComposer(true)}
            className="min-h-11 px-2 shrink-0 font-semibold text-gs-green underline"
          >
            Clear
          </button>
        </div>
      )}

      {(error || recorderError) && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-gs-error-fg/25 bg-gs-error-bg px-3.5 py-2.5 text-[13px] text-gs-error-fg"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error || recorderError}</span>
        </div>
      )}

      {selectedPrompt && (
        <div className="rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg/70 px-3.5 py-2.5 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-gs-warning-fg">Answering family prompt</p>
            <p className="text-[13px] font-semibold text-gs-text mt-0.5 leading-snug">
              {selectedPrompt.question}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedPrompt(null)}
            className="min-h-11 px-2 text-xs font-semibold text-gs-muted hover:text-gs-text shrink-0 underline"
          >
            Clear
          </button>
        </div>
      )}

      {/* Story Title & Body */}
      <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-3">
        <label className="block text-[13px] font-semibold text-gs-text">
          Title
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
            required
            placeholder={`A family story about ${activeShortPersonName}`}
            className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3.5 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
          />
        </label>

        <div>
          <label
            htmlFor="story-composer-body"
            className="block text-[13px] font-semibold text-gs-text mb-1"
          >
            {composerKind === 'story' ? 'Your story *' : 'Story or note (optional)'}
          </label>
          <div className="rounded-xl border border-gs-border bg-gs-bg focus-within:border-gs-green focus-within:ring-2 focus-within:ring-gs-green transition">
            <textarea
              id="story-composer-body"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={5000}
              required={composerKind === 'story'}
              rows={composerKind === 'story' ? 5 : 3}
              placeholder={`Write a memory, saying, or family story about ${activeShortPersonName}…`}
              className="block w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-[15px] font-normal leading-relaxed text-gs-text focus:outline-none"
            />

            {/* Inline Attachment Tray (only shown when photo, voice, or video is chosen via +) */}
            {composerKind !== 'story' && (
              <div className="mx-3 mb-2 rounded-xl border border-gs-border bg-gs-surface p-3 space-y-2.5">
                {composerKind === 'photo' ? (
                  optimizingPhoto ? (
                    <p className="py-3 text-center text-[13px] text-gs-muted">
                      Preparing photo for fast upload…
                    </p>
                  ) : previewObjectUrl && selectedBlob ? (
                    <div className="space-y-2">
                      <img
                        src={previewObjectUrl}
                        alt="Selected story photo preview"
                        className="max-h-56 w-full rounded-lg object-contain bg-gs-bg border border-gs-border"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] text-gs-muted truncate">
                          {selectedFileName} · {formatCompactFileSize(selectedBlob.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => photoInputRef.current?.click()}
                          className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-bg hover:bg-gs-field text-[13px] font-semibold text-gs-green whitespace-nowrap"
                        >
                          Change photo
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => photoInputRef.current?.click()}
                      className="min-h-16 w-full rounded-lg border-2 border-dashed border-gs-border bg-gs-bg hover:bg-gs-field px-4 py-3 text-[13px] font-semibold text-gs-green inline-flex items-center justify-center gap-2 transition"
                    >
                      <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Tap to choose or take a photo</span>
                    </button>
                  )
                ) : composerKind === 'voice_note' ? (
                  isRecording ? (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-gs-error-fg/20 bg-gs-error-bg p-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-gs-error-fg animate-pulse" />
                        <div className="text-[13px] text-gs-text min-w-0">
                          <span className="font-semibold text-gs-error-fg">{t('stories.recording')}</span>
                          <span className="ml-2 font-mono font-semibold tabular-nums text-gs-text">
                            {formatDurationSeconds(recordingSeconds)}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleOneTapRecordToggle()}
                        className="min-h-11 px-4 rounded-full bg-gs-error-fg hover:opacity-90 text-gs-surface text-[13px] font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Square className="h-3.5 w-3.5 fill-current" />
                        <span>{t('stories.stop')}</span>
                      </button>
                    </div>
                  ) : previewObjectUrl && selectedBlob ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[12px] text-gs-text">
                        <span className="font-semibold">
                          Voice recording ready · {formatCompactFileSize(selectedBlob.size)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleOneTapRecordToggle()}
                          className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-bg text-[13px] font-semibold text-gs-green hover:bg-gs-field"
                        >
                          Record again
                        </button>
                      </div>
                      <audio className="w-full" controls src={previewObjectUrl} />
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => void handleOneTapRecordToggle()}
                        className="min-h-11 w-full rounded-lg border border-gs-green/35 bg-gs-green-tint hover:opacity-90 text-gs-green text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition"
                      >
                        <Mic className="h-4 w-4" aria-hidden="true" />
                        <span>Start recording</span>
                      </button>
                      <div className="text-center text-[12px] text-gs-muted">or choose an audio file</div>
                      <input
                        ref={audioVideoInputRef}
                        type="file"
                        accept="audio/mp4,audio/mpeg,audio/ogg,audio/webm,audio/x-m4a,audio/aac,audio/wav"
                        onChange={handleAudioOrVideoFileSelected}
                        className="block w-full rounded-lg border border-gs-border bg-gs-bg px-3 py-2 text-[13px] text-gs-text file:mr-3 file:rounded-full file:border-0 file:bg-gs-field file:px-3 file:py-1.5 file:text-gs-text"
                      />
                    </div>
                  )
                ) : selectedBlob ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Video className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />
                      <span className="text-[13px] text-gs-text truncate">
                        {selectedFileName} · {formatCompactFileSize(selectedBlob.size)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => videoInputRef.current?.click()}
                      className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-bg hover:bg-gs-field text-[13px] font-semibold text-gs-green whitespace-nowrap"
                    >
                      Change video
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="min-h-16 w-full rounded-lg border-2 border-dashed border-gs-border bg-gs-bg hover:bg-gs-field px-4 py-3 text-[13px] font-semibold text-gs-green inline-flex items-center justify-center gap-2 transition"
                  >
                    <Video className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Tap to choose a video</span>
                  </button>
                )}
              </div>
            )}

            {/* Bottom toolbar inside text box with + attach menu */}
            <div className="flex items-center justify-between gap-2 border-t border-gs-border/60 px-2.5 py-1.5">
              <ComposerAttachMenu
                disabled={saving || isRecording}
                buttonLabel="Attach photo, voice note, or video"
                activeSummary={
                  composerKind === 'photo'
                    ? 'Photo attached'
                    : composerKind === 'voice_note'
                      ? 'Voice note'
                      : composerKind === 'video'
                        ? 'Video attached'
                        : null
                }
                options={[
                  {
                    id: 'photo',
                    label: 'Photo',
                    icon: 'photo',
                    active: composerKind === 'photo',
                    onSelect: () => {
                      clearDraftMedia();
                      setError(null);
                      setRecorderError(null);
                      setComposerKind('photo');
                      photoInputRef.current?.click();
                    },
                  },
                  {
                    id: 'voice',
                    label: 'Voice note',
                    icon: 'voice',
                    active: composerKind === 'voice_note',
                    onSelect: () => {
                      clearDraftMedia();
                      setError(null);
                      setRecorderError(null);
                      setComposerKind('voice_note');
                    },
                  },
                  {
                    id: 'video',
                    label: 'Video',
                    icon: 'video',
                    active: composerKind === 'video',
                    onSelect: () => {
                      clearDraftMedia();
                      setError(null);
                      setRecorderError(null);
                      setComposerKind('video');
                      videoInputRef.current?.click();
                    },
                  },
                ]}
              />

              {composerKind !== 'story' && (
                <button
                  type="button"
                  disabled={isRecording || saving}
                  onClick={() => {
                    clearDraftMedia();
                    setComposerKind('story');
                    setError(null);
                    setRecorderError(null);
                  }}
                  className="min-h-11 px-2.5 text-[13px] font-semibold text-gs-error-fg hover:underline disabled:opacity-50"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Person, Narrator & Privacy Settings */}
      <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-3.5">
        {!isPersonLocked && (
          <label className="block text-[13px] font-semibold text-gs-text">
            Save to profile / person
            <select
              value={selectedPersonId}
              onChange={(e) => setSelectedPersonId(Number(e.target.value))}
              className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              {personOptions.map((p) => (
                <option key={p.personNumericId} value={p.personNumericId}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="space-y-2">
          <p className="text-[13px] font-semibold text-gs-text">Whose story is this?</p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={narratorMode === 'self'}
              onClick={() => {
                setNarratorMode('self');
                setConsentConfirmed(false);
              }}
              className={`min-h-11 rounded-full border px-3 text-[13px] font-semibold transition ${
                narratorMode === 'self'
                  ? 'border-gs-green bg-gs-green-tint text-gs-green'
                  : 'border-gs-border bg-gs-bg text-gs-text hover:bg-gs-field'
              }`}
            >
              My own story
            </button>
            <button
              type="button"
              aria-pressed={narratorMode === 'elder_dictation'}
              onClick={() => {
                setNarratorMode('elder_dictation');
                setConsentConfirmed(false);
                if (isPersonLocked && lockedPersonNumericId && lockedPersonNumericId > 0) {
                  setElderPersonNumericId(lockedPersonNumericId);
                  setElderManualName(lockedPersonName || '');
                }
              }}
              className={`min-h-11 rounded-full border px-3 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                narratorMode === 'elder_dictation'
                  ? 'border-gs-green bg-gs-green-tint text-gs-green'
                  : 'border-gs-border bg-gs-bg text-gs-text hover:bg-gs-field'
              }`}
            >
              <UserCheck className="h-4 w-4 shrink-0" />
              <span>Elder dictating</span>
            </button>
          </div>

          {narratorMode === 'elder_dictation' && (
            <div className="space-y-2.5 pt-2 border-t border-gs-border">
              {elderMemberOptions.length > 0 && (
                <label className="block text-[13px] font-semibold text-gs-text">
                  Which elder is dictating?
                  <select
                    value={elderPersonNumericId}
                    onChange={(e) => setElderPersonNumericId(Number(e.target.value))}
                    className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                  >
                    <option value={0}>Enter elder's name manually…</option>
                    {elderMemberOptions.map((m) => (
                      <option key={m.personId} value={m.personId}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {elderPersonNumericId === 0 && (
                <label className="block text-[13px] font-semibold text-gs-text">
                  Elder's name *
                  <input
                    type="text"
                    value={elderManualName}
                    onChange={(e) => setElderManualName(e.target.value)}
                    maxLength={120}
                    required={narratorMode === 'elder_dictation' && elderPersonNumericId === 0}
                    placeholder="e.g. Grandma Grace or Uncle Tunde"
                    className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                  />
                </label>
              )}

              <label className="block text-[13px] font-semibold text-gs-text">
                How the elder gave permission
                <select
                  value={elderConsentMethod}
                  onChange={(e) => setElderConsentMethod(e.target.value as ElderConsentMethod)}
                  className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                >
                  <option value="verbal_in_person">Verbal permission (in person)</option>
                  <option value="verbal_phone_video">Verbal permission (phone or video call)</option>
                  <option value="written_note">Written permission note</option>
                </select>
              </label>

              <label className="block text-[13px] font-semibold text-gs-text">
                Permission note (optional)
                <input
                  type="text"
                  value={elderConsentNote}
                  onChange={(e) => setElderConsentNote(e.target.value)}
                  maxLength={300}
                  placeholder="e.g. Sitting together in the compound on Sunday afternoon"
                  className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                />
              </label>
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-[13px] font-semibold text-gs-text">
            Language (optional)
            <select
              value={languageChoice}
              onChange={(e) => setLanguageChoice(e.target.value)}
              className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              <option value="">Not specified</option>
              {STORY_LANGUAGE_OPTIONS.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
              <option value="__custom__">Other language…</option>
            </select>
          </label>

          <label className="block text-[13px] font-semibold text-gs-text">
            Who can see this
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as 'private' | 'family')}
              className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            >
              <option value="private">Private — only me</option>
              <option value="family">Direct family connections</option>
            </select>
          </label>
        </div>

        {languageChoice === '__custom__' && (
          <label className="block text-[13px] font-semibold text-gs-text">
            Enter language name
            <input
              type="text"
              value={customLanguage}
              onChange={(e) => setCustomLanguage(e.target.value)}
              maxLength={60}
              placeholder="e.g. Isoko, Kalabari, Nupe, Cree"
              className="mt-1 w-full min-h-11 rounded-xl border border-gs-border bg-gs-bg px-3 py-2 text-[14px] font-normal text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
            />
          </label>
        )}

        <label className="flex items-start gap-2.5 rounded-xl border border-gs-border bg-gs-bg p-3 text-[13px] leading-relaxed text-gs-text cursor-pointer">
          <input
            type="checkbox"
            checked={consentConfirmed}
            onChange={(e) => setConsentConfirmed(e.target.checked)}
            required
            className="mt-0.5 h-4 w-4 shrink-0 accent-gs-green"
          />
          <span>
            {narratorMode === 'elder_dictation'
              ? `${resolvedElderName || 'This elder'} agreed for me to record this story and store this permission record (revocable anytime).`
              : 'I confirm I have permission from any living people featured in this story.'}
          </span>
        </label>
      </div>
    </>
  );

  if (composerOnly) {
    return (
      <form onSubmit={handleSaveItem} className="space-y-4">
        <input
          ref={photoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          onChange={(e) => {
            setComposerKind('photo');
            void handlePhotoSelected(e);
          }}
          className="hidden"
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm"
          onChange={(e) => {
            setComposerKind('video');
            handleAudioOrVideoFileSelected(e);
          }}
          className="hidden"
        />

        {renderUnifiedStoryFields()}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="inline-flex items-center gap-1.5 text-[12px] text-gs-muted">
            <Lock className="h-3.5 w-3.5 text-gs-green shrink-0" aria-hidden="true" />
            <span>{visibility === 'family' ? 'Shared with direct family' : 'Private — only me'}</span>
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={isRecording || saving}
              onClick={() => {
                resetComposer();
                setError(null);
                onComposerCancel?.();
              }}
              className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving || isRecording || optimizingPhoto}
              className="min-h-11 inline-flex items-center gap-2 rounded-full bg-gs-green px-6 py-2 text-[14px] font-semibold text-white hover:opacity-95 disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {saving
                  ? t('common.saving')
                  : composerKind === 'story'
                    ? t('stories.saveStory')
                    : composerKind === 'photo'
                      ? t('stories.savePhoto')
                      : composerKind === 'voice_note'
                        ? t('stories.saveVoiceNote')
                        : t('stories.saveVideo')}
              </span>
            </button>
          </div>
        </div>
      </form>
    );
  }

  const hasActiveStoryFilter = filterPersonId !== 'all' || filterKind !== 'all';

  if (composerOpen) {
    return (
      <div ref={composerPageTopRef} className="space-y-4">
        {/* Always-mounted hidden photo & video inputs so mobile browsers allow synchronous picker trigger */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          onChange={(e) => {
            setComposerKind('photo');
            void handlePhotoSelected(e);
          }}
          className="hidden"
        />
        <input
          ref={videoInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm"
          onChange={(e) => {
            setComposerKind('video');
            handleAudioOrVideoFileSelected(e);
          }}
          className="hidden"
        />

        {/* Normal Page Header (no modal overlay or dark backdrop) */}
        <div className="flex items-center gap-3 border-b border-gs-border pb-3">
          <button
            type="button"
            disabled={isRecording || saving}
            onClick={() => {
              setComposerOpen(false);
              resetComposer();
              setError(null);
              onComposerCancel?.();
            }}
            aria-label={isPersonLocked ? 'Back to memories' : 'Back'}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-gs-text hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Back</span>
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[17px] font-bold text-gs-text leading-tight">
              {selectedPrompt
                ? 'Answer family prompt'
                : isPersonLocked && lockedPersonNumericId !== 0
                  ? `Story about ${activeShortPersonName}`
                  : 'Write a family story'}
            </h3>
            <p className="truncate text-[12px] text-gs-muted">
              Private by default · Saved safely even on slow connections
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveItem} className="space-y-4">
          {renderUnifiedStoryFields()}

          {/* Page Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="inline-flex items-center gap-1.5 text-[12px] text-gs-muted">
              <Lock className="h-3.5 w-3.5 text-gs-green shrink-0" aria-hidden="true" />
              <span>{visibility === 'family' ? 'Shared with direct family' : 'Private — only me'}</span>
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={isRecording || saving}
                onClick={() => {
                  setComposerOpen(false);
                  resetComposer();
                  setError(null);
                  onComposerCancel?.();
                }}
                className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field transition disabled:opacity-40"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={saving || isRecording || optimizingPhoto}
                className="min-h-11 inline-flex items-center gap-2 rounded-full bg-gs-green px-6 py-2 text-[14px] font-semibold text-gs-surface hover:opacity-95 transition disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {saving
                    ? t('common.saving')
                    : composerKind === 'story'
                      ? t('stories.saveStory')
                      : composerKind === 'photo'
                        ? t('stories.savePhoto')
                        : composerKind === 'voice_note'
                          ? t('stories.saveVoiceNote')
                          : t('stories.saveVideo')}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className={variant === 'modal' ? 'space-y-3.5' : 'space-y-4'}>
      {/* Section Header (hidden when parent sheet already renders a header bar) */}
      {!hideHeader && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h4
              className={
                variant === 'modal'
                  ? 'text-sm font-semibold text-gs-text'
                  : 'text-xl sm:text-2xl font-bold text-gs-text'
              }
            >
              {isPersonLocked
                ? lockedPersonNumericId === 0
                  ? t('stories.yourMemories')
                  : t('stories.memoriesOf', { name: activeShortPersonName })
                : t('stories.hubTitle')}
            </h4>
            {variant === 'page' && (
              <p className="mt-0.5 text-xs text-gs-muted">
                {t('stories.subtitle')}
              </p>
            )}
          </div>
          {headerAction && <div className="shrink-0">{headerAction}</div>}
        </div>
      )}

      {/* Offline banner */}
      {isOffline && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg px-3.5 py-2.5 text-xs text-gs-warning-fg"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-gs-warning-fg mt-0.5" />
          <span>
            {t('stories.offlineNotice')}
          </span>
        </div>
      )}

      {/* Prompt of the Week & Gentle Prompt Library */}
      {showPrompts && (
        <FamilyPromptsPanel
          skippedPromptIds={skippedPromptIds}
          answeredPromptIds={answeredPromptIds}
          onSelectPrompt={openPromptComposer}
          onSkipPrompt={handleSkipPrompt}
          onUnskipPrompt={handleUnskipPrompt}
          busyPromptId={busyPromptId}
          compact={variant === 'modal'}
        />
      )}

      {/* Always-mounted hidden photo & video inputs so mobile browsers allow synchronous picker trigger */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/*"
        onChange={(e) => {
          if (!composerOpen) openQuickAction('photo');
          else setComposerKind('photo');
          void handlePhotoSelected(e);
        }}
        className="hidden"
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        onChange={(e) => {
          if (!composerOpen) openQuickAction('video');
          else setComposerKind('video');
          handleAudioOrVideoFileSelected(e);
        }}
        className="hidden"
      />

      {/* Single clean creation bar on the full Family Stories hub (person profiles lead with stories first) */}
      {showPrompts && (
        <button
          type="button"
          disabled={isRecording}
          onClick={() => openQuickAction('story')}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl border border-gs-border bg-gs-surface px-4 py-2 text-left transition hover:border-gs-green/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-50"
        >
          <span className="truncate text-[14px] font-medium text-gs-muted">
            Write your own family story…
          </span>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green-tint text-gs-green">
            <Plus className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      )}

      {/* Feedback messages */}
      {(error || notice || recorderError) && (
        <div
          role={error || recorderError ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            error || recorderError
              ? 'border-gs-error-fg/25 bg-gs-error-bg text-gs-error-fg'
              : 'border-gs-success-fg/25 bg-gs-success-bg text-gs-success-fg'
          }`}
        >
          {error || recorderError ? (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span>{error || recorderError || notice}</span>
        </div>
      )}

      {/* Pending / Retryable Uploads Queue */}
      {visiblePendingItems.length > 0 && (
        <div className="space-y-2 rounded-xl border border-gs-warning-fg/25 bg-gs-warning-bg/70 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <h5 className="text-xs font-bold text-gs-warning-fg">
              {t('stories.pendingHeading', { count: visiblePendingItems.length })}
            </h5>
          </div>
          <div className="space-y-2">
            {visiblePendingItems.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-gs-border bg-gs-surface p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-gs-text truncate">{item.title}</p>
                    <p className="text-[11px] text-gs-muted">
                      {renderKindLabel(item.itemKind)} · {item.personName}
                      {item.language ? ` · ${item.language}` : ''} ·{' '}
                      {formatCompactFileSize(item.fileSize)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.fileBlob && (
                      <button
                        type="button"
                        onClick={() => handlePreviewPendingBlob(item)}
                        className="min-h-11 px-3 rounded-full border border-gs-border bg-gs-surface hover:bg-gs-bg text-xs font-semibold text-gs-text whitespace-nowrap"
                      >
                        {t('stories.preview')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={retryingQueueId === item.id}
                      onClick={() => void handleRetryQueueItem(item)}
                      className="min-h-11 px-3.5 rounded-full bg-gs-green hover:opacity-95 text-gs-surface text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{retryingQueueId === item.id ? t('stories.retrying') : t('stories.retryUpload')}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Discard queued ${item.title}`}
                      onClick={() => void handleDiscardQueueItem(item)}
                      className="min-h-11 min-w-11 rounded-full border border-gs-border text-gs-muted hover:bg-gs-error-bg hover:text-gs-error-fg inline-flex items-center justify-center"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                {item.lastError && (
                  <p className="text-[11px] text-gs-warning-fg">{item.lastError}</p>
                )}
                {pendingLocalPreviewId === item.id && pendingLocalPreviewUrl && (
                  item.mediaType === 'photo' ? (
                    <img
                      src={pendingLocalPreviewUrl}
                      alt={item.title}
                      className="max-h-48 w-full rounded-lg object-contain bg-gs-field"
                    />
                  ) : item.mediaType === 'audio' ? (
                    <audio className="w-full" controls src={pendingLocalPreviewUrl} />
                  ) : item.mediaType === 'video' ? (
                    <video className="max-h-60 w-full rounded-lg bg-gs-text" controls playsInline src={pendingLocalPreviewUrl} />
                  ) : null
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Saved Stories Heading + Collapsible Filter Bar (Page Variant only) */}
      {!isPersonLocked && stories.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <span className="text-[13px] font-semibold text-gs-muted">
              Saved stories ({visibleStories.length})
            </span>
            <div className="flex items-center gap-1.5">
              {hasActiveStoryFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterPersonId('all');
                    setFilterKind('all');
                    setFiltersOpen(false);
                  }}
                  aria-label="Clear story filters"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] font-medium text-gs-muted hover:bg-gs-field hover:text-gs-text whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>All</span>
                </button>
              )}
              <button
                type="button"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((v) => !v)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-semibold whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                  filtersOpen || hasActiveStoryFilter
                    ? 'border-gs-green/40 bg-gs-green-tint text-gs-green'
                    : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Filter</span>
              </button>
            </div>
          </div>

          {filtersOpen && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gs-border bg-gs-surface p-2.5">
              <select
                aria-label="Filter by person"
                value={filterPersonId === 'all' ? 'all' : String(filterPersonId)}
                onChange={(e) =>
                  setFilterPersonId(e.target.value === 'all' ? 'all' : Number(e.target.value))
                }
                className="min-h-11 flex-1 min-w-[140px] rounded-lg border border-gs-border bg-gs-field px-3 py-1.5 text-[13px] font-medium text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                <option value="all">All people</option>
                {personOptions.map((p) => (
                  <option key={p.personNumericId} value={p.personNumericId}>
                    {p.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by memory type"
                value={filterKind}
                onChange={(e) => setFilterKind(e.target.value as 'all' | StoryItemKind)}
                className="min-h-11 flex-1 min-w-[140px] rounded-lg border border-gs-border bg-gs-field px-3 py-1.5 text-[13px] font-medium text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
              >
                <option value="all">All types</option>
                <option value="story">Stories</option>
                <option value="photo">Photos</option>
                <option value="voice_note">Voice notes</option>
                <option value="video">Videos</option>
              </select>
            </div>
          )}
        </div>
      )}

      {/* Saved Items List */}
      {loading ? (
        <p className="py-3 text-xs text-gs-muted">
          {t('common.loading')}
        </p>
      ) : visibleStories.length === 0 ? (
        isPersonLocked || !showPrompts ? (
          <div className="rounded-xl border border-dashed border-gs-border bg-gs-bg/60 px-4 py-4 space-y-1">
            <p className="text-[13px] leading-relaxed text-gs-muted">
              {isPersonLocked
                ? t('stories.emptyLocked', { name: lockedPersonNumericId === 0 ? 'you' : activeShortPersonName })
                : t('stories.emptyPage')}
            </p>
            <p className="text-[12px] text-gs-muted">
              Tap the + button to add a story, photo, voice note, or video.
            </p>
          </div>
        ) : (
          <p className="py-2 text-xs leading-relaxed text-gs-muted">
            {t('stories.emptyPage')}
          </p>
        )
      ) : (
        <div
          className={`${variant === 'modal' ? 'space-y-3' : 'grid gap-3 md:grid-cols-2'} ${
            !showPrompts ? 'pb-20' : ''
          }`}
        >
          {visibleStories.map((story) => {
            const loadedSrc = loadedMediaMap[story.id];
            const metadataParts = [
              renderKindLabel(story.itemKind),
              !isPersonLocked ? story.personName || 'You' : null,
              story.language ? story.language : null,
              story.visibility === 'private' ? 'Private' : 'Shared with family',
              new Date(story.createdAt).toLocaleDateString(),
            ].filter(Boolean);

            return (
              <article
                key={story.id}
                className="rounded-xl border border-gs-border bg-gs-surface p-3.5 sm:p-4 shadow-xs space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <div className="mt-0.5 rounded-lg bg-gs-green-tint p-2 text-gs-green shrink-0">
                      {renderKindIcon(story.itemKind)}
                    </div>
                    <div className="min-w-0">
                      {story.promptQuestion && (
                        <p className="text-[11px] font-medium text-gs-green leading-snug mb-0.5">
                          Prompt: {story.promptQuestion}
                        </p>
                      )}
                      <h5 className="text-sm font-bold text-gs-text truncate">{story.title}</h5>
                      <p className="mt-0.5 text-[11px] text-gs-muted">
                        {metadataParts.join(' · ')}
                      </p>
                      {story.narratorMode === 'elder_dictation' && story.narratorName && (
                        <p className="mt-0.5 text-[11px] text-gs-warning-fg">
                          Dictated by {story.narratorName}
                          {story.elderConsentRevoked
                            ? ' · Permission revoked (kept private)'
                            : story.elderConsentSummary
                              ? ` · ${story.elderConsentSummary}`
                              : ' · Permission recorded'}
                        </p>
                      )}
                      {!story.isOwner && (
                        <p className="mt-0.5 text-[11px] text-gs-muted">
                          Added by {story.ownerName}
                        </p>
                      )}
                    </div>
                  </div>

                  {story.isOwner && (
                    <OverflowMenu
                      label={`Options for ${story.title}`}
                      buttonClassName="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-field hover:text-gs-text"
                      items={[
                        {
                          id: 'edit-story',
                          label: 'Edit',
                          icon: <Pencil className="h-4 w-4" />,
                          disabled: savingEditStoryId === story.id,
                          onClick: () => startEditingStory(story),
                        },
                        {
                          id: 'toggle-sharing',
                          label:
                            story.visibility === 'private'
                              ? story.elderConsentRevoked
                                ? 'Cannot share (permission revoked)'
                                : 'Share with family'
                              : 'Make private',
                          icon:
                            story.visibility === 'private' ? (
                              <Users className="h-4 w-4" />
                            ) : (
                              <Lock className="h-4 w-4" />
                            ),
                          disabled:
                            sharingId === story.id ||
                            (story.visibility === 'private' && Boolean(story.elderConsentRevoked)),
                          onClick: () => {
                            if (story.visibility === 'private') {
                              setPendingShareStory(story);
                            } else {
                              void executeStorySharing(story, 'private');
                            }
                          },
                        },
                        ...(story.narratorMode === 'elder_dictation' &&
                        story.elderConsentId &&
                        !story.elderConsentRevoked
                          ? [
                              {
                                id: 'revoke-elder-consent',
                                label: 'Revoke elder permission',
                                icon: <ShieldOff className="h-4 w-4" />,
                                disabled: revokingConsentId === story.elderConsentId,
                                onClick: () => setPendingRevokeConsentStory(story),
                              },
                            ]
                          : []),
                        {
                          id: 'delete-story',
                          label: 'Delete item',
                          icon: <Trash2 className="h-4 w-4" />,
                          destructive: true,
                          dividerBefore: true,
                          disabled: deletingId === story.id,
                          onClick: () => setPendingDeleteStory(story),
                        },
                      ]}
                    />
                  )}
                </div>

                {editingStoryId === story.id ? (
                  <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5">
                    <label className="block space-y-1">
                      <span className="text-[12px] font-semibold text-gs-muted">Title</span>
                      <input
                        type="text"
                        maxLength={120}
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[12px] font-semibold text-gs-muted">
                        Story or note
                      </span>
                      <textarea
                        rows={4}
                        maxLength={5000}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        placeholder="Add or update your story details…"
                        className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] text-gs-text leading-relaxed focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[12px] font-semibold text-gs-muted">
                        Language (optional)
                      </span>
                      <input
                        type="text"
                        maxLength={60}
                        value={editLanguage}
                        onChange={(e) => setEditLanguage(e.target.value)}
                        placeholder="e.g. English, Igbo, Yoruba"
                        className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                      />
                    </label>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingEditStoryId === story.id}
                        onClick={cancelEditingStory}
                        className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-xs font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingEditStoryId === story.id || !editTitle.trim()}
                        onClick={() => void executeSaveStoryEdit(story)}
                        className="min-h-11 rounded-full bg-gs-green px-4 py-2 text-xs font-bold text-white hover:bg-gs-green-hover disabled:opacity-50"
                      >
                        {savingEditStoryId === story.id ? 'Saving…' : 'Save changes'}
                      </button>
                    </div>
                  </div>
                ) : (
                  story.description && (
                    <p className="text-xs leading-relaxed text-gs-text whitespace-pre-line">
                      {story.description}
                    </p>
                  )
                )}

                {story.mediaType === 'photo' && (
                  <div className="pt-0.5">
                    {loadedSrc ? (
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxMedia({
                            mediaType: 'photo',
                            src: loadedSrc,
                            title: story.title,
                          })
                        }
                        className="relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-gs-border bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                      >
                        <img
                          src={loadedSrc}
                          alt={story.title}
                          loading="lazy"
                          className="block max-h-72 w-full h-auto object-contain"
                        />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs"
                        >
                          <Maximize2 className="h-3 w-3" />
                          <span>View photo</span>
                        </span>
                      </button>
                    ) : loadingMediaIds[story.id] ? (
                      <div className="flex h-40 w-full items-center justify-center gap-1.5 rounded-xl border border-gs-border bg-gs-field/70 animate-pulse text-[12px] text-gs-muted">
                        <ImageIcon className="h-4 w-4" aria-hidden="true" />
                        <span>Loading photo preview…</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-gs-muted">
                          {formatCompactFileSize(story.fileSize)}
                        </span>
                        <button
                          type="button"
                          onClick={() => void loadRemoteMedia(story)}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface px-3.5 py-1.5 text-xs font-semibold text-gs-green hover:bg-gs-bg whitespace-nowrap"
                        >
                          <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Load photo</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {story.mediaType === 'video' && (
                  <div className="pt-0.5 space-y-1.5">
                    {loadedSrc ? (
                      <>
                        <div className="overflow-hidden rounded-xl border border-gs-border bg-black">
                          <video
                            className="block max-h-72 w-full h-auto bg-black object-contain"
                            controls
                            playsInline
                            preload="metadata"
                            src={loadedSrc}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-gs-muted">
                            {formatCompactFileSize(story.fileSize)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxMedia({
                                mediaType: 'video',
                                src: loadedSrc,
                                title: story.title,
                              })
                            }
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface px-3.5 py-1.5 text-xs font-semibold text-gs-green hover:bg-gs-bg whitespace-nowrap"
                          >
                            <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Expand video</span>
                          </button>
                        </div>
                      </>
                    ) : loadingMediaIds[story.id] ? (
                      <div className="flex h-40 w-full items-center justify-center gap-1.5 rounded-xl border border-gs-border bg-gs-field/70 animate-pulse text-[12px] text-gs-muted">
                        <Video className="h-4 w-4" aria-hidden="true" />
                        <span>Loading video preview…</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-gs-muted">
                          {formatCompactFileSize(story.fileSize)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void fetchStoryMedia(story, {
                              forceRetry: true,
                              showErrorOnFailure: true,
                            })
                          }
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface px-3.5 py-1.5 text-xs font-semibold text-gs-green hover:bg-gs-bg whitespace-nowrap"
                        >
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Load video</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {story.mediaType === 'audio' && (
                  <>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-gs-muted">
                        {formatCompactFileSize(story.fileSize)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadRemoteMedia(story)}
                        disabled={Boolean(loadingMediaIds[story.id])}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-surface px-3.5 py-1.5 text-xs font-semibold text-gs-green hover:bg-gs-bg disabled:opacity-50 whitespace-nowrap"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>
                          {loadingMediaIds[story.id]
                            ? 'Loading…'
                            : activeMediaStoryId === story.id && loadedSrc
                              ? 'Reload'
                              : 'Play'}
                        </span>
                      </button>
                    </div>
                    {activeMediaStoryId === story.id && loadedSrc && (
                      <audio className="w-full" controls src={loadedSrc} />
                    )}
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}

      {!showPrompts &&
        !composerOpen &&
        !pendingShareStory &&
        !pendingDeleteStory &&
        !pendingRevokeConsentStory &&
        !lightboxMedia && (
          <button
            type="button"
            disabled={isRecording}
            aria-label="Add a story or memory"
            title="Add a story or memory"
            onClick={() => openQuickAction('story')}
            className="fixed bottom-[88px] right-4 z-30 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gs-green text-white shadow-lg shadow-gs-green/25 transition hover:bg-gs-green-hover active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green disabled:opacity-50 md:bottom-6 md:right-6"
          >
            <Plus className="h-6 w-6" strokeWidth={2.5} aria-hidden="true" />
          </button>
        )}

      {/* Share confirmation dialog */}
      {pendingShareStory && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-gs-text/60 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && sharingId === null) {
              setPendingShareStory(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-memory-title"
            className="w-full max-w-sm space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-6 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h2 id="share-memory-title" className="text-base font-bold text-gs-text">
                Share “{pendingShareStory.title}” with family?
              </h2>
              <p className="text-xs leading-relaxed text-gs-muted">
                Only direct GeoSmart family connections can view this item. Confirm that everyone living featured in it has given permission.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={sharingId !== null}
                onClick={() => setPendingShareStory(null)}
                className="min-h-11 flex-1 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-xs font-medium text-gs-text hover:bg-gs-bg disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={sharingId !== null}
                onClick={() => void executeStorySharing(pendingShareStory, 'family')}
                className="min-h-11 flex-1 rounded-full bg-gs-green px-4 py-2 text-xs font-bold text-gs-surface hover:opacity-95 disabled:opacity-50"
              >
                {sharingId !== null ? 'Sharing…' : 'Share with family'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation dialog */}
      {pendingDeleteStory && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-gs-text/60 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && deletingId === null) {
              setPendingDeleteStory(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-memory-title"
            className="w-full max-w-sm space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-6 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h2 id="delete-memory-title" className="text-base font-bold text-gs-text">
                Delete “{pendingDeleteStory.title}”?
              </h2>
              <p className="text-xs leading-relaxed text-gs-muted">
                This permanently deletes this item for you and any connected family members.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={() => setPendingDeleteStory(null)}
                className="min-h-11 flex-1 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-xs font-medium text-gs-text hover:bg-gs-bg disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingId !== null}
                onClick={() => void executeDeleteStory(pendingDeleteStory)}
                className="min-h-11 flex-1 rounded-full bg-gs-error-fg px-4 py-2 text-xs font-bold text-gs-surface hover:opacity-90 disabled:opacity-50"
              >
                {deletingId !== null ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Revoke elder permission confirmation dialog */}
      {pendingRevokeConsentStory && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-gs-text/60 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && revokingConsentId === null) {
              setPendingRevokeConsentStory(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="revoke-consent-title"
            className="w-full max-w-sm space-y-4 rounded-2xl border border-gs-border bg-gs-surface p-6 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h2 id="revoke-consent-title" className="text-base font-bold text-gs-text">
                Revoke elder permission for “{pendingRevokeConsentStory.title}”?
              </h2>
              <p className="text-xs leading-relaxed text-gs-muted">
                This marks the permission recorded for {pendingRevokeConsentStory.narratorName || 'the elder'} as revoked, returns the story to Private if it was shared with family, and logs the change in your privacy audit trail.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                disabled={revokingConsentId !== null}
                onClick={() => setPendingRevokeConsentStory(null)}
                className="min-h-11 flex-1 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-xs font-medium text-gs-text hover:bg-gs-bg disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={revokingConsentId !== null}
                onClick={() => void executeRevokeElderConsent(pendingRevokeConsentStory)}
                className="min-h-11 flex-1 rounded-full bg-gs-error-fg px-4 py-2 text-xs font-bold text-gs-surface hover:opacity-90 disabled:opacity-50"
              >
                {revokingConsentId !== null ? 'Revoking…' : 'Revoke permission'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Photo & Video Lightbox */}
      {lightboxMedia && (
        <div
          className="fixed inset-0 z-[70] flex flex-col bg-black/90 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxMedia.title}
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxMedia(null);
          }}
        >
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 text-white sm:px-6">
            <span className="min-w-0 truncate text-[15px] font-bold text-white">
              {lightboxMedia.title}
            </span>
            <button
              type="button"
              onClick={() => setLightboxMedia(null)}
              aria-label={
                lightboxMedia.mediaType === 'video'
                  ? 'Close video preview'
                  : 'Close photo preview'
              }
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          {lightboxMedia.mediaType === 'video' ? (
            <div
              className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-6"
              onClick={(e) => {
                if (e.target === e.currentTarget) setLightboxMedia(null);
              }}
            >
              <video
                src={lightboxMedia.src}
                controls
                autoPlay
                playsInline
                className="max-h-full max-w-full h-auto w-auto rounded-xl bg-black object-contain shadow-2xl"
              />
            </div>
          ) : (
            <ZoomablePhotoStage
              src={lightboxMedia.src}
              alt={lightboxMedia.title}
              onBackdropClick={() => setLightboxMedia(null)}
              className="p-3 sm:p-6"
            />
          )}
        </div>
      )}
    </div>
  );
};
