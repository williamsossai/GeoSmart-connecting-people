import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Flag,
  Flame,
  GitBranch,
  Globe,
  HandHeart,
  Heart,
  Image as ImageIcon,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  PartyPopper,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Square,
  Tag,
  Trash2,
  Type,
  Upload,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import { BranchPickerMenu } from './BranchPickerMenu.tsx';
import { ComposerAttachMenu } from './ComposerAttachMenu.tsx';
import { OverflowMenu } from './OverflowMenu.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import {
  addBranchWallCommentFs,
  createBranchWallPostFs,
  deleteBranchWallCommentFs,
  deleteBranchWallPhotoFallbackFs,
  deleteFamilyStoryFs,
  getAccessibleWallBranchesFs,
  getBranchWallPhotoFallbackFs,
  getFamilyStoriesFs,
  getStoryPhotoFallbackFs,
  listBranchWallEventsFs,
  listBranchWallPostsFs,
  removeBranchWallPostFs,
  reportBranchWallPostFs,
  saveBranchWallPhotoFallbackFs,
  setFamilyEventRsvpFs,
  toggleBranchWallReactionFs,
  updateBranchWallPostFs,
  updateFamilyStoryContentFs,
  updateFamilyStorySharingFs,
} from '../lib/firestore-repo.ts';
import { formatFamilyEventTypeLabel } from '../lib/branch-sharing.ts';
import { formatFriendlyDateYmd } from '../lib/profile-visibility.ts';
import { formatFirestoreUiError } from '../lib/firebase.ts';
import {
  MAX_STORY_MEDIA_BYTES,
  MAX_STORY_PHOTO_BYTES,
  compressPhotoForFirestore,
  formatCompactFileSize,
  formatDurationSeconds,
  formatMediaFetchError,
  isLikelyFetchNetworkOrRedirectError,
  materializeBlobForUpload,
  optimizePhotoForLowBandwidth,
  pickSupportedAudioRecorderMime,
  resolveStoryUploadContentType,
} from '../lib/story-media-utils.ts';
import type {
  AccessibleWallBranch,
  BranchWallFilterTab,
  BranchWallPost,
  BranchWallPostType,
  BranchWallReactionType,
  BranchWallReportReason,
  BranchWallTaggableCandidate,
  BranchWallTaggedPerson,
  FamilyEventRecord,
  FamilyEventRsvpStatus,
  FamilyMemberWithPerson,
  FamilyStorySummary,
} from '../types.ts';

const FamilyEventsView = lazy(() =>
  import('./FamilyEventsView.tsx').then((m) => ({ default: m.FamilyEventsView })),
);
const PersonMemoriesPanel = lazy(() =>
  import('./PersonMemoriesPanel.tsx').then((m) => ({ default: m.PersonMemoriesPanel })),
);

const REACTION_OPTIONS: Array<{
  type: BranchWallReactionType;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: 'heart', label: 'Love', Icon: Heart },
  { type: 'celebrate', label: 'Celebrate', Icon: PartyPopper },
  { type: 'warmth', label: 'Warmth', Icon: Flame },
  { type: 'amen', label: 'Blessing', Icon: HandHeart },
];

const REPORT_REASONS: Array<{ value: BranchWallReportReason; label: string }> = [
  { value: 'privacy_concern', label: 'Privacy concern' },
  { value: 'inappropriate', label: 'Inappropriate content' },
  { value: 'harassment', label: 'Harassment or disrespect' },
  { value: 'inaccurate', label: 'Inaccurate family information' },
  { value: 'spam', label: 'Spam or unrelated' },
];

const VIDEO_EXT_RE = /\.(mp4|mov|m4v|avi|mkv|wmv|flv|3gp|webm)$/i;

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= 0) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}

function getReasonLabel(reason: BranchWallReportReason): string {
  return REPORT_REASONS.find((r) => r.value === reason)?.label || reason;
}

function getEventBadgeParts(ymd?: string | null): { month: string; day: string } | null {
  if (!ymd) return null;
  const parts = ymd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  if (Number.isNaN(dt.getTime())) return null;
  return {
    month: dt.toLocaleDateString(undefined, { month: 'short' }).toUpperCase(),
    day: String(dt.getDate()),
  };
}

interface FamilyWallViewProps {
  headerAction?: React.ReactNode;
  topBanner?: React.ReactNode;
  externalSearchQuery?: string;
  embedded?: boolean;
  members?: FamilyMemberWithPerson[];
  requestedWallAction?: { type: 'stories' | 'events'; promptId?: string; returnTo?: 'home'; nonce: number } | null;
  onConsumeWallAction?: () => void;
  onReturnHome?: () => void;
}

export const FamilyWallView: React.FC<FamilyWallViewProps> = ({
  headerAction,
  topBanner,
  externalSearchQuery = '',
  embedded = false,
  members = [],
  requestedWallAction = null,
  onConsumeWallAction,
  onReturnHome,
}) => {
  const { currentUser, idToken, userOverview } = useAuth();
  const [branches, setBranches] = useState<AccessibleWallBranch[]>([]);
  const [selectedBranchKey, setSelectedBranchKey] = useState<string>('');
  const [posts, setPosts] = useState<BranchWallPost[]>([]);
  const [branchEvents, setBranchEvents] = useState<FamilyEventRecord[]>([]);
  const [stories, setStories] = useState<FamilyStorySummary[]>([]);
  const [loadingStories, setLoadingStories] = useState(false);
  const [filterTab, setFilterTab] = useState<BranchWallFilterTab>('all');
  const [filterOpen, setFilterOpen] = useState(false);

  const [loadingBranches, setLoadingBranches] = useState(true);
  const [loadingWall, setLoadingWall] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );

  // Events & Stories sheets (mounted inside Updates without adding a 5th Family tab)
  const [eventsSheetOpen, setEventsSheetOpen] = useState(false);
  const [eventsSheetInitialCreate, setEventsSheetInitialCreate] = useState(false);
  const [storiesSheetOpen, setStoriesSheetOpen] = useState(false);
  const [storiesComposerActive, setStoriesComposerActive] = useState(false);
  const [storiesReturnToHome, setStoriesReturnToHome] = useState(false);
  const [storiesSheetOpenComposer, setStoriesSheetOpenComposer] = useState(false);
  const [storiesSheetComposerKind, setStoriesSheetComposerKind] = useState<
    'story' | 'voice_note' | 'photo' | 'video'
  >('story');
  const [storiesSheetPromptId, setStoriesSheetPromptId] = useState<string | null>(null);

  // Story inline media & actions
  const [storyMediaMap, setStoryMediaMap] = useState<Record<number, string>>({});
  const [loadingStoryMediaIds, setLoadingStoryMediaIds] = useState<Record<number, boolean>>({});
  const storyMediaRef = useRef<Record<number, string>>({});
  storyMediaRef.current = storyMediaMap;
  const storyMediaRequestedRef = useRef<Set<number>>(new Set());
  const [togglingStoryShareId, setTogglingStoryShareId] = useState<number | null>(null);
  const [confirmDeleteStoryId, setConfirmDeleteStoryId] = useState<number | null>(null);
  const [deletingStoryId, setDeletingStoryId] = useState<number | null>(null);

  // Full-size media lightbox viewer (for story photos/videos & branch wall photos)
  const [activeMediaViewer, setActiveMediaViewer] = useState<{
    mediaType: 'photo' | 'video';
    url: string;
    authorName: string;
    subtitle: string;
    title?: string;
    body?: string;
  } | null>(null);
  const [viewerPhotoZoomed, setViewerPhotoZoomed] = useState(false);

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerTab, setComposerTab] = useState<'post' | 'story' | 'event'>('post');
  const [composerMode, setComposerMode] = useState<BranchWallPostType>('text');
  const [postBody, setPostBody] = useState('');
  const [selectedTags, setSelectedTags] = useState<BranchWallTaggableCandidate[]>([]);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
  const [postTargetBranchKeys, setPostTargetBranchKeys] = useState<string[]>([]);
  const [postBranchPickerOpen, setPostBranchPickerOpen] = useState(false);
  const [postBranchSearch, setPostBranchSearch] = useState('');
  const [postBranchShowMore, setPostBranchShowMore] = useState(false);
  const [postingProgressLabel, setPostingProgressLabel] = useState<string | null>(null);
  const [selectedBlob, setSelectedBlob] = useState<Blob | null>(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [selectedContentType, setSelectedContentType] = useState('');
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [optimizingPhoto, setOptimizingPhoto] = useState(false);
  const [posting, setPosting] = useState(false);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recorderStreamRef = useRef<MediaStream | null>(null);
  const recorderChunksRef = useRef<Blob[]>([]);
  const recorderTimerRef = useRef<number | null>(null);
  const recorderStartMsRef = useRef<number>(0);

  // Authenticated media cache for loaded posts
  const [loadedMediaMap, setLoadedMediaMap] = useState<Record<string, string>>({});
  const [loadingMediaIds, setLoadingMediaIds] = useState<Record<string, boolean>>({});
  const loadedMediaRef = useRef<Record<string, string>>({});
  loadedMediaRef.current = loadedMediaMap;
  const postMediaRequestedRef = useRef<Set<string>>(new Set());

  // Per-post interactive states
  const [busyReactionId, setBusyReactionId] = useState<string | null>(null);
  const [openCommentPostIds, setOpenCommentPostIds] = useState<Set<string>>(() => new Set());
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [busyCommentPostId, setBusyCommentPostId] = useState<string | null>(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editPostBody, setEditPostBody] = useState('');
  const [savingPostEditId, setSavingPostEditId] = useState<string | null>(null);
  const [editingStoryId, setEditingStoryId] = useState<number | null>(null);
  const [editStoryTitle, setEditStoryTitle] = useState('');
  const [editStoryDescription, setEditStoryDescription] = useState('');
  const [editStoryLanguage, setEditStoryLanguage] = useState('');
  const [savingStoryEditId, setSavingStoryEditId] = useState<number | null>(null);
  const [reportingPostId, setReportingPostId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState<BranchWallReportReason>('privacy_concern');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [busyRsvpEventKey, setBusyRsvpEventKey] = useState<string | null>(null);

  const selectedBranch = useMemo(
    () => branches.find((b) => b.branchKey === selectedBranchKey) || null,
    [branches, selectedBranchKey],
  );

  const getFreshToken = useCallback(async (): Promise<string> => {
    const token = (await currentUser?.getIdToken?.()) || idToken;
    if (!token) throw new Error('Your session expired. Please sign in again.');
    return token;
  }, [currentUser, idToken]);

  const stopRecorderTracks = useCallback(() => {
    if (recorderTimerRef.current !== null) {
      window.clearInterval(recorderTimerRef.current);
      recorderTimerRef.current = null;
    }
    if (recorderStreamRef.current) {
      recorderStreamRef.current.getTracks().forEach((track) => track.stop());
      recorderStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopRecorderTracks();
    };
  }, [stopRecorderTracks]);

  useEffect(() => {
    return () => {
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    };
  }, [previewObjectUrl]);

  useEffect(() => {
    storyMediaRequestedRef.current.clear();
    postMediaRequestedRef.current.clear();
  }, [currentUser?.uid]);

  useEffect(() => {
    if (!activeMediaViewer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveMediaViewer(null);
        setViewerPhotoZoomed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeMediaViewer]);

  useEffect(() => {
    return () => {
      (Object.values(loadedMediaRef.current) as string[]).forEach((url) => {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      });
      (Object.values(storyMediaRef.current) as string[]).forEach((url) => {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      });
    };
  }, []);

  const lastHandledWallActionNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!requestedWallAction) return;
    if (requestedWallAction.nonce <= lastHandledWallActionNonceRef.current) return;
    lastHandledWallActionNonceRef.current = requestedWallAction.nonce;
    if (requestedWallAction.type === 'stories') {
      setEventsSheetOpen(false);
      if (requestedWallAction.promptId) {
        setStoriesSheetPromptId(requestedWallAction.promptId);
        setStoriesSheetComposerKind('story');
        setStoriesSheetOpenComposer(true);
        setStoriesReturnToHome(requestedWallAction.returnTo === 'home');
        setStoriesSheetOpen(true);
      } else {
        setFilterTab('all');
        setStoriesSheetPromptId(null);
        setStoriesReturnToHome(false);
        setStoriesSheetOpen(false);
      }
    } else if (requestedWallAction.type === 'events') {
      setStoriesSheetPromptId(null);
      setStoriesReturnToHome(false);
      setStoriesSheetOpen(false);
      setEventsSheetInitialCreate(false);
      setEventsSheetOpen(true);
    }
    onConsumeWallAction?.();
  }, [requestedWallAction, onConsumeWallAction]);

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const clearComposerMedia = useCallback(() => {
    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    setPreviewObjectUrl(null);
    setSelectedBlob(null);
    setSelectedFileName('');
    setSelectedContentType('');
    setRecorderError(null);
  }, [previewObjectUrl]);

  const loadStories = useCallback(async () => {
    if (!currentUser?.uid) {
      setStories([]);
      return;
    }
    setLoadingStories(true);
    try {
      const list = await getFamilyStoriesFs(currentUser.uid);
      setStories(Array.isArray(list) ? list : []);
    } catch {
      // Non-fatal; branch wall can still render
    } finally {
      setLoadingStories(false);
    }
  }, [currentUser?.uid]);

  const loadBranches = useCallback(async () => {
    if (!currentUser?.uid) return;
    setLoadingBranches(true);
    setErrorMsg(null);
    try {
      const list = await getAccessibleWallBranchesFs(currentUser.uid);
      setBranches(list);
      setSelectedBranchKey((prev) => {
        if (prev && list.some((b) => b.branchKey === prev)) return prev;
        // list is already sorted with most recently active / shared branches first
        return list[0]?.branchKey || '';
      });
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not load your family branches.'));
    } finally {
      setLoadingBranches(false);
    }
  }, [currentUser?.uid]);

  const loadWallContent = useCallback(
    async (branchKey: string) => {
      if (!currentUser?.uid || !branchKey) {
        setPosts([]);
        setBranchEvents([]);
        return;
      }
      setLoadingWall(true);
      setErrorMsg(null);
      try {
        const [wallPosts, events] = await Promise.all([
          listBranchWallPostsFs(currentUser.uid, branchKey),
          listBranchWallEventsFs(currentUser.uid, branchKey).catch(() => [] as FamilyEventRecord[]),
        ]);
        setPosts(wallPosts);
        setBranchEvents(events);
      } catch (err) {
        setErrorMsg(formatFirestoreUiError(err, 'Could not load posts for this branch wall.'));
      } finally {
        setLoadingWall(false);
      }
    },
    [currentUser?.uid],
  );

  useEffect(() => {
    void loadBranches();
    void loadStories();
  }, [loadBranches, loadStories]);

  useEffect(() => {
    // Reset selected tags when switching branches so cross-branch tags cannot leak
    setSelectedTags([]);
    setConfirmDeletePostId(null);
    setReportingPostId(null);
    if (selectedBranchKey) {
      void loadWallContent(selectedBranchKey);
    } else {
      setPosts([]);
      setBranchEvents([]);
    }
  }, [selectedBranchKey, loadWallContent]);

  // Fetch authenticated photo/audio blobs for visible media posts
  useEffect(() => {
    if (!currentUser?.uid || !selectedBranchKey || posts.length === 0) return;
    let cancelled = false;
    const toFetch = posts.filter(
      (p) =>
        (p.mediaType === 'photo' || p.mediaType === 'audio') &&
        Boolean(p.storagePath) &&
        !loadedMediaRef.current[p.id] &&
        !postMediaRequestedRef.current.has(p.id),
    );
    if (toFetch.length === 0) return;

    const loadPostMedia = async (post: BranchWallPost) => {
      postMediaRequestedRef.current.add(post.id);
      setLoadingMediaIds((prev) => ({ ...prev, [post.id]: true }));
      try {
        if (post.mediaType === 'photo' && post.storagePath.includes('/wmedia_')) {
          const directUrl = await getBranchWallPhotoFallbackFs(post.branchKey, post.storagePath);
          if (cancelled || !directUrl) return;
          setLoadedMediaMap((prev) => (prev[post.id] ? prev : { ...prev, [post.id]: directUrl }));
          return;
        }

        const token = await getFreshToken();
        const res = await fetch(
          `/api/branch-wall/${encodeURIComponent(post.branchKey)}/posts/${encodeURIComponent(post.id)}/media`,
          {
            redirect: 'manual',
            headers: { Authorization: `Bearer ${token}` },
          },
        ).catch(() => null);
        if (!res || !res.ok || res.type === 'opaqueredirect') {
          if (post.mediaType === 'photo') {
            const fallbackUrl = await getBranchWallPhotoFallbackFs(post.branchKey, post.storagePath);
            if (!cancelled && fallbackUrl) {
              setLoadedMediaMap((prev) =>
                prev[post.id] ? prev : { ...prev, [post.id]: fallbackUrl },
              );
            }
          }
          return;
        }
        const blob = await res.blob();
        if (cancelled || blob.size === 0) return;
        const objectUrl = URL.createObjectURL(blob);
        setLoadedMediaMap((prev) => {
          if (prev[post.id]) {
            URL.revokeObjectURL(objectUrl);
            return prev;
          }
          return { ...prev, [post.id]: objectUrl };
        });
      } catch {
        // Non-fatal on offline / slow connection
      } finally {
        if (cancelled && !loadedMediaRef.current[post.id]) {
          postMediaRequestedRef.current.delete(post.id);
        }
        if (!cancelled) {
          setLoadingMediaIds((prev) => ({ ...prev, [post.id]: false }));
        }
      }
    };

    toFetch.forEach((p) => {
      void loadPostMedia(p);
    });

    return () => {
      cancelled = true;
    };
  }, [posts, currentUser?.uid, selectedBranchKey, getFreshToken]);

  const fetchStoryMedia = useCallback(
    async (
      story: FamilyStorySummary,
      options?: { forceRetry?: boolean; isCancelled?: () => boolean; showErrorOnFailure?: boolean },
    ) => {
      if (!currentUser?.uid || !story.storyId || !story.storagePath) return;
      if (storyMediaRef.current[story.id]) return;
      if (!options?.forceRetry && storyMediaRequestedRef.current.has(story.id)) return;

      const isCancelled = options?.isCancelled || (() => false);
      storyMediaRequestedRef.current.add(story.id);
      setLoadingStoryMediaIds((prev) => ({ ...prev, [story.id]: true }));
      if (options?.showErrorOnFailure) setErrorMsg(null);
      try {
        if (story.mediaType === 'photo' && story.storagePath.includes('/smedia_')) {
          const directUrl = await getStoryPhotoFallbackFs(currentUser.uid, {
            storyId: story.storyId,
            ownerUid: story.ownerUid,
            storagePath: story.storagePath,
          });
          if (!isCancelled() && directUrl) {
            setStoryMediaMap((prev) => (prev[story.id] ? prev : { ...prev, [story.id]: directUrl }));
            return;
          }
        }
        const token = await getFreshToken();
        const ownerQuery =
          story.ownerUid && story.ownerUid !== currentUser.uid
            ? `?ownerUid=${encodeURIComponent(story.ownerUid)}`
            : '';
        const res = await fetch(
          `/api/family/stories/${encodeURIComponent(story.storyId)}/media${ownerQuery}`,
          {
            redirect: 'manual',
            headers: { Authorization: `Bearer ${token}` },
          },
        ).catch(() => null);
        if (!res || !res.ok || res.type === 'opaqueredirect') {
          if (story.mediaType === 'photo') {
            const fallbackUrl = await getStoryPhotoFallbackFs(currentUser.uid, {
              storyId: story.storyId,
              ownerUid: story.ownerUid,
              storagePath: story.storagePath,
            });
            if (!isCancelled() && fallbackUrl) {
              setStoryMediaMap((prev) =>
                prev[story.id] ? prev : { ...prev, [story.id]: fallbackUrl },
              );
              return;
            }
          }
          if (!isCancelled() && options?.showErrorOnFailure) {
            setErrorMsg('We could not load that story file right now. Check your connection and try again.');
          }
          return;
        }
        const blob = await res.blob();
        if (!isCancelled() && blob.size > 0) {
          const objectUrl = URL.createObjectURL(blob);
          setStoryMediaMap((prev) => {
            if (prev[story.id]) {
              URL.revokeObjectURL(objectUrl);
              return prev;
            }
            return { ...prev, [story.id]: objectUrl };
          });
        }
      } catch {
        if (!isCancelled() && options?.showErrorOnFailure) {
          setErrorMsg('We could not load that story file right now. Check your connection and try again.');
        }
      } finally {
        if (isCancelled() && !storyMediaRef.current[story.id]) {
          storyMediaRequestedRef.current.delete(story.id);
        }
        if (!isCancelled()) {
          setLoadingStoryMediaIds((prev) => {
            if (!prev[story.id]) return prev;
            const next = { ...prev };
            delete next[story.id];
            return next;
          });
        }
      }
    },
    [currentUser?.uid, getFreshToken],
  );

  // Auto-load inline media previews (photos, videos, voice notes) for visible family stories
  useEffect(() => {
    if (!currentUser?.uid || stories.length === 0) return;
    let cancelled = false;
    const toFetch = stories.filter(
      (s) =>
        s.mediaType !== 'text' &&
        Boolean(s.storyId) &&
        Boolean(s.storagePath) &&
        !storyMediaRef.current[s.id] &&
        !storyMediaRequestedRef.current.has(s.id),
    );
    if (toFetch.length === 0) return;

    toFetch.forEach((story) => {
      void fetchStoryMedia(story, { isCancelled: () => cancelled });
    });

    return () => {
      cancelled = true;
    };
  }, [stories, currentUser?.uid, fetchStoryMedia]);

  const startVoiceRecording = async () => {
    setRecorderError(null);
    setErrorMsg(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecorderError('Voice recording is not supported on this browser. You can upload an audio file instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorderStreamRef.current = stream;
      const preferredMime = pickSupportedAudioRecorderMime();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 24000 })
        : new MediaRecorder(stream);

      recorderChunksRef.current = [];
      mediaRecorderRef.current = recorder;
      recorderStartMsRef.current = Date.now();
      setRecordingSeconds(0);
      setIsRecording(true);
      setComposerMode('voice_note');

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recorderChunksRef.current.push(ev.data);
      };

      recorder.onerror = () => {
        stopRecorderTracks();
        setIsRecording(false);
        setRecorderError('Recording stopped unexpectedly. Try again or upload an audio file.');
      };

      recorder.onstop = () => {
        const rawMime =
          recorder.mimeType || preferredMime || recorderChunksRef.current[0]?.type || 'audio/webm';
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
        const localUrl = URL.createObjectURL(blob);
        if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
        setPreviewObjectUrl(localUrl);
        setSelectedBlob(blob);
        setSelectedFileName(`wall-voice-note-${Date.now()}.${ext}`);
        setSelectedContentType(finalMime);
      };

      recorder.start(1000);
      recorderTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recorderStartMsRef.current) / 1000);
        setRecordingSeconds(elapsed);
        if (elapsed >= 300 && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 1000);
    } catch (err: any) {
      stopRecorderTracks();
      setIsRecording(false);
      const msg = String(err?.name || err?.message || '').toLowerCase();
      if (msg.includes('notallowed') || msg.includes('permission') || msg.includes('denied')) {
        setRecorderError('Microphone access was blocked. Allow mic permission or upload an audio file.');
      } else {
        setRecorderError('Could not start microphone. You can still upload an audio file.');
      }
    }
  };

  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    } else {
      stopRecorderTracks();
      setIsRecording(false);
    }
  };

  const handlePhotoSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setRecorderError(null);

    if (file.type.startsWith('video/') || (!file.type.startsWith('image/') && VIDEO_EXT_RE.test(file.name))) {
      setErrorMsg('Videos are not supported on the Family Wall yet.');
      return;
    }

    setOptimizingPhoto(true);
    try {
      const optimized = await optimizePhotoForLowBandwidth(file);
      const materialized = await materializeBlobForUpload(
        optimized.blob,
        optimized.contentType,
      );
      if (materialized.size > MAX_STORY_PHOTO_BYTES) {
        setErrorMsg('Please choose a photo smaller than 15 MB.');
        return;
      }
      if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
      const localUrl = URL.createObjectURL(materialized);
      setPreviewObjectUrl(localUrl);
      setSelectedBlob(materialized);
      setSelectedFileName(optimized.fileName);
      setSelectedContentType(optimized.contentType);
      setComposerMode('photo');
    } finally {
      setOptimizingPhoto(false);
    }
  };

  const handleAudioFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setRecorderError(null);

    const contentType = resolveStoryUploadContentType(file, file.name);
    if (contentType.startsWith('video/') || (VIDEO_EXT_RE.test(file.name) && !file.type.startsWith('audio/'))) {
      setErrorMsg('Videos are not supported on the Family Wall yet.');
      return;
    }
    if (!contentType.startsWith('audio/')) {
      setErrorMsg('Choose an MP3, M4A, OGG, AAC, WAV, or WebM voice note.');
      return;
    }
    if (file.size <= 0 || file.size > MAX_STORY_MEDIA_BYTES) {
      setErrorMsg('Voice note must be 50 MB or smaller.');
      return;
    }

    if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
    const localUrl = URL.createObjectURL(file);
    setPreviewObjectUrl(localUrl);
    setSelectedBlob(file);
    setSelectedFileName(file.name);
    setSelectedContentType(contentType);
    setComposerMode('voice_note');
  };

  const toggleTagCandidate = (candidate: BranchWallTaggableCandidate) => {
    if (!candidate.canTag) return;
    setSelectedTags((prev) => {
      if (prev.some((item) => item.key === candidate.key)) {
        return prev.filter((item) => item.key !== candidate.key);
      }
      if (prev.length >= 5) return prev;
      return [...prev, candidate];
    });
  };

  const handlePublishPost = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!currentUser?.uid) return;
    setErrorMsg(null);
    setNotice(null);

    const resolvedTargetKeys =
      postTargetBranchKeys.length > 0
        ? postTargetBranchKeys
        : selectedBranch
          ? [selectedBranch.branchKey]
          : [];
    const targetBranches = resolvedTargetKeys
      .map((key) => branches.find((b) => b.branchKey === key))
      .filter((b): b is AccessibleWallBranch => Boolean(b));

    if (targetBranches.length === 0) {
      setErrorMsg('Choose at least one family branch to post to.');
      return;
    }

    const cleanBody = postBody.trim();
    if (composerMode === 'text' && !cleanBody) {
      setErrorMsg('Write something before posting.');
      return;
    }
    if (composerMode === 'photo' && !selectedBlob) {
      setErrorMsg('Choose or take a photo first.');
      return;
    }
    if (composerMode === 'voice_note' && !selectedBlob) {
      setErrorMsg('Record or choose a voice note first.');
      return;
    }
    if (composerMode !== 'text' && isOffline) {
      setErrorMsg('Connect to the internet to upload photos or voice notes to a branch wall.');
      return;
    }

    setPosting(true);
    setPostingProgressLabel(null);
    const succeededBranches: AccessibleWallBranch[] = [];
    const failedBranches: AccessibleWallBranch[] = [];
    let lastError: unknown = null;

    try {
      const token = composerMode !== 'text' ? await getFreshToken() : '';
      const expectedMime =
        selectedContentType || (composerMode === 'photo' ? 'image/jpeg' : 'audio/webm');
      const uploadBody =
        composerMode !== 'text' && selectedBlob
          ? await materializeBlobForUpload(selectedBlob, expectedMime)
          : null;
      let cachedCompressedPhoto: Awaited<ReturnType<typeof compressPhotoForFirestore>> | null = null;

      // Tags only apply when posting to the single active branch so cross-branch tags never leak
      const isSingleSelectedBranch =
        targetBranches.length === 1 &&
        selectedBranch &&
        targetBranches[0].branchKey === selectedBranch.branchKey;
      const taggedPeople: BranchWallTaggedPerson[] = isSingleSelectedBranch
        ? selectedTags.map((t) => ({
            label: t.label,
            isLiving: t.isLiving,
            linkedUid: t.isLiving ? t.linkedUid : '',
            personNumericId: t.personNumericId,
            memberId: t.memberId,
          }))
        : [];

      for (let i = 0; i < targetBranches.length; i += 1) {
        const target = targetBranches[i];
        if (targetBranches.length > 1) {
          setPostingProgressLabel(`Posting ${i + 1} of ${targetBranches.length}...`);
        }

        let uploadedStoragePath = '';
        let usedFirestorePhotoFallback = false;
        let contentType = 'text/plain';
        let fileSize = 0;

        try {
          if (composerMode !== 'text' && uploadBody) {
            let uploadRes: Response | null = null;
            let fetchErr: unknown = null;
            try {
              uploadRes = await fetch('/api/branch-wall/media', {
                method: 'POST',
                redirect: 'manual',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': expectedMime,
                },
                body: uploadBody,
              });
            } catch (err) {
              fetchErr = err;
            }

            let uploadPayload: {
              error?: string;
              storagePath?: string;
              contentType?: string;
              fileSize?: number;
            } = {};
            if (uploadRes && uploadRes.type !== 'opaqueredirect') {
              uploadPayload = (await uploadRes.json().catch(() => ({}))) as typeof uploadPayload;
            }

            const shouldTryFirestorePhotoFallback =
              composerMode === 'photo' &&
              (!uploadRes ||
                isLikelyFetchNetworkOrRedirectError(fetchErr, uploadRes) ||
                (!uploadRes.ok && !uploadPayload.error));

            if (uploadRes && uploadRes.ok && uploadPayload.storagePath) {
              uploadedStoragePath = uploadPayload.storagePath;
              contentType = uploadPayload.contentType || expectedMime;
              fileSize = uploadPayload.fileSize || uploadBody.size;
            } else if (shouldTryFirestorePhotoFallback) {
              if (!cachedCompressedPhoto) {
                cachedCompressedPhoto = await compressPhotoForFirestore(uploadBody);
              }
              const fallbackSaved = await saveBranchWallPhotoFallbackFs(
                currentUser.uid,
                target.branchKey,
                cachedCompressedPhoto,
              );
              uploadedStoragePath = fallbackSaved.storagePath;
              contentType = fallbackSaved.contentType;
              fileSize = fallbackSaved.fileSize;
              usedFirestorePhotoFallback = true;
            } else if (fetchErr) {
              throw fetchErr;
            } else if (!uploadRes || isLikelyFetchNetworkOrRedirectError(null, uploadRes)) {
              throw new Error('Could not reach the media upload server. Please refresh and try again.');
            } else {
              throw new Error(uploadPayload.error || 'Could not upload media file.');
            }
          }

          await createBranchWallPostFs(currentUser.uid, {
            branchKey: target.branchKey,
            postType: composerMode,
            mediaType: composerMode === 'photo' ? 'photo' : composerMode === 'voice_note' ? 'audio' : 'none',
            contentType,
            fileSize,
            storagePath: uploadedStoragePath,
            body: cleanBody,
            taggedPeople,
          });
          succeededBranches.push(target);
        } catch (branchErr) {
          lastError = branchErr;
          failedBranches.push(target);
          if (uploadedStoragePath) {
            if (usedFirestorePhotoFallback) {
              await deleteBranchWallPhotoFallbackFs(target.branchKey, uploadedStoragePath).catch(
                () => undefined,
              );
            } else {
              const cleanupToken = await getFreshToken().catch(() => '');
              if (cleanupToken) {
                await fetch('/api/branch-wall/media', {
                  method: 'DELETE',
                  redirect: 'manual',
                  headers: {
                    Authorization: `Bearer ${cleanupToken}`,
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify({ storagePath: uploadedStoragePath }),
                }).catch(() => undefined);
              }
            }
          }
        }
      }

      if (failedBranches.length === 0) {
        const primaryRefreshKey =
          selectedBranch && targetBranches.some((b) => b.branchKey === selectedBranch.branchKey)
            ? selectedBranch.branchKey
            : targetBranches[0].branchKey;
        setPostBody('');
        setSelectedTags([]);
        setTagPickerOpen(false);
        setPostBranchPickerOpen(false);
        setPostBranchSearch('');
        setPostBranchShowMore(false);
        clearComposerMedia();
        setComposerMode('text');
        setComposerOpen(false);
        setNotice(
          succeededBranches.length === 1
            ? `Posted to ${succeededBranches[0].branchLabel}.`
            : `Posted private copies to ${succeededBranches.length} branches.`,
        );
        if (primaryRefreshKey !== selectedBranchKey) {
          setSelectedBranchKey(primaryRefreshKey);
        } else {
          await loadWallContent(primaryRefreshKey);
        }
        void loadBranches();
      } else if (succeededBranches.length > 0) {
        setPostTargetBranchKeys(failedBranches.map((b) => b.branchKey));
        setErrorMsg(
          `Posted to ${succeededBranches.length} ${succeededBranches.length === 1 ? 'branch' : 'branches'}, but could not post to ${failedBranches.map((b) => b.branchLabel).join(', ')}. You can try again for the remaining branches.`,
        );
        if (selectedBranchKey) void loadWallContent(selectedBranchKey);
        void loadBranches();
      } else {
        throw lastError || new Error('Could not publish your post.');
      }
    } catch (err) {
      setErrorMsg(
        isLikelyFetchNetworkOrRedirectError(err)
          ? formatMediaFetchError(err, 'Could not upload media to this branch wall.')
          : formatFirestoreUiError(err, 'Could not publish your post to this branch wall.'),
      );
    } finally {
      setPostingProgressLabel(null);
      setPosting(false);
    }
  };

  const handleToggleReaction = async (post: BranchWallPost, reactionType: BranchWallReactionType) => {
    if (!currentUser?.uid) return;
    setBusyReactionId(post.id);
    setErrorMsg(null);
    try {
      await toggleBranchWallReactionFs(currentUser.uid, post.branchKey, post.id, reactionType);
      await loadWallContent(post.branchKey);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not update your reaction.'));
    } finally {
      setBusyReactionId(null);
    }
  };

  const handleAddComment = async (post: BranchWallPost) => {
    if (!currentUser?.uid) return;
    const draft = (commentDrafts[post.id] || '').trim();
    if (!draft) return;
    setBusyCommentPostId(post.id);
    setErrorMsg(null);
    try {
      await addBranchWallCommentFs(currentUser.uid, post.branchKey, post.id, draft);
      setCommentDrafts((prev) => ({ ...prev, [post.id]: '' }));
      setOpenCommentPostIds((prev) => {
        const next = new Set(prev);
        next.add(post.id);
        return next;
      });
      await loadWallContent(post.branchKey);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not add your comment.'));
    } finally {
      setBusyCommentPostId(null);
    }
  };

  const handleDeleteComment = async (post: BranchWallPost, commentId: string) => {
    if (!currentUser?.uid) return;
    setErrorMsg(null);
    try {
      await deleteBranchWallCommentFs(currentUser.uid, post.branchKey, post.id, commentId);
      await loadWallContent(post.branchKey);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not delete this comment.'));
    }
  };

  const handleConfirmRemovePost = async (post: BranchWallPost) => {
    if (!currentUser?.uid) return;
    setDeletingPostId(post.id);
    setErrorMsg(null);
    setNotice(null);
    try {
      if (post.storagePath) {
        const token = await getFreshToken().catch(() => '');
        if (token) {
          await fetch(
            `/api/branch-wall/posts/${encodeURIComponent(post.branchKey)}/${encodeURIComponent(post.id)}/media`,
            {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${token}` },
            },
          ).catch(() => undefined);
        }
      }
      await removeBranchWallPostFs(currentUser.uid, post.branchKey, post.id);
      if (loadedMediaMap[post.id]) {
        if (loadedMediaMap[post.id].startsWith('blob:')) {
          URL.revokeObjectURL(loadedMediaMap[post.id]);
        }
        setLoadedMediaMap((prev) => {
          const next = { ...prev };
          delete next[post.id];
          return next;
        });
      }
      setConfirmDeletePostId(null);
      setNotice(
        selectedBranch?.accessRole === 'owner' && post.authorUid !== currentUser.uid
          ? 'Post removed from this branch wall.'
          : 'Your post was deleted.',
      );
      await loadWallContent(post.branchKey);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not remove this post.'));
    } finally {
      setDeletingPostId(null);
    }
  };

  const handleSubmitReport = async (post: BranchWallPost) => {
    if (!currentUser?.uid) return;
    setSubmittingReport(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      await reportBranchWallPostFs(
        currentUser.uid,
        post.branchKey,
        post.id,
        reportReason,
        reportDetails.trim(),
      );
      setReportingPostId(null);
      setReportDetails('');
      setNotice('Report sent to the branch owner.');
      await loadWallContent(post.branchKey);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not submit your report.'));
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleEventRsvp = async (ev: FamilyEventRecord, status: FamilyEventRsvpStatus) => {
    if (!currentUser?.uid || !selectedBranch) return;
    setBusyRsvpEventKey(`${ev.id}:${status}`);
    setErrorMsg(null);
    try {
      await setFamilyEventRsvpFs(currentUser.uid, ev.id, status);
      await loadWallContent(selectedBranch.branchKey);
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not update your event RSVP.'));
    } finally {
      setBusyRsvpEventKey(null);
    }
  };

  const openEventsSheet = (openCreate = false) => {
    setEventsSheetInitialCreate(openCreate);
    setEventsSheetOpen(true);
  };

  const openStoriesSheet = (
    openComposer = true,
    kind: 'story' | 'voice_note' | 'photo' | 'video' = 'story',
  ) => {
    setStoriesReturnToHome(false);
    setStoriesSheetPromptId(null);
    setStoriesSheetOpenComposer(openComposer);
    setStoriesSheetComposerKind(kind);
    setStoriesSheetOpen(true);
  };

  const handleLoadStoryMedia = async (story: FamilyStorySummary) => {
    await fetchStoryMedia(story, { forceRetry: true, showErrorOnFailure: true });
  };

  const handleToggleStoryVisibility = async (story: FamilyStorySummary) => {
    if (!currentUser?.uid || !story.isOwner) return;
    const nextVis: 'private' | 'family' = story.visibility === 'family' ? 'private' : 'family';
    setTogglingStoryShareId(story.id);
    setErrorMsg(null);
    setNotice(null);
    try {
      await updateFamilyStorySharingFs(currentUser.uid, story.id, nextVis);
      await loadStories();
      setNotice(
        nextVis === 'family'
          ? 'Story shared with your connected family.'
          : 'Story changed to private (only you can see it).',
      );
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not update story sharing right now.'));
    } finally {
      setTogglingStoryShareId(null);
    }
  };

  const handleConfirmDeleteStory = async (story: FamilyStorySummary) => {
    if (!currentUser?.uid || !story.isOwner) return;
    setDeletingStoryId(story.id);
    setErrorMsg(null);
    setNotice(null);
    try {
      const removed = await deleteFamilyStoryFs(currentUser.uid, story.id);
      if (removed.storagePath && story.storyId) {
        const token = await getFreshToken().catch(() => '');
        if (token) {
          await fetch(`/api/family/stories/${encodeURIComponent(story.storyId)}/media`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => undefined);
        }
      }
      setConfirmDeleteStoryId(null);
      setNotice('Story deleted.');
      await loadStories();
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not delete this story right now.'));
    } finally {
      setDeletingStoryId(null);
    }
  };

  const handleSaveEditedStory = async (story: FamilyStorySummary) => {
    if (!currentUser?.uid || !story.isOwner) return;
    const trimmedTitle = editStoryTitle.trim();
    if (!trimmedTitle) {
      setErrorMsg('Please add a title before saving.');
      return;
    }
    setSavingStoryEditId(story.id);
    setErrorMsg(null);
    setNotice(null);
    try {
      const saved = await updateFamilyStoryContentFs(currentUser.uid, story.id, {
        title: trimmedTitle,
        description: editStoryDescription.trim(),
        language: editStoryLanguage.trim(),
      });
      setStories((prev) =>
        prev.map((item) =>
          item.id === story.id
            ? {
                ...item,
                title: saved.title,
                description: saved.description,
                language: saved.language || null,
              }
            : item,
        ),
      );
      setEditingStoryId(null);
      setNotice('Story updated.');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not save your story changes right now.'));
    } finally {
      setSavingStoryEditId(null);
    }
  };

  const handleSaveEditedPost = async (post: BranchWallPost) => {
    if (!currentUser?.uid || post.authorUid !== currentUser.uid) return;
    const trimmedBody = editPostBody.trim();
    if (post.postType === 'text' && !trimmedBody) {
      setErrorMsg('Please write something before saving your post.');
      return;
    }
    setSavingPostEditId(post.id);
    setErrorMsg(null);
    setNotice(null);
    try {
      const saved = await updateBranchWallPostFs(
        currentUser.uid,
        post.branchKey,
        post.id,
        trimmedBody,
      );
      setPosts((prev) =>
        prev.map((item) => (item.id === post.id ? { ...item, body: saved.body } : item)),
      );
      setEditingPostId(null);
      setNotice('Post updated.');
    } catch (err) {
      setErrorMsg(formatFirestoreUiError(err, 'Could not save your post changes right now.'));
    } finally {
      setSavingPostEditId(null);
    }
  };

  const counts = useMemo(() => {
    return {
      all: posts.length + stories.length + branchEvents.length,
      posts: posts.filter((p) => p.postType === 'text').length,
      photos: posts.filter((p) => p.postType === 'photo').length,
      voice_notes: posts.filter((p) => p.postType === 'voice_note').length,
      stories: stories.length,
      events: branchEvents.length,
    };
  }, [posts, stories, branchEvents]);

  const filteredPosts = useMemo(() => {
    const q = externalSearchQuery.trim().toLowerCase();
    let list = posts;
    switch (filterTab) {
      case 'posts':
        list = posts.filter((p) => p.postType === 'text');
        break;
      case 'photos':
        list = posts.filter((p) => p.postType === 'photo');
        break;
      case 'voice_notes':
        list = posts.filter((p) => p.postType === 'voice_note');
        break;
      case 'stories':
      case 'events':
        list = [];
        break;
      default:
        list = posts;
    }
    if (!q) return list;
    return list.filter((p) =>
      `${p.authorName} ${p.body || ''} ${p.taggedPeople.map((t) => t.label).join(' ')}`
        .toLowerCase()
        .includes(q),
    );
  }, [posts, filterTab, externalSearchQuery]);

  const filteredStories = useMemo(() => {
    if (filterTab !== 'all' && filterTab !== 'stories') return [];
    const q = externalSearchQuery.trim().toLowerCase();
    if (!q) return stories;
    return stories.filter((s) =>
      `${s.title} ${s.description || ''} ${s.ownerName} ${s.personName} ${s.narratorName || ''}`
        .toLowerCase()
        .includes(q),
    );
  }, [stories, filterTab, externalSearchQuery]);

  const unifiedFeedItems = useMemo(() => {
    const items: Array<
      | { kind: 'post'; sortMs: number; post: BranchWallPost }
      | { kind: 'story'; sortMs: number; story: FamilyStorySummary }
    > = [];
    for (const post of filteredPosts) {
      items.push({ kind: 'post', sortMs: Date.parse(post.createdAt) || 0, post });
    }
    for (const story of filteredStories) {
      items.push({ kind: 'story', sortMs: Date.parse(story.createdAt) || 0, story });
    }
    return items.sort((a, b) => b.sortMs - a.sortMs);
  }, [filteredPosts, filteredStories]);

  const activeFilterLabel = useMemo(() => {
    switch (filterTab) {
      case 'posts':
        return 'Posts';
      case 'photos':
        return 'Photos';
      case 'voice_notes':
        return 'Voice';
      case 'stories':
        return 'Stories';
      case 'events':
        return 'Events';
      default:
        return 'All';
    }
  }, [filterTab]);

  const closeComposerSheet = useCallback(() => {
    if (isRecording) stopVoiceRecording();
    setComposerOpen(false);
    clearComposerMedia();
    setErrorMsg(null);
    setRecorderError(null);
  }, [isRecording, clearComposerMedia]);

  const openComposerSheet = useCallback(
    (tab: BranchWallPostType | 'story' | 'event' = 'text') => {
      setErrorMsg(null);
      setRecorderError(null);
      setPostTargetBranchKeys(selectedBranch ? [selectedBranch.branchKey] : []);
      setPostBranchPickerOpen(false);
      setPostBranchSearch('');
      setPostBranchShowMore(false);
      const targetTab = !selectedBranch ? 'story' : tab;
      if (targetTab === 'story') {
        setComposerTab('story');
      } else if (targetTab === 'event') {
        setComposerTab('event');
      } else {
        setComposerTab('post');
        setComposerMode(targetTab);
        if (targetTab === 'text') {
          clearComposerMedia();
        } else if (
          targetTab === 'photo' &&
          selectedContentType &&
          !selectedContentType.startsWith('image/')
        ) {
          clearComposerMedia();
        } else if (
          targetTab === 'voice_note' &&
          selectedContentType &&
          !selectedContentType.startsWith('audio/')
        ) {
          clearComposerMedia();
        }
      }
      setComposerOpen(true);
    },
    [selectedBranch, selectedContentType, clearComposerMedia],
  );

  const openCreateForCurrentFilter = useCallback(() => {
    if (filterTab === 'stories') {
      openComposerSheet('story');
      return;
    }
    if (filterTab === 'events') {
      openComposerSheet('event');
      return;
    }
    if (filterTab === 'photos') {
      openComposerSheet('photo');
      return;
    }
    if (filterTab === 'voice_notes') {
      openComposerSheet('voice_note');
      return;
    }
    openComposerSheet('text');
  }, [filterTab, openComposerSheet]);

  const taggableNow = useMemo(
    () => (selectedBranch?.taggableCandidates || []).filter((c) => c.canTag),
    [selectedBranch],
  );
  const unjoinedLivingBlockedTags = useMemo(
    () => (selectedBranch?.taggableCandidates || []).filter((c) => !c.canTag),
    [selectedBranch],
  );

  const effectivePostTargetBranches = useMemo(() => {
    const keys =
      postTargetBranchKeys.length > 0
        ? postTargetBranchKeys
        : selectedBranch
          ? [selectedBranch.branchKey]
          : [];
    return keys
      .map((k) => branches.find((b) => b.branchKey === k))
      .filter((b): b is AccessibleWallBranch => Boolean(b));
  }, [postTargetBranchKeys, selectedBranch, branches]);

  const activeSharedBranchKeys = useMemo(() => {
    const active = branches.filter((b) => b.isSharedOrActive).map((b) => b.branchKey);
    if (active.length > 0) return active;
    const mainGroups = branches
      .filter((b) => b.branchScope !== 'person' && b.memberCount > 0)
      .map((b) => b.branchKey);
    return mainGroups.length > 0 ? mainGroups : branches.slice(0, 4).map((b) => b.branchKey);
  }, [branches]);

  const postBranchGroups = useMemo(() => {
    const q = postBranchSearch.trim().toLowerCase();
    const filtered = q
      ? branches.filter((b) =>
          `${b.branchLabel} ${b.branchOwnerName} ${b.description}`.toLowerCase().includes(q),
        )
      : branches;
    const primary: AccessibleWallBranch[] = [];
    const extra: AccessibleWallBranch[] = [];
    for (const b of filtered) {
      if (b.isSharedOrActive || (b.branchScope !== 'person' && b.memberCount > 0)) {
        primary.push(b);
      } else {
        extra.push(b);
      }
    }
    return { primary, extra, total: filtered.length };
  }, [branches, postBranchSearch]);

  const togglePostTargetBranch = (branchKey: string) => {
    setPostTargetBranchKeys((prev) => {
      const base = prev.length > 0 ? prev : selectedBranch ? [selectedBranch.branchKey] : [];
      if (base.includes(branchKey)) {
        if (base.length <= 1) return base; // always keep at least one branch selected
        return base.filter((k) => k !== branchKey);
      }
      return [...base, branchKey];
    });
  };

  const reportedPostsCount = useMemo(
    () =>
      selectedBranch?.accessRole === 'owner'
        ? posts.filter((p) => p.reports.length > 0).length
        : 0,
    [posts, selectedBranch?.accessRole],
  );

  const userFirstName = userOverview?.person.firstName || currentUser?.displayName?.split(' ')[0] || 'You';
  const userLastName = userOverview?.person.lastName || '';
  const userAvatarUrl = userOverview?.profile.avatarUrl || undefined;
  const userAvatarStyle = userOverview?.profile.avatarStyle || undefined;

  return (
    <div
      className={
        embedded
          ? 'space-y-3 pb-10'
          : 'max-w-3xl mx-auto px-4 py-4 sm:py-6 space-y-3 pb-10'
      }
    >
      {/* Standalone Header (when not embedded inside Family tab) */}
      {!embedded && (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[22px] font-bold tracking-tight text-gs-text">Updates</h1>
            <p className="text-[13px] text-gs-muted">
              Family updates and upcoming events for a single branch.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">{headerAction}</div>
        </div>
      )}

      {/* Optional top banner (e.g. suggested edits to review) */}
      {topBanner}

      {/* Notices */}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-gs-error-border bg-gs-error-bg p-3 text-[13px] text-gs-error-fg flex items-start gap-2"
        >
          <AlertCircle className="h-4 w-4 text-gs-error-fg shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-gs-success-border bg-gs-success-bg p-3 text-[13px] text-gs-success-fg flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-gs-success-fg shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {isOffline && (
        <div className="rounded-xl border border-gs-warning-border bg-gs-warning-bg px-3.5 py-2.5 text-[13px] font-medium text-gs-warning-fg">
          You are offline. New updates cannot be posted until you reconnect.
        </div>
      )}

      {/* Unified Compose Bar (single primary creation entry point) */}
      {(selectedBranch || branches.length > 0 || stories.length > 0) && (
        <button
          type="button"
          onClick={openCreateForCurrentFilter}
          className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl border border-gs-border bg-gs-surface px-3.5 py-2 text-left transition hover:border-gs-green/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
        >
          <UserAvatar
            firstName={userFirstName}
            lastName={userLastName}
            avatarUrl={userAvatarUrl}
            avatarStyle={userAvatarStyle}
            size="sm"
            fallbackClassName="bg-gs-green text-white font-bold"
          />
          <span className="min-w-0 flex-1 truncate text-[14px] text-gs-muted">
            {filterTab === 'photos'
              ? 'Share a photo with your family...'
              : filterTab === 'voice_notes'
                ? 'Record or share a voice note...'
                : filterTab === 'stories'
                  ? 'Write a family story...'
                  : filterTab === 'events'
                    ? 'Create a family event...'
                    : 'Share an update with your family...'}
          </span>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gs-green text-white">
            <Plus className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      )}

      {/* Branch Context + Filter Toggle + Refresh Row */}
      {loadingBranches ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-4 flex items-center gap-2 text-[13px] text-gs-muted">
          <div className="h-4 w-4 rounded-full border-2 border-gs-green border-t-transparent animate-spin" />
          <span>Loading family updates...</span>
        </div>
      ) : branches.length === 0 && stories.length === 0 ? (
        <div className="rounded-2xl border border-gs-border bg-gs-surface p-6 text-center space-y-3">
          <GitBranch className="h-7 w-7 text-gs-muted mx-auto" />
          <p className="text-[15px] font-bold text-gs-text">No family updates yet</p>
          <p className="text-[13px] text-gs-muted max-w-md mx-auto">
            Add relatives to your family or accept an invitation to share updates and events in your branch, or start by writing a family story.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => openComposerSheet('story')}
              className="min-h-11 inline-flex items-center gap-1.5 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white hover:opacity-95"
            >
              <BookOpen className="h-4 w-4" />
              <span>Write a story</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
              <BranchPickerMenu
                branches={branches}
                selectedBranchKey={selectedBranchKey}
                onSelect={setSelectedBranchKey}
              />

              {reportedPostsCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-gs-warning-fg">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>{reportedPostsCount} reported</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {filterTab !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterTab('all');
                    setFilterOpen(false);
                  }}
                  aria-label="Clear filter and show all updates"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] font-medium text-gs-muted hover:bg-gs-field hover:text-gs-text whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>All</span>
                </button>
              )}

              <button
                type="button"
                aria-expanded={filterOpen}
                aria-controls="updates-filter-tabs"
                aria-label={
                  filterTab === 'all'
                    ? 'Filter updates by category'
                    : `Filter updates (${activeFilterLabel} selected)`
                }
                onClick={() => setFilterOpen((v) => !v)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-[13px] font-semibold whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                  filterOpen || filterTab !== 'all'
                    ? 'border-gs-green/40 bg-gs-green-tint text-gs-green'
                    : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{filterTab === 'all' ? 'Filter' : activeFilterLabel}</span>
              </button>

              <button
                type="button"
                aria-label="Refresh family updates"
                onClick={() => {
                  if (selectedBranchKey) void loadWallContent(selectedBranchKey);
                  void loadStories();
                }}
                disabled={loadingWall || loadingBranches || loadingStories}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-gs-border bg-gs-surface text-gs-muted hover:bg-gs-field hover:text-gs-text disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${loadingWall || loadingStories ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Collapsible Filter Tab Strip (hidden by default; shown when Filter is toggled) */}
          {filterOpen && (
            <div
              id="updates-filter-tabs"
              role="tablist"
              aria-label="Filter family updates"
              className="flex flex-wrap items-center gap-1 rounded-xl border border-gs-border bg-gs-field p-1"
            >
              {(
                [
                  { id: 'all', label: 'All', count: counts.all },
                  { id: 'posts', label: 'Posts', count: counts.posts },
                  { id: 'photos', label: 'Photos', count: counts.photos },
                  { id: 'voice_notes', label: 'Voice', count: counts.voice_notes },
                  { id: 'stories', label: 'Stories', count: counts.stories },
                  { id: 'events', label: 'Events', count: counts.events },
                ] as Array<{ id: BranchWallFilterTab; label: string; count: number }>
              ).map((tab) => {
                const active = filterTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilterTab(tab.id)}
                    className={`min-h-11 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] leading-tight whitespace-nowrap shrink-0 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                      active
                        ? 'bg-gs-surface font-semibold text-gs-green shadow-xs'
                        : 'font-medium text-gs-muted hover:text-gs-text'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.count > 0 && (
                      <span className="tabular-nums text-[12px] text-gs-muted">{tab.count}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Unified Feed Area (EVERY category — including Events — renders below the filter strip) */}
          <div className="space-y-3">
            {loadingWall && filterTab !== 'stories' ? (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-8 text-center space-y-2">
                <div className="h-6 w-6 rounded-full border-2 border-gs-green border-t-transparent animate-spin mx-auto" />
                <p className="text-[13px] text-gs-muted">
                  Loading {selectedBranch?.branchLabel || 'family updates'}...
                </p>
              </div>
            ) : loadingStories && filterTab === 'stories' ? (
              <div className="rounded-2xl border border-gs-border bg-gs-surface p-8 text-center space-y-2">
                <div className="h-6 w-6 rounded-full border-2 border-gs-green border-t-transparent animate-spin mx-auto" />
                <p className="text-[13px] text-gs-muted">Loading family stories...</p>
              </div>
            ) : filterTab === 'events' ? (
              /* Events category view — consistently rendered below the filter bar */
              <section aria-label="Upcoming family events" className="space-y-3">
                {branchEvents.length === 0 ? (
                  <div className="rounded-2xl border border-gs-border bg-gs-surface p-7 text-center space-y-3">
                    <CalendarDays className="h-7 w-7 text-gs-muted mx-auto" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="text-[15px] font-bold text-gs-text">
                        No upcoming family events yet
                      </p>
                      <p className="text-[13px] text-gs-muted max-w-md mx-auto">
                        Share a birthday, reunion, wedding, or memorial with{' '}
                        {selectedBranch?.branchLabel || 'your family'}.
                      </p>
                    </div>
                    <div className="flex flex-col items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openComposerSheet('event')}
                        className="min-h-11 inline-flex items-center gap-2 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white hover:opacity-95"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>Create an event</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEventsSheet(false)}
                        className="min-h-10 px-3 text-[13px] font-medium text-gs-green hover:underline"
                      >
                        View all &amp; past events
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                      <span className="text-[13px] font-semibold text-gs-muted">
                        Upcoming events ({branchEvents.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => openEventsSheet(false)}
                        className="min-h-10 text-[13px] font-semibold text-gs-green hover:underline"
                      >
                        View all &amp; past events
                      </button>
                    </div>

                    {branchEvents.map((ev) => {
                      const badge = getEventBadgeParts(ev.date);
                      const isMemorial = ev.eventType === 'memorial';
                      const rsvpOptions: Array<{ status: FamilyEventRsvpStatus; label: string }> = isMemorial
                        ? [
                            { status: 'going', label: 'Attending' },
                            { status: 'maybe', label: 'May attend' },
                            { status: 'no', label: 'Unable' },
                          ]
                        : [
                            { status: 'going', label: 'Going' },
                            { status: 'maybe', label: 'Maybe' },
                            { status: 'no', label: 'No' },
                          ];
                      return (
                        <article
                          key={ev.id}
                          className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => openEventsSheet(false)}
                            className="flex w-full items-center gap-3 rounded-xl text-left transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                          >
                            <div className="flex h-[52px] w-[52px] shrink-0 flex-col items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                              {badge ? (
                                <>
                                  <span className="text-[11px] font-bold leading-tight">{badge.month}</span>
                                  <span className="text-[18px] font-bold leading-none mt-0.5 tabular-nums">{badge.day}</span>
                                </>
                              ) : (
                                <CalendarDays className="h-5 w-5" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[12px] font-medium text-gs-muted">
                                Upcoming{ev.eventType ? ` · ${formatFamilyEventTypeLabel(ev.eventType)}` : ''}
                              </div>
                              <h3 className="truncate text-[15px] font-bold text-gs-text">{ev.title}</h3>
                              <div className="truncate text-[13px] text-gs-muted">
                                {formatFriendlyDateYmd(ev.date) || ev.date}
                                {ev.place ? ` · ${ev.place}` : ''}
                              </div>
                            </div>
                            <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                          </button>

                          {ev.description && (
                            <p className="text-[13px] text-gs-text leading-relaxed whitespace-pre-wrap">
                              {ev.description}
                            </p>
                          )}

                          {ev.canRsvp && (
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gs-border">
                              {rsvpOptions.map((opt) => {
                                const selected = ev.myRsvp === opt.status;
                                const busy = busyRsvpEventKey === `${ev.id}:${opt.status}`;
                                return (
                                  <button
                                    key={opt.status}
                                    type="button"
                                    disabled={Boolean(busyRsvpEventKey)}
                                    onClick={() => handleEventRsvp(ev, opt.status)}
                                    className={`min-h-11 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition ${
                                      selected
                                        ? 'border-gs-green bg-gs-green text-white'
                                        : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                                    }`}
                                  >
                                    {busy ? 'Saving...' : opt.label}
                                  </button>
                                );
                              })}
                              <span className="ml-auto text-[12px] text-gs-muted tabular-nums">
                                {ev.counts.going} going · {ev.counts.maybe} maybe
                              </span>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </>
                )}
              </section>
            ) : (
              <>
                {/* Quiet family prompts entry when viewing Stories with existing items */}
                {filterTab === 'stories' && unifiedFeedItems.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                    <span className="text-[13px] text-gs-muted">
                      Private by default until you share with family.
                    </span>
                    <button
                      type="button"
                      onClick={() => openStoriesSheet(false, 'story')}
                      className="inline-flex min-h-10 items-center gap-1.5 text-[13px] font-semibold text-gs-green hover:underline"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Browse family prompts</span>
                    </button>
                  </div>
                )}

                {/* On "All", show upcoming family events inside the feed ONLY when events exist */}
                {filterTab === 'all' && branchEvents.length > 0 && !externalSearchQuery.trim() && (
                  <section aria-label="Upcoming family events" className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      <span className="text-[13px] font-semibold text-gs-muted">
                        Upcoming events
                      </span>
                      <button
                        type="button"
                        onClick={() => openEventsSheet(false)}
                        className="min-h-10 text-[13px] font-semibold text-gs-green hover:underline"
                      >
                        View all events
                      </button>
                    </div>

                    {branchEvents.map((ev) => {
                      const badge = getEventBadgeParts(ev.date);
                      const isMemorial = ev.eventType === 'memorial';
                      const rsvpOptions: Array<{ status: FamilyEventRsvpStatus; label: string }> = isMemorial
                        ? [
                            { status: 'going', label: 'Attending' },
                            { status: 'maybe', label: 'May attend' },
                            { status: 'no', label: 'Unable' },
                          ]
                        : [
                            { status: 'going', label: 'Going' },
                            { status: 'maybe', label: 'Maybe' },
                            { status: 'no', label: 'No' },
                          ];
                      return (
                        <article
                          key={ev.id}
                          className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => openEventsSheet(false)}
                            className="flex w-full items-center gap-3 rounded-xl text-left transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                          >
                            <div className="flex h-[52px] w-[52px] shrink-0 flex-col items-center justify-center rounded-xl bg-gs-green-tint text-gs-green">
                              {badge ? (
                                <>
                                  <span className="text-[11px] font-bold leading-tight">{badge.month}</span>
                                  <span className="text-[18px] font-bold leading-none mt-0.5 tabular-nums">{badge.day}</span>
                                </>
                              ) : (
                                <CalendarDays className="h-5 w-5" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[12px] font-medium text-gs-muted">
                                Event{ev.eventType ? ` · ${formatFamilyEventTypeLabel(ev.eventType)}` : ''}
                              </div>
                              <h3 className="truncate text-[15px] font-bold text-gs-text">{ev.title}</h3>
                              <div className="truncate text-[13px] text-gs-muted">
                                {formatFriendlyDateYmd(ev.date) || ev.date}
                                {ev.place ? ` · ${ev.place}` : ''}
                              </div>
                            </div>
                            <ChevronRight className="h-5 w-5 shrink-0 text-gs-muted" aria-hidden="true" />
                          </button>

                          {ev.description && (
                            <p className="text-[13px] text-gs-text leading-relaxed whitespace-pre-wrap">
                              {ev.description}
                            </p>
                          )}

                          {ev.canRsvp && (
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gs-border">
                              {rsvpOptions.map((opt) => {
                                const selected = ev.myRsvp === opt.status;
                                const busy = busyRsvpEventKey === `${ev.id}:${opt.status}`;
                                return (
                                  <button
                                    key={opt.status}
                                    type="button"
                                    disabled={Boolean(busyRsvpEventKey)}
                                    onClick={() => handleEventRsvp(ev, opt.status)}
                                    className={`min-h-11 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition ${
                                      selected
                                        ? 'border-gs-green bg-gs-green text-white'
                                        : 'border-gs-border bg-gs-surface text-gs-text hover:bg-gs-field'
                                    }`}
                                  >
                                    {busy ? 'Saving...' : opt.label}
                                  </button>
                                );
                              })}
                              <span className="ml-auto text-[12px] text-gs-muted tabular-nums">
                                {ev.counts.going} going · {ev.counts.maybe} maybe
                              </span>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </section>
                )}

                {unifiedFeedItems.length === 0 ? (
                  (filterTab !== 'all' || branchEvents.length === 0 || Boolean(externalSearchQuery.trim())) && (
                    <div className="rounded-2xl border border-gs-border bg-gs-surface p-7 text-center space-y-3">
                      {filterTab === 'stories' ? (
                        <BookOpen className="h-7 w-7 text-gs-muted mx-auto" />
                      ) : filterTab === 'photos' ? (
                        <Camera className="h-7 w-7 text-gs-muted mx-auto" />
                      ) : filterTab === 'voice_notes' ? (
                        <Mic className="h-7 w-7 text-gs-muted mx-auto" />
                      ) : (
                        <Users className="h-7 w-7 text-gs-muted mx-auto" />
                      )}
                      <div className="space-y-1">
                        <p className="text-[15px] font-bold text-gs-text">
                          {externalSearchQuery.trim()
                            ? `No updates match "${externalSearchQuery.trim()}"`
                            : filterTab === 'stories'
                              ? 'No family stories yet'
                              : filterTab === 'all'
                                ? `No family updates on ${selectedBranch?.branchLabel || 'your branch'} yet`
                                : `No ${
                                    filterTab === 'posts'
                                      ? 'text posts'
                                      : filterTab === 'photos'
                                        ? 'photos'
                                        : 'voice notes'
                                  } yet`}
                        </p>
                        <p className="text-[13px] text-gs-muted max-w-md mx-auto">
                          {filterTab === 'stories'
                            ? 'Write a family story, record a voice memory, or answer a Gentle Family Prompt.'
                            : `Updates shared with ${selectedBranch?.branchLabel || 'your family'} will appear here.`}
                        </p>
                      </div>
                      {!externalSearchQuery.trim() && (
                        filterTab === 'stories' ? (
                          <div className="flex flex-col items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => openComposerSheet('story')}
                              className="min-h-11 inline-flex items-center gap-2 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white hover:opacity-95"
                            >
                              <BookOpen className="h-4 w-4" />
                              <span>Write your first story</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openStoriesSheet(false, 'story')}
                              className="min-h-10 px-3 text-[13px] font-medium text-gs-green hover:underline"
                            >
                              Try a family prompt
                            </button>
                          </div>
                        ) : selectedBranch ? (
                          <button
                            type="button"
                            onClick={openCreateForCurrentFilter}
                            className="min-h-11 inline-flex items-center gap-2 rounded-full bg-gs-green px-5 py-2 text-[14px] font-semibold text-white hover:opacity-95"
                          >
                            {filterTab === 'photos' ? (
                              <>
                                <Camera className="h-4 w-4" />
                                <span>Add a photo</span>
                              </>
                            ) : filterTab === 'voice_notes' ? (
                              <>
                                <Mic className="h-4 w-4" />
                                <span>Record a voice note</span>
                              </>
                            ) : filterTab === 'posts' ? (
                              <>
                                <MessageSquare className="h-4 w-4" />
                                <span>Write a post</span>
                              </>
                            ) : (
                              <>
                                <MessageSquare className="h-4 w-4" />
                                <span>Share your first update</span>
                              </>
                            )}
                          </button>
                        ) : null
                      )}
                    </div>
                  )
                ) : (
                  unifiedFeedItems.map((entry) => {
                    if (entry.kind === 'story') {
                      const story = entry.story;
                      const storyMediaUrl = storyMediaMap[story.id];
                      const isConfirmingStoryDelete = confirmDeleteStoryId === story.id;
                      const ownerParts = (story.ownerName || 'Family member').trim().split(/\s+/);
                      const ownerFirst = ownerParts[0] || '';
                      const ownerLast = ownerParts.slice(1).join(' ');
                      const storyAuthor = story.isOwner ? 'You' : story.ownerName || 'Family member';
                      const hasMediaFile =
                        story.mediaType !== 'text' && Boolean(story.storagePath);

                      return (
                        <article
                          key={`story-${story.storyId || story.id}`}
                          className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <UserAvatar
                                firstName={ownerFirst}
                                lastName={ownerLast}
                                size="sm"
                                fallbackClassName="bg-gs-green-tint text-gs-green font-bold"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-[15px] font-bold text-gs-text">
                                  {story.isOwner ? 'You' : story.ownerName}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-gs-muted">
                                  <span className="font-semibold text-gs-green">Story</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{story.visibility === 'family' ? 'Shared with family' : 'Only me'}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{formatRelativeTime(story.createdAt)}</span>
                                  {story.personName && story.personName !== 'You' && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>About {story.personName}</span>
                                    </>
                                  )}
                                  {story.language && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{story.language}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                              {story.isOwner && !isConfirmingStoryDelete && (
                                <OverflowMenu
                                  label={`Options for ${story.title}`}
                                  buttonClassName="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-field hover:text-gs-text"
                                  items={[
                                    {
                                      id: 'edit-story',
                                      label: 'Edit',
                                      icon: <Pencil className="h-4 w-4" />,
                                      disabled: savingStoryEditId === story.id,
                                      onClick: () => {
                                        setConfirmDeleteStoryId(null);
                                        setEditingStoryId(story.id);
                                        setEditStoryTitle(story.title);
                                        setEditStoryDescription(story.description || '');
                                        setEditStoryLanguage(story.language || '');
                                      },
                                    },
                                    {
                                      id: 'toggle-visibility',
                                      label:
                                        story.visibility === 'family'
                                          ? 'Make private'
                                          : 'Share with family',
                                      icon:
                                        story.visibility === 'family' ? (
                                          <Lock className="h-4 w-4" />
                                        ) : (
                                          <Globe className="h-4 w-4" />
                                        ),
                                      disabled: togglingStoryShareId === story.id,
                                      onClick: () => void handleToggleStoryVisibility(story),
                                    },
                                    {
                                      id: 'delete-story',
                                      label: 'Delete story',
                                      icon: <Trash2 className="h-4 w-4" />,
                                      destructive: true,
                                      dividerBefore: true,
                                      disabled: deletingStoryId === story.id,
                                      onClick: () => {
                                        setEditingStoryId(null);
                                        setConfirmDeleteStoryId(story.id);
                                      },
                                    },
                                  ]}
                                />
                              )}
                            </div>

                            {isConfirmingStoryDelete && (
                              <div className="rounded-xl border border-gs-error-fg/20 bg-gs-error-bg p-3 flex flex-wrap items-center justify-between gap-2">
                                <p className="text-[13px] font-semibold text-gs-error-fg">
                                  Delete this story permanently?
                                </p>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={deletingStoryId === story.id}
                                    onClick={() => setConfirmDeleteStoryId(null)}
                                    className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-3.5 text-[13px] font-semibold text-gs-text"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingStoryId === story.id}
                                    onClick={() => void handleConfirmDeleteStory(story)}
                                    className="min-h-11 rounded-full bg-gs-error-fg px-3.5 text-[13px] font-semibold text-white disabled:opacity-50"
                                  >
                                    {deletingStoryId === story.id ? 'Deleting...' : 'Delete'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {editingStoryId === story.id ? (
                              <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5">
                                <label className="block space-y-1">
                                  <span className="text-[12px] font-semibold text-gs-muted">Title</span>
                                  <input
                                    type="text"
                                    maxLength={120}
                                    value={editStoryTitle}
                                    onChange={(e) => setEditStoryTitle(e.target.value)}
                                    className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                                  />
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[12px] font-semibold text-gs-muted">
                                    Story or memory
                                  </span>
                                  <textarea
                                    rows={4}
                                    maxLength={5000}
                                    value={editStoryDescription}
                                    onChange={(e) => setEditStoryDescription(e.target.value)}
                                    placeholder="Update your story…"
                                    className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text leading-relaxed focus:outline-none focus:ring-2 focus:ring-gs-green"
                                  />
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[12px] font-semibold text-gs-muted">
                                    Language (optional)
                                  </span>
                                  <input
                                    type="text"
                                    maxLength={60}
                                    value={editStoryLanguage}
                                    onChange={(e) => setEditStoryLanguage(e.target.value)}
                                    placeholder="e.g. English, Igbo, Yoruba"
                                    className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                                  />
                                </label>
                                <div className="flex items-center justify-end gap-2 pt-1">
                                  <button
                                    type="button"
                                    disabled={savingStoryEditId === story.id}
                                    onClick={() => setEditingStoryId(null)}
                                    className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 text-[13px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingStoryEditId === story.id || !editStoryTitle.trim()}
                                    onClick={() => void handleSaveEditedStory(story)}
                                    className="min-h-11 rounded-full bg-gs-green px-4 text-[13px] font-bold text-white hover:bg-gs-green-hover disabled:opacity-50"
                                  >
                                    {savingStoryEditId === story.id ? 'Saving…' : 'Save changes'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <h3 className="text-[16px] font-bold text-gs-text break-words">
                                  {story.title}
                                </h3>
                                {story.narratorMode === 'elder_dictation' && story.narratorName && (
                                  <p className="text-[12px] font-medium text-gs-green">
                                    Told by {story.narratorName}
                                  </p>
                                )}
                                {story.description && (
                                  <p className="text-[14px] text-gs-text leading-relaxed whitespace-pre-wrap break-words">
                                    {story.description}
                                  </p>
                                )}
                              </div>
                            )}

                            {hasMediaFile && (
                              <div className="space-y-2">
                                {storyMediaUrl ? (
                                  story.mediaType === 'photo' ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setViewerPhotoZoomed(false);
                                        setActiveMediaViewer({
                                          mediaType: 'photo',
                                          url: storyMediaUrl,
                                          authorName: storyAuthor,
                                          subtitle: `Photo story · ${formatRelativeTime(story.createdAt)}`,
                                          title: story.title,
                                          body: story.description || undefined,
                                        });
                                      }}
                                      className="relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-gs-border bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                                    >
                                      <img
                                        src={storyMediaUrl}
                                        alt={story.title}
                                        loading="lazy"
                                        className="block max-h-96 w-full h-auto object-contain"
                                      />
                                      <span
                                        aria-hidden="true"
                                        className="pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs"
                                      >
                                        <Maximize2 className="h-3 w-3" />
                                        <span>View photo</span>
                                      </span>
                                    </button>
                                  ) : story.mediaType === 'audio' ? (
                                    <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-1.5">
                                      <div className="flex items-center gap-1.5 text-[12px] font-semibold text-gs-muted">
                                        <Mic className="h-3.5 w-3.5 text-gs-green" aria-hidden="true" />
                                        <span>Voice story</span>
                                      </div>
                                      <audio controls preload="metadata" src={storyMediaUrl} className="h-10 w-full" />
                                    </div>
                                  ) : (
                                    <div className="space-y-1.5">
                                      <div className="overflow-hidden rounded-xl border border-gs-border bg-black">
                                        <video
                                          controls
                                          playsInline
                                          preload="metadata"
                                          src={storyMediaUrl}
                                          className="block max-h-96 w-full h-auto bg-black object-contain"
                                        />
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setViewerPhotoZoomed(false);
                                          setActiveMediaViewer({
                                            mediaType: 'video',
                                            url: storyMediaUrl,
                                            authorName: storyAuthor,
                                            subtitle: `Video story · ${formatRelativeTime(story.createdAt)}`,
                                            title: story.title,
                                            body: story.description || undefined,
                                          });
                                        }}
                                        className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-gs-border bg-gs-bg px-3.5 text-[12px] font-semibold text-gs-green transition hover:bg-gs-green-tint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                                      >
                                        <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                        <span>Expand video</span>
                                      </button>
                                    </div>
                                  )
                                ) : loadingStoryMediaIds[story.id] ? (
                                  <div className="flex h-40 w-full items-center justify-center gap-1.5 rounded-xl border border-gs-border bg-gs-field/70 animate-pulse text-[12px] text-gs-muted">
                                    {story.mediaType === 'photo' ? (
                                      <ImageIcon className="h-4 w-4" aria-hidden="true" />
                                    ) : story.mediaType === 'audio' ? (
                                      <Mic className="h-4 w-4" aria-hidden="true" />
                                    ) : (
                                      <Video className="h-4 w-4" aria-hidden="true" />
                                    )}
                                    <span>
                                      {story.mediaType === 'photo'
                                        ? 'Loading photo preview…'
                                        : story.mediaType === 'audio'
                                          ? 'Loading voice story…'
                                          : 'Loading video preview…'}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="rounded-xl border border-gs-border bg-gs-bg p-3">
                                    <button
                                      type="button"
                                      onClick={() => void handleLoadStoryMedia(story)}
                                      className="inline-flex min-h-11 items-center gap-2 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[13px] font-semibold text-gs-text hover:bg-gs-field"
                                    >
                                      {story.mediaType === 'photo' ? (
                                        <ImageIcon className="h-4 w-4 text-gs-green" />
                                      ) : story.mediaType === 'audio' ? (
                                        <Play className="h-4 w-4 text-gs-green" />
                                      ) : (
                                        <Video className="h-4 w-4 text-gs-green" />
                                      )}
                                      <span>
                                        {story.mediaType === 'photo'
                                          ? 'Load story photo'
                                          : story.mediaType === 'audio'
                                            ? 'Load voice story'
                                            : 'Load video story'}
                                      </span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}

                          </article>
                        );
                      }

                      const post = entry.post;
                      const mediaUrl = loadedMediaMap[post.id];
                      const commentsExpanded = openCommentPostIds.has(post.id) || post.comments.length > 0;
                      const isReportingThis = reportingPostId === post.id;
                      const isConfirmingDelete = confirmDeletePostId === post.id;
                      const isOwner = selectedBranch?.accessRole === 'owner';
                      const authorParts = post.authorName.trim().split(/\s+/);
                      const authorFirst = authorParts[0] || '';
                      const authorLast = authorParts.slice(1).join(' ');

                        return (
                          <article
                            key={post.id}
                            className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5"
                          >
                            {/* Owner moderation alert if post was reported */}
                            {isOwner && post.reports.length > 0 && (
                              <div className="rounded-xl border border-gs-warning-border bg-gs-warning-bg p-3 space-y-1.5">
                                <p className="text-[13px] font-bold text-gs-warning-fg flex items-center gap-1.5">
                                  <AlertTriangle className="h-4 w-4 shrink-0" />
                                  <span>
                                    Reported by {post.reports.length}{' '}
                                    {post.reports.length === 1 ? 'member' : 'members'}
                                  </span>
                                </p>
                                <ul className="space-y-1 text-[12px] text-gs-warning-fg">
                                  {post.reports.map((rep) => (
                                    <li key={rep.id}>
                                      <span className="font-semibold">{rep.reporterName}</span> ·{' '}
                                      <span>{getReasonLabel(rep.reason)}</span>
                                      {rep.details ? ` — "${rep.details}"` : ''}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {/* Post Author Header (matches Updates.dc) */}
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <UserAvatar
                                  firstName={authorFirst}
                                  lastName={authorLast}
                                  size="sm"
                                  fallbackClassName="bg-gs-green-tint text-gs-green font-bold"
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-[15px] font-bold text-gs-text">
                                    {post.authorName}
                                  </div>
                                  <div className="text-[12px] text-gs-muted">
                                    {formatRelativeTime(post.createdAt)}
                                    {post.postType === 'photo'
                                      ? ' · Photo'
                                      : post.postType === 'voice_note'
                                        ? ' · Voice note'
                                        : ''}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {post.authorUid !== currentUser?.uid && post.myReport && (
                                  <span className="inline-flex items-center gap-1 rounded-2xl border border-gs-warning-border bg-gs-warning-bg px-2.5 py-1 text-[11px] font-semibold text-gs-warning-fg">
                                    <Flag className="h-3 w-3" />
                                    <span>Reported</span>
                                  </span>
                                )}

                                {((post.authorUid === currentUser?.uid) ||
                                  (post.authorUid !== currentUser?.uid && !post.myReport) ||
                                  (post.canDelete && !isConfirmingDelete)) && (
                                  <OverflowMenu
                                    label={`Options for post by ${post.authorName}`}
                                    buttonClassName="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-gs-muted transition hover:bg-gs-field hover:text-gs-text"
                                    items={[
                                      ...(post.authorUid === currentUser?.uid
                                        ? [
                                            {
                                              id: 'edit-post',
                                              label: 'Edit',
                                              icon: <Pencil className="h-4 w-4" />,
                                              disabled: savingPostEditId === post.id,
                                              onClick: () => {
                                                setConfirmDeletePostId(null);
                                                setReportingPostId(null);
                                                setEditingPostId(post.id);
                                                setEditPostBody(post.body || '');
                                              },
                                            },
                                          ]
                                        : []),
                                      ...(post.authorUid !== currentUser?.uid && !post.myReport
                                        ? [
                                            {
                                              id: 'report-post',
                                              label: 'Report post',
                                              icon: <Flag className="h-4 w-4" />,
                                              onClick: () => {
                                                setReportingPostId(isReportingThis ? null : post.id);
                                                setReportReason('privacy_concern');
                                                setReportDetails('');
                                              },
                                            },
                                          ]
                                        : []),
                                      ...(post.canDelete && !isConfirmingDelete
                                        ? [
                                            {
                                              id: 'delete-post',
                                              label:
                                                isOwner && post.authorUid !== currentUser?.uid
                                                  ? 'Remove post'
                                                  : 'Delete post',
                                              icon: <Trash2 className="h-4 w-4" />,
                                              destructive: true,
                                              dividerBefore:
                                                post.authorUid === currentUser?.uid ||
                                                (post.authorUid !== currentUser?.uid && !post.myReport),
                                              disabled: deletingPostId === post.id,
                                              onClick: () => {
                                                setEditingPostId(null);
                                                setConfirmDeletePostId(post.id);
                                              },
                                            },
                                          ]
                                        : []),
                                    ]}
                                  />
                                )}
                              </div>
                            </div>

                            {/* Confirm Delete Bar */}
                            {isConfirmingDelete && (
                              <div className="rounded-xl border border-gs-error-border bg-gs-error-bg p-3 flex flex-wrap items-center justify-between gap-2">
                                <p className="text-[12px] font-semibold text-gs-error-fg">
                                  {isOwner && post.authorUid !== currentUser?.uid
                                    ? 'Remove this post from your branch wall? Comments, reactions, and media will be deleted.'
                                    : 'Delete this post permanently?'}
                                </p>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeletePostId(null)}
                                    disabled={deletingPostId === post.id}
                                    className="min-h-10 rounded-[20px] border border-gs-border bg-gs-surface px-3 text-[12px] font-semibold text-gs-text"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmRemovePost(post)}
                                    disabled={deletingPostId === post.id}
                                    className="min-h-10 rounded-[20px] bg-gs-error-fg px-3 text-[12px] font-bold text-white disabled:opacity-50"
                                  >
                                    {deletingPostId === post.id ? 'Removing...' : 'Confirm remove'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Inline Report Form */}
                            {isReportingThis && (
                              <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5">
                                <p className="text-[13px] font-bold text-gs-text">
                                  Report this post to {isOwner ? 'moderation review' : selectedBranch?.branchOwnerName || 'the branch owner'}
                                </p>
                                <label className="block space-y-1">
                                  <span className="text-[12px] font-semibold text-gs-muted">Reason</span>
                                  <select
                                    value={reportReason}
                                    onChange={(e) => setReportReason(e.target.value as BranchWallReportReason)}
                                    className="min-h-10 w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-1.5 text-[13px] text-gs-text"
                                  >
                                    {REPORT_REASONS.map((r) => (
                                      <option key={r.value} value={r.value}>
                                        {r.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[12px] font-semibold text-gs-muted">Details (optional)</span>
                                  <textarea
                                    rows={2}
                                    maxLength={600}
                                    value={reportDetails}
                                    onChange={(e) => setReportDetails(e.target.value)}
                                    placeholder="Explain briefly why this should be reviewed..."
                                    className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[13px] text-gs-text"
                                  />
                                </label>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setReportingPostId(null)}
                                    disabled={submittingReport}
                                    className="min-h-10 rounded-[20px] border border-gs-border bg-gs-surface px-3.5 text-[12px] font-semibold text-gs-text"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSubmitReport(post)}
                                    disabled={submittingReport}
                                    className="min-h-10 rounded-[20px] bg-gs-green px-4 text-[12px] font-bold text-white disabled:opacity-50"
                                  >
                                    {submittingReport ? 'Sending...' : 'Submit report'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Post Body / Inline Edit */}
                            {editingPostId === post.id ? (
                              <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5">
                                <label className="block space-y-1">
                                  <span className="text-[12px] font-semibold text-gs-muted">
                                    {post.postType === 'text' ? 'Edit post' : 'Edit caption'}
                                  </span>
                                  <textarea
                                    rows={3}
                                    maxLength={4000}
                                    value={editPostBody}
                                    onChange={(e) => setEditPostBody(e.target.value)}
                                    placeholder={
                                      post.postType === 'text'
                                        ? 'Write your update…'
                                        : 'Add or update a caption (optional)…'
                                    }
                                    className="w-full rounded-xl border border-gs-border bg-gs-surface px-3 py-2 text-[14px] text-gs-text leading-relaxed focus:outline-none focus:ring-2 focus:ring-gs-green"
                                  />
                                </label>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    disabled={savingPostEditId === post.id}
                                    onClick={() => setEditingPostId(null)}
                                    className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 text-[13px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={
                                      savingPostEditId === post.id ||
                                      (post.postType === 'text' && !editPostBody.trim())
                                    }
                                    onClick={() => void handleSaveEditedPost(post)}
                                    className="min-h-11 rounded-full bg-gs-green px-4 text-[13px] font-bold text-white hover:bg-gs-green-hover disabled:opacity-50"
                                  >
                                    {savingPostEditId === post.id ? 'Saving…' : 'Save changes'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              post.body && (
                                <p className="text-[14px] text-gs-text leading-relaxed whitespace-pre-wrap">
                                  {post.body}
                                </p>
                              )
                            )}

                            {/* Photo / Voice Note Media */}
                            {post.mediaType === 'photo' && (
                              mediaUrl ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setViewerPhotoZoomed(false);
                                    setActiveMediaViewer({
                                      mediaType: 'photo',
                                      url: mediaUrl,
                                      authorName: post.authorName,
                                      subtitle: `Family photo · ${formatRelativeTime(post.createdAt)}`,
                                      body: post.body || undefined,
                                    });
                                  }}
                                  className="relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-gs-border bg-gs-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                                >
                                  <img
                                    src={mediaUrl}
                                    alt={post.body ? `Photo shared by ${post.authorName}` : `Family branch photo by ${post.authorName}`}
                                    loading="lazy"
                                    className="block max-h-96 w-full h-auto object-contain bg-gs-bg"
                                  />
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs"
                                  >
                                    <Maximize2 className="h-3 w-3" />
                                    <span>View photo</span>
                                  </span>
                                </button>
                              ) : (
                                <div className="rounded-xl overflow-hidden border border-gs-border bg-gs-bg">
                                  <div className="py-8 text-center text-[13px] text-gs-muted">
                                    {loadingMediaIds[post.id] ? 'Loading photo...' : 'Photo unavailable right now.'}
                                  </div>
                                </div>
                              )
                            )}

                            {post.mediaType === 'audio' && (
                              <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-1.5">
                                {mediaUrl ? (
                                  <audio controls src={mediaUrl} className="w-full" />
                                ) : (
                                  <p className="text-[13px] text-gs-muted py-1">
                                    {loadingMediaIds[post.id] ? 'Loading voice note...' : 'Voice note unavailable right now.'}
                                  </p>
                                )}
                                <p className="text-[12px] text-gs-muted">
                                  Voice note · {formatCompactFileSize(post.fileSize)}
                                </p>
                              </div>
                            )}

                            {/* Tagged Relatives */}
                            {post.taggedPeople.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[12px] font-semibold text-gs-muted">With:</span>
                                {post.taggedPeople.map((tp, idx) => (
                                  <span
                                    key={`${post.id}-tag-${idx}`}
                                    className="inline-flex items-center gap-1 rounded-2xl border border-gs-border bg-gs-bg px-2.5 py-0.5 text-[12px] font-medium text-gs-text"
                                  >
                                    <span>{tp.label}</span>
                                    {!tp.isLiving && <span className="text-[11px] text-gs-muted">(In memory)</span>}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Reactions & Comments Bar (matches Updates.dc) */}
                            <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-gs-border">
                              {REACTION_OPTIONS.map(({ type, label, Icon }) => {
                                const count = post.reactionCounts[type] || 0;
                                const active = post.myReaction === type;
                                return (
                                  <button
                                    key={type}
                                    type="button"
                                    disabled={busyReactionId === post.id}
                                    onClick={() => handleToggleReaction(post, type)}
                                    className={`min-h-11 inline-flex items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-semibold transition ${
                                      active
                                        ? 'text-gs-green'
                                        : 'text-gs-muted hover:bg-gs-field hover:text-gs-text'
                                    }`}
                                  >
                                    <Icon className="h-4 w-4" />
                                    <span>{label}</span>
                                    {count > 0 && <span className="tabular-nums">{count}</span>}
                                  </button>
                                );
                              })}

                              <button
                                type="button"
                                onClick={() =>
                                  setOpenCommentPostIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(post.id)) next.delete(post.id);
                                    else next.add(post.id);
                                    return next;
                                  })
                                }
                                className="ml-auto min-h-11 inline-flex items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-semibold text-gs-muted hover:bg-gs-field hover:text-gs-text"
                              >
                                <MessageSquare className="h-4 w-4" />
                                <span className="tabular-nums">
                                  {post.comments.length === 0
                                    ? 'Comment'
                                    : `${post.comments.length} ${post.comments.length === 1 ? 'comment' : 'comments'}`}
                                </span>
                              </button>
                            </div>

                            {/* Comments & Reply Box */}
                            {commentsExpanded && (
                              <div className="rounded-xl border border-gs-border bg-gs-bg p-3 space-y-2.5">
                                {post.comments.length > 0 && (
                                  <ul className="space-y-2">
                                    {post.comments.map((comment) => (
                                      <li
                                        key={comment.id}
                                        className="rounded-xl bg-gs-surface border border-gs-border px-3 py-2 flex items-start justify-between gap-2"
                                      >
                                        <div className="min-w-0 space-y-0.5">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[13px] font-bold text-gs-text">
                                              {comment.authorName}
                                            </span>
                                            <span className="text-[12px] text-gs-muted">
                                              {formatRelativeTime(comment.createdAt)}
                                            </span>
                                          </div>
                                          <p className="text-[13px] text-gs-text leading-relaxed whitespace-pre-wrap">
                                            {comment.body}
                                          </p>
                                        </div>
                                        {comment.canDelete && (
                                          <button
                                            type="button"
                                            aria-label="Delete comment"
                                            onClick={() => handleDeleteComment(post, comment.id)}
                                            className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-gs-muted hover:bg-gs-error-bg hover:text-gs-error-fg shrink-0"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                )}

                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    type="text"
                                    maxLength={2000}
                                    value={commentDrafts[post.id] || ''}
                                    onChange={(e) =>
                                      setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        void handleAddComment(post);
                                      }
                                    }}
                                    placeholder="Write a comment..."
                                    className="min-h-11 min-w-0 flex-1 rounded-[22px] border border-gs-border bg-gs-surface px-3.5 py-2 text-[13px] text-gs-text focus:outline-none focus:ring-2 focus:ring-gs-green"
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      busyCommentPostId === post.id ||
                                      !(commentDrafts[post.id] || '').trim()
                                    }
                                    onClick={() => handleAddComment(post)}
                                    className="min-h-11 inline-flex items-center gap-1 rounded-[22px] bg-gs-green px-4 py-2 text-[13px] font-bold text-white hover:opacity-95 disabled:opacity-50 shrink-0"
                                  >
                                    <Send className="h-3.5 w-3.5" />
                                    <span>Reply</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </article>
                        );
                    })
                  )}
                </>
              )}
          </div>

          {/* Subtle privacy footer */}
          <div className="rounded-xl bg-gs-green-tint px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-gs-green">
            <Lock className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Each wall stays private to one family branch. Living relatives who have not joined cannot be tagged, and blocked relatives remain completely hidden.
            </span>
          </div>
        </>
      )}

      {/* Focused Update Composer Sheet (single-layer for Post, Photo, Voice, Story & Event) */}
      {composerOpen && (selectedBranch || composerTab === 'story') && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Share family update"
          className="fixed inset-0 z-40 flex flex-col bg-gs-bg"
        >
          <header className="shrink-0 border-b border-gs-border bg-gs-surface">
            <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-3 px-3 sm:px-4">
              <button
                type="button"
                onClick={closeComposerSheet}
                aria-label="Back to updates"
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-gs-text hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Back</span>
              </button>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[17px] font-bold text-gs-text leading-tight">
                  Share an update
                </h2>
                <p className="truncate text-[12px] text-gs-muted">
                  {composerTab === 'story'
                    ? 'Family story · Private by default'
                    : composerTab === 'post' && effectivePostTargetBranches.length > 1
                      ? `${effectivePostTargetBranches.length} selected branches`
                      : effectivePostTargetBranches[0]?.branchLabel ||
                        selectedBranch?.branchLabel ||
                        'Family branch'}
                </p>
              </div>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-3xl px-4 py-4 pb-12 space-y-4">
              {/* Unified 3-way content type switcher (Post · Story · Event) */}
              {selectedBranch && (
                <div
                  role="tablist"
                  aria-label="Choose what to share"
                  className="grid grid-cols-3 gap-1 rounded-xl border border-gs-border bg-gs-field p-1"
                >
                  {(
                    [
                      { id: 'post', label: 'Post', Icon: Type },
                      { id: 'story', label: 'Story', Icon: BookOpen },
                      { id: 'event', label: 'Event', Icon: CalendarDays },
                    ] as Array<{
                      id: 'post' | 'story' | 'event';
                      label: string;
                      Icon: React.ComponentType<{ className?: string }>;
                    }>
                  ).map(({ id, label, Icon }) => {
                    const active = composerTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setErrorMsg(null);
                          setRecorderError(null);
                          if (isRecording && id !== 'post') stopVoiceRecording();
                          setComposerTab(id);
                        }}
                        className={`min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[14px] whitespace-nowrap transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green ${
                          active
                            ? 'bg-gs-surface font-semibold text-gs-green shadow-xs'
                            : 'font-medium text-gs-muted hover:text-gs-text'
                        }`}
                      >
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {composerTab === 'story' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                    <span className="text-[13px] text-gs-muted">
                      Looking for ideas?
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        closeComposerSheet();
                        openStoriesSheet(false, 'story');
                      }}
                      className="inline-flex min-h-10 items-center gap-1.5 text-[13px] font-semibold text-gs-green hover:underline"
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Browse family prompts</span>
                    </button>
                  </div>
                  <Suspense
                    fallback={
                      <div className="rounded-2xl border border-gs-border bg-gs-surface p-8 text-center text-[13px] text-gs-muted">
                        Loading story composer...
                      </div>
                    }
                  >
                    <PersonMemoriesPanel
                      composerOnly
                      variant="page"
                      members={members}
                      selfDisplayName={
                        `${userFirstName} ${userLastName}`.trim() ||
                        userOverview?.user.displayName ||
                        'You'
                      }
                      onStoriesChanged={(next) => setStories(next)}
                      onComposerCancel={closeComposerSheet}
                      onComposerSaved={(savedMsg) => {
                        closeComposerSheet();
                        setNotice(savedMsg);
                        void loadStories();
                      }}
                    />
                  </Suspense>
                </div>
              ) : composerTab === 'event' ? (
                <Suspense
                  fallback={
                    <div className="rounded-2xl border border-gs-border bg-gs-surface p-8 text-center text-[13px] text-gs-muted">
                      Loading event form...
                    </div>
                  }
                >
                  <FamilyEventsView
                    composerOnly
                    embedded
                    initialBranchKey={selectedBranchKey || undefined}
                    onEventsChanged={() => {
                      if (selectedBranchKey) void loadWallContent(selectedBranchKey);
                    }}
                    onComposerCancel={closeComposerSheet}
                    onComposerSaved={(savedMsg) => {
                      closeComposerSheet();
                      setNotice(savedMsg);
                      if (selectedBranchKey) void loadWallContent(selectedBranchKey);
                    }}
                  />
                </Suspense>
              ) : selectedBranch ? (
                <form onSubmit={handlePublishPost} className="space-y-4">
                  {errorMsg && (
                    <div
                      role="alert"
                      className="rounded-xl border border-gs-error-border bg-gs-error-bg p-3 text-[13px] text-gs-error-fg flex items-start gap-2"
                    >
                      <AlertCircle className="h-4 w-4 text-gs-error-fg shrink-0 mt-0.5" />
                      <span className="flex-1">{errorMsg}</span>
                    </div>
                  )}

                  {/* Unified Update Text Box with inline + attach menu */}
                  <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2">
                    <label
                      htmlFor="branch-wall-post-body"
                      className="block text-[13px] font-semibold text-gs-text"
                    >
                      {composerMode === 'text' ? 'Your update' : 'Caption (optional)'}
                    </label>
                    <div className="rounded-xl border border-gs-border bg-gs-bg focus-within:border-gs-green focus-within:ring-2 focus-within:ring-gs-green transition">
                      <textarea
                        id="branch-wall-post-body"
                        rows={composerMode === 'text' ? 4 : 3}
                        maxLength={4000}
                        value={postBody}
                        onChange={(e) => setPostBody(e.target.value)}
                        placeholder={
                          composerMode === 'photo'
                            ? 'Add a note about this photo...'
                            : composerMode === 'voice_note'
                              ? 'Add a short title or note for this voice recording...'
                              : `Share news, a memory, or a quick update with ${selectedBranch.branchLabel}...`
                        }
                        className="block w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-[15px] text-gs-text leading-relaxed focus:outline-none"
                      />

                      {/* Inline Photo or Voice Attachment Tray (shown only when attached via +) */}
                      {composerMode !== 'text' && (
                        <div className="mx-3 mb-2 rounded-xl border border-gs-border bg-gs-surface p-3 space-y-2.5">
                          {composerMode === 'photo' ? (
                            previewObjectUrl && selectedContentType.startsWith('image/') ? (
                              <div className="space-y-2">
                                <div className="overflow-hidden rounded-lg border border-gs-border bg-gs-bg">
                                  <img
                                    src={previewObjectUrl}
                                    alt="Selected family photo preview"
                                    className="block max-h-72 w-full object-contain"
                                  />
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-gs-muted">
                                  <span className="truncate">
                                    {selectedFileName || 'Photo ready'}
                                    {selectedBlob ? ` · ${formatCompactFileSize(selectedBlob.size)}` : ''}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={clearComposerMedia}
                                    className="min-h-11 inline-flex items-center gap-1 rounded-full border border-gs-border bg-gs-bg px-3 text-[13px] font-semibold text-gs-green hover:bg-gs-field"
                                  >
                                    <span>Change photo</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-2">
                                <p className="text-[12px] text-gs-muted">
                                  Photos are compressed automatically for slow mobile connections.
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <label className="min-h-11 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-gs-border bg-gs-bg px-3.5 py-2 text-[13px] font-semibold text-gs-text hover:bg-gs-field">
                                    <Camera className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />
                                    <span>{optimizingPhoto ? 'Preparing photo...' : 'Take a photo'}</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      capture="environment"
                                      disabled={optimizingPhoto || posting}
                                      onChange={handlePhotoSelected}
                                      className="sr-only"
                                    />
                                  </label>
                                  <label className="min-h-11 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-gs-border bg-gs-bg px-3.5 py-2 text-[13px] font-semibold text-gs-text hover:bg-gs-field">
                                    <Upload className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />
                                    <span>{optimizingPhoto ? 'Preparing photo...' : 'Choose from device'}</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      disabled={optimizingPhoto || posting}
                                      onChange={handlePhotoSelected}
                                      className="sr-only"
                                    />
                                  </label>
                                </div>
                              </div>
                            )
                          ) : (
                            <div className="space-y-2.5">
                              {recorderError && (
                                <div
                                  role="alert"
                                  className="rounded-lg border border-gs-warning-border bg-gs-warning-bg p-2.5 text-[12px] text-gs-warning-fg"
                                >
                                  {recorderError}
                                </div>
                              )}

                              {isRecording ? (
                                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gs-error-border bg-gs-error-bg p-2.5">
                                  <div className="flex items-center gap-2 text-[13px] font-semibold text-gs-error-fg">
                                    <span className="h-2.5 w-2.5 rounded-full bg-gs-error-fg animate-pulse" />
                                    <span className="tabular-nums">
                                      Recording · {formatDurationSeconds(recordingSeconds)}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={stopVoiceRecording}
                                    className="min-h-11 inline-flex items-center gap-1.5 rounded-full bg-gs-error-fg px-4 py-2 text-[13px] font-semibold text-white"
                                  >
                                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Stop recording</span>
                                  </button>
                                </div>
                              ) : previewObjectUrl && selectedContentType.startsWith('audio/') ? (
                                <div className="space-y-2">
                                  <audio controls src={previewObjectUrl} className="w-full" />
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-gs-muted">
                                    <span className="truncate">
                                      {selectedFileName || 'Voice note ready'}
                                      {selectedBlob ? ` · ${formatCompactFileSize(selectedBlob.size)}` : ''}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={clearComposerMedia}
                                      className="min-h-11 inline-flex items-center gap-1 rounded-full border border-gs-border bg-gs-bg px-3 text-[13px] font-semibold text-gs-green hover:bg-gs-field"
                                    >
                                      <span>Replace audio</span>
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  <p className="text-[12px] text-gs-muted">
                                    Record up to 5 minutes or upload an audio clip from your phone.
                                  </p>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <button
                                      type="button"
                                      disabled={posting}
                                      onClick={() => void startVoiceRecording()}
                                      className="min-h-11 inline-flex items-center justify-center gap-2 rounded-lg border border-gs-green/35 bg-gs-green-tint px-3.5 py-2 text-[13px] font-semibold text-gs-green hover:opacity-95"
                                    >
                                      <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
                                      <span>Start recording</span>
                                    </button>
                                    <label className="min-h-11 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-gs-border bg-gs-bg px-3.5 py-2 text-[13px] font-semibold text-gs-text hover:bg-gs-field">
                                      <Upload className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />
                                      <span>Upload audio file</span>
                                      <input
                                        type="file"
                                        accept="audio/*"
                                        disabled={posting}
                                        onChange={handleAudioFileSelected}
                                        className="sr-only"
                                      />
                                    </label>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Bottom toolbar inside text box with + attach menu */}
                      <div className="flex items-center justify-between gap-2 border-t border-gs-border/60 px-2.5 py-1.5">
                        <ComposerAttachMenu
                          disabled={posting || isRecording}
                          buttonLabel="Attach photo or voice note"
                          activeSummary={
                            composerMode === 'photo'
                              ? 'Photo attached'
                              : composerMode === 'voice_note'
                                ? 'Voice note'
                                : null
                          }
                          options={[
                            {
                              id: 'photo',
                              label: 'Photo',
                              icon: 'photo',
                              active: composerMode === 'photo',
                              onSelect: () => {
                                setErrorMsg(null);
                                setRecorderError(null);
                                clearComposerMedia();
                                setComposerMode('photo');
                              },
                            },
                            {
                              id: 'voice',
                              label: 'Voice note',
                              icon: 'voice',
                              active: composerMode === 'voice_note',
                              onSelect: () => {
                                setErrorMsg(null);
                                setRecorderError(null);
                                clearComposerMedia();
                                setComposerMode('voice_note');
                              },
                            },
                          ]}
                        />

                        {composerMode !== 'text' && (
                          <button
                            type="button"
                            disabled={posting}
                            onClick={() => {
                              if (isRecording) stopVoiceRecording();
                              clearComposerMedia();
                              setComposerMode('text');
                              setErrorMsg(null);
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

              {/* Choose Target Branches (Option A: single or multi-branch private copies) */}
              {branches.length > 1 && (
                <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setPostBranchPickerOpen((v) => !v)}
                    aria-expanded={postBranchPickerOpen}
                    className="flex min-h-11 w-full items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <GitBranch className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[14px] font-semibold text-gs-text truncate">
                          {effectivePostTargetBranches.length > 1
                            ? `Post to ${effectivePostTargetBranches.length} branches`
                            : `Post to: ${effectivePostTargetBranches[0]?.branchLabel || selectedBranch.branchLabel}`}
                        </div>
                        {effectivePostTargetBranches.length > 1 && (
                          <div className="text-[12px] text-gs-muted truncate">
                            {effectivePostTargetBranches.map((b) => b.branchLabel).join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <ChevronRight
                      className={`h-4 w-4 shrink-0 text-gs-muted transition-transform ${
                        postBranchPickerOpen ? 'rotate-90' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>

                  {postBranchPickerOpen && (
                    <div className="space-y-2.5 border-t border-gs-border pt-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {activeSharedBranchKeys.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setPostTargetBranchKeys(activeSharedBranchKeys)}
                            className="min-h-11 rounded-full border border-gs-green/40 bg-gs-green-tint px-3.5 py-1.5 text-[13px] font-semibold text-gs-green hover:opacity-95 whitespace-nowrap"
                          >
                            All active branches ({activeSharedBranchKeys.length})
                          </button>
                        )}
                        {(effectivePostTargetBranches.length > 1 ||
                          effectivePostTargetBranches[0]?.branchKey !== selectedBranch.branchKey) && (
                          <button
                            type="button"
                            onClick={() => setPostTargetBranchKeys([selectedBranch.branchKey])}
                            className="min-h-11 rounded-full border border-gs-border bg-gs-bg px-3.5 py-1.5 text-[13px] font-semibold text-gs-text hover:bg-gs-field whitespace-nowrap"
                          >
                            Current branch only
                          </button>
                        )}
                      </div>

                      {branches.length > 5 && (
                        <div className="relative flex items-center">
                          <Search
                            className="pointer-events-none absolute left-3 h-4 w-4 text-gs-muted"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            value={postBranchSearch}
                            onChange={(e) => setPostBranchSearch(e.target.value)}
                            placeholder="Search branches…"
                            aria-label="Search branches to post to"
                            className="min-h-11 w-full rounded-xl border border-gs-border bg-gs-bg pl-9 pr-9 py-2 text-[14px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:outline-none focus:ring-2 focus:ring-gs-green"
                          />
                          {postBranchSearch && (
                            <button
                              type="button"
                              aria-label="Clear branch search"
                              onClick={() => setPostBranchSearch('')}
                              className="absolute right-1 flex h-9 w-9 items-center justify-center rounded-full text-gs-muted hover:bg-gs-field"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}

                      <div className="max-h-60 overflow-y-auto space-y-1 pr-0.5">
                        {postBranchGroups.total === 0 ? (
                          <p className="py-4 text-center text-[13px] text-gs-muted">
                            No branches match &ldquo;{postBranchSearch.trim()}&rdquo;.
                          </p>
                        ) : (
                          <>
                            {postBranchGroups.primary.map((branch) => {
                              const checked = effectivePostTargetBranches.some(
                                (b) => b.branchKey === branch.branchKey,
                              );
                              return (
                                <button
                                  key={branch.branchKey}
                                  type="button"
                                  role="checkbox"
                                  aria-checked={checked}
                                  onClick={() => togglePostTargetBranch(branch.branchKey)}
                                  className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
                                    checked
                                      ? 'bg-gs-green-tint text-gs-text'
                                      : 'bg-gs-bg text-gs-text hover:bg-gs-field'
                                  }`}
                                >
                                  <span
                                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                      checked
                                        ? 'border-gs-green bg-gs-green text-white'
                                        : 'border-gs-border bg-gs-surface'
                                    }`}
                                    aria-hidden="true"
                                  >
                                    {checked && <Check className="h-3.5 w-3.5" />}
                                  </span>
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate text-[14px] font-semibold">
                                      {branch.branchLabel}
                                    </span>
                                    <span className="block truncate text-[12px] text-gs-muted">
                                      {branch.accessRole !== 'owner'
                                        ? `Shared by ${branch.branchOwnerName}`
                                        : (branch.invitedCount || 0) > 0
                                          ? `Shared with ${branch.invitedCount} ${branch.invitedCount === 1 ? 'person' : 'people'}`
                                          : `${branch.memberCount} ${branch.memberCount === 1 ? 'relative' : 'relatives'}`}
                                    </span>
                                  </span>
                                </button>
                              );
                            })}

                            {postBranchGroups.extra.length > 0 && (
                              <>
                                {!postBranchSearch.trim() && postBranchGroups.primary.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setPostBranchShowMore((v) => !v)}
                                    className="min-h-11 w-full rounded-xl px-3 py-2 text-left text-[13px] font-semibold text-gs-green hover:bg-gs-field"
                                  >
                                    {postBranchShowMore
                                      ? 'Hide individual branches'
                                      : `More branches (${postBranchGroups.extra.length})`}
                                  </button>
                                )}
                                {(postBranchShowMore ||
                                  Boolean(postBranchSearch.trim()) ||
                                  postBranchGroups.primary.length === 0) &&
                                  postBranchGroups.extra.map((branch) => {
                                    const checked = effectivePostTargetBranches.some(
                                      (b) => b.branchKey === branch.branchKey,
                                    );
                                    return (
                                      <button
                                        key={branch.branchKey}
                                        type="button"
                                        role="checkbox"
                                        aria-checked={checked}
                                        onClick={() => togglePostTargetBranch(branch.branchKey)}
                                        className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition ${
                                          checked
                                            ? 'bg-gs-green-tint text-gs-text'
                                            : 'bg-gs-bg text-gs-text hover:bg-gs-field'
                                        }`}
                                      >
                                        <span
                                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                                            checked
                                              ? 'border-gs-green bg-gs-green text-white'
                                              : 'border-gs-border bg-gs-surface'
                                          }`}
                                          aria-hidden="true"
                                        >
                                          {checked && <Check className="h-3.5 w-3.5" />}
                                        </span>
                                        <span className="min-w-0 flex-1">
                                          <span className="block truncate text-[14px] font-semibold">
                                            {branch.branchLabel}
                                          </span>
                                          <span className="block truncate text-[12px] text-gs-muted">
                                            {branch.memberCount}{' '}
                                            {branch.memberCount === 1 ? 'relative' : 'relatives'}
                                          </span>
                                        </span>
                                      </button>
                                    );
                                  })}
                              </>
                            )}
                          </>
                        )}
                      </div>

                      <p className="text-[12px] text-gs-muted">
                        Each selected branch gets its own private copy visible only to people invited to that branch.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Tag Relatives (optional — single branch only to protect cross-branch privacy) */}
              {effectivePostTargetBranches.length > 1 ? (
                <p className="px-1 text-[12px] text-gs-muted">
                  Tagging relatives is available when posting to a single branch so tags never cross between separate branches.
                </p>
              ) : (
                effectivePostTargetBranches[0]?.branchKey === selectedBranch.branchKey &&
                (selectedBranch.taggableCandidates?.length || 0) > 0 && (
                  <div className="rounded-2xl border border-gs-border bg-gs-surface p-3.5 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setTagPickerOpen((v) => !v)}
                      aria-expanded={tagPickerOpen}
                      className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-[14px] font-semibold text-gs-text"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Tag className="h-4 w-4 text-gs-green shrink-0" aria-hidden="true" />
                        <span>
                          {selectedTags.length > 0
                            ? `Tagged relatives (${selectedTags.length}/5)`
                            : 'Tag relatives (optional)'}
                        </span>
                      </span>
                      <ChevronRight
                        className={`h-4 w-4 text-gs-muted transition-transform ${
                          tagPickerOpen ? 'rotate-90' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {tagPickerOpen && (
                      <div className="space-y-2.5 pt-1 border-t border-gs-border">
                        {taggableNow.length > 0 ? (
                          <div className="flex flex-wrap gap-2">
                            {taggableNow.map((candidate) => {
                              const selected = selectedTags.some((t) => t.key === candidate.key);
                              return (
                                <button
                                  key={candidate.key}
                                  type="button"
                                  onClick={() => toggleTagCandidate(candidate)}
                                  className={`min-h-11 inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition ${
                                    selected
                                      ? 'border-gs-green bg-gs-green text-white'
                                      : 'border-gs-border bg-gs-bg text-gs-text hover:bg-gs-field'
                                  }`}
                                >
                                  <span>{candidate.label}</span>
                                  {!candidate.isLiving && (
                                    <span className={selected ? 'text-white/80 text-[11px]' : 'text-gs-muted text-[11px]'}>
                                      (In memory)
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-[12px] text-gs-muted">
                            No joined or remembered relatives available to tag yet.
                          </p>
                        )}

                        {unjoinedLivingBlockedTags.length > 0 && (
                          <p className="text-[12px] text-gs-muted">
                            Living relatives who have not joined yet ({unjoinedLivingBlockedTags.length}) cannot be tagged until they join and consent.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )
              )}

              {/* Privacy note + Submit actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="inline-flex items-center gap-1.5 text-[12px] text-gs-muted">
                  <Lock className="h-3.5 w-3.5 text-gs-green shrink-0" aria-hidden="true" />
                  <span>
                    {effectivePostTargetBranches.length > 1
                      ? `Private copies in ${effectivePostTargetBranches.length} branches`
                      : `Private to ${effectivePostTargetBranches[0]?.branchLabel || selectedBranch.branchLabel}`}
                  </span>
                </span>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={posting}
                    onClick={closeComposerSheet}
                    className="min-h-11 rounded-full border border-gs-border bg-gs-surface px-4 py-2 text-[14px] font-semibold text-gs-text hover:bg-gs-field disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={posting || optimizingPhoto || isRecording || isOffline}
                    className="min-h-11 inline-flex items-center gap-2 rounded-full bg-gs-green px-6 py-2 text-[14px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {posting
                        ? postingProgressLabel || 'Posting...'
                        : effectivePostTargetBranches.length > 1
                          ? `Post to ${effectivePostTargetBranches.length} branches`
                          : 'Post update'}
                    </span>
                  </button>
                </div>
              </div>
                </form>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Full Family Events Sheet (opened by tapping Upcoming card or View all events) */}
      {eventsSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Family events"
          className="fixed inset-0 z-40 overflow-y-auto bg-gs-bg"
        >
          <Suspense
            fallback={
              <div className="mx-auto max-w-3xl px-4 py-12 text-center text-[13px] text-gs-muted">
                Loading family events...
              </div>
            }
          >
            <FamilyEventsView
              embedded
              initialBranchKey={selectedBranchKey || undefined}
              initialOpenCreate={eventsSheetInitialCreate}
              onEventsChanged={() => {
                if (selectedBranchKey) void loadWallContent(selectedBranchKey);
              }}
              onClose={() => {
                setEventsSheetOpen(false);
                setEventsSheetInitialCreate(false);
              }}
            />
          </Suspense>
        </div>
      )}

      {/* Full Family Stories & Prompts Page (opened by Browse family prompts or Prompts & options) */}
      {storiesSheetOpen && (
        <div
          aria-label="Family stories"
          className="fixed inset-0 z-40 flex flex-col bg-gs-bg"
        >
          {!storiesComposerActive && (
            <header className="shrink-0 border-b border-gs-border bg-gs-surface">
              <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-3 px-3 sm:px-4">
                <button
                  type="button"
                  onClick={() => {
                    const shouldReturnHome = storiesReturnToHome;
                    setStoriesSheetOpen(false);
                    setStoriesComposerActive(false);
                    setStoriesSheetPromptId(null);
                    setStoriesReturnToHome(false);
                    void loadStories();
                    if (shouldReturnHome) onReturnHome?.();
                  }}
                  aria-label={storiesReturnToHome ? 'Back to home' : 'Back to updates'}
                  className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-gs-text hover:bg-gs-field focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gs-green"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Back</span>
                </button>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[17px] font-bold text-gs-text leading-tight">
                    Family stories
                  </h2>
                  <p className="truncate text-[12px] text-gs-muted">
                    Prompts &amp; memories · Private by default
                  </p>
                </div>
              </div>
            </header>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-3xl px-4 py-4 pb-12">
              <Suspense
                fallback={
                  <div className="py-12 text-center text-[13px] text-gs-muted">
                    Loading family stories...
                  </div>
                }
              >
                <PersonMemoriesPanel
                  key={storiesSheetPromptId || 'default-stories-sheet'}
                  variant="page"
                  hideHeader
                  showPrompts
                  members={members}
                  selfDisplayName={
                    `${userFirstName} ${userLastName}`.trim() ||
                    userOverview?.user.displayName ||
                    'You'
                  }
                  initialOpenComposer={storiesSheetOpenComposer}
                  initialComposerKind={storiesSheetComposerKind}
                  initialPromptId={storiesSheetPromptId}
                  onComposerOpenChange={setStoriesComposerActive}
                  onComposerCancel={
                    storiesReturnToHome
                      ? () => {
                          setStoriesSheetOpen(false);
                          setStoriesComposerActive(false);
                          setStoriesSheetPromptId(null);
                          setStoriesReturnToHome(false);
                          void loadStories();
                          onReturnHome?.();
                        }
                      : undefined
                  }
                  onStoriesChanged={(next) => setStories(next)}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      {/* Full-size Media Viewer (Photos & Videos in Updates tab) */}
      {activeMediaViewer && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wall-media-viewer-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setActiveMediaViewer(null);
              setViewerPhotoZoomed(false);
            }
          }}
        >
          <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 text-white sm:px-6">
            <div className="min-w-0">
              <div id="wall-media-viewer-title" className="truncate text-[15px] font-bold text-white">
                {activeMediaViewer.authorName}
              </div>
              <div className="truncate text-[12px] text-white/75">{activeMediaViewer.subtitle}</div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {activeMediaViewer.mediaType === 'photo' && (
                <button
                  type="button"
                  onClick={() => setViewerPhotoZoomed((z) => !z)}
                  className="inline-flex min-h-11 items-center rounded-full border border-white/25 bg-white/10 px-3.5 text-[13px] font-semibold text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  {viewerPhotoZoomed ? 'Fit' : 'Zoom'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setActiveMediaViewer(null);
                  setViewerPhotoZoomed(false);
                }}
                aria-label="Close media viewer"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div
            className={
              viewerPhotoZoomed
                ? 'flex min-h-0 flex-1 overflow-auto p-3 sm:p-6'
                : 'flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3 sm:p-6'
            }
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setActiveMediaViewer(null);
                setViewerPhotoZoomed(false);
              }
            }}
          >
            {activeMediaViewer.mediaType === 'photo' ? (
              <img
                src={activeMediaViewer.url}
                alt={activeMediaViewer.title || `${activeMediaViewer.authorName} shared a photo`}
                onClick={() => setViewerPhotoZoomed((z) => !z)}
                className={
                  viewerPhotoZoomed
                    ? 'm-auto max-w-none cursor-zoom-out rounded-xl object-contain shadow-2xl'
                    : 'max-h-full max-w-full h-auto w-auto cursor-zoom-in rounded-xl object-contain shadow-2xl'
                }
              />
            ) : (
              <video
                controls
                autoPlay
                playsInline
                src={activeMediaViewer.url}
                className="max-h-full max-w-full h-auto w-auto rounded-xl bg-black object-contain shadow-2xl"
              />
            )}
          </div>

          {(activeMediaViewer.title || activeMediaViewer.body) && (
            <div className="max-h-[30vh] overflow-y-auto border-t border-white/10 bg-gs-surface px-4 py-3.5 text-gs-text sm:px-6">
              <div className="mx-auto max-w-3xl space-y-1.5">
                {activeMediaViewer.title && (
                  <h3 className="break-words text-[16px] font-bold text-gs-text">
                    {activeMediaViewer.title}
                  </h3>
                )}
                {activeMediaViewer.body && (
                  <p className="whitespace-pre-wrap break-words text-[14px] leading-relaxed text-gs-text">
                    {activeMediaViewer.body}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
