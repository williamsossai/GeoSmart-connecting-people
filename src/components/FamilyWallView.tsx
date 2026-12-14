import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Camera,
  CheckCircle2,
  Flag,
  Flame,
  GitBranch,
  HandHeart,
  Heart,
  Image as ImageIcon,
  Lock,
  MapPin,
  MessageSquare,
  Mic,
  PartyPopper,
  RefreshCw,
  Send,
  Shield,
  Square,
  Tag,
  Trash2,
  Type,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from './AuthContext.tsx';
import {
  addBranchWallCommentFs,
  createBranchWallPostFs,
  deleteBranchWallCommentFs,
  deleteBranchWallPhotoFallbackFs,
  getAccessibleWallBranchesFs,
  getBranchWallPhotoFallbackFs,
  listBranchWallEventsFs,
  listBranchWallPostsFs,
  removeBranchWallPostFs,
  reportBranchWallPostFs,
  saveBranchWallPhotoFallbackFs,
  setFamilyEventRsvpFs,
  toggleBranchWallReactionFs,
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
} from '../types.ts';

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

interface FamilyWallViewProps {
  headerAction?: React.ReactNode;
}

export const FamilyWallView: React.FC<FamilyWallViewProps> = ({ headerAction }) => {
  const { currentUser, idToken } = useAuth();
  const [branches, setBranches] = useState<AccessibleWallBranch[]>([]);
  const [selectedBranchKey, setSelectedBranchKey] = useState<string>('');
  const [posts, setPosts] = useState<BranchWallPost[]>([]);
  const [branchEvents, setBranchEvents] = useState<FamilyEventRecord[]>([]);
  const [filterTab, setFilterTab] = useState<BranchWallFilterTab>('all');

  const [loadingBranches, setLoadingBranches] = useState(true);
  const [loadingWall, setLoadingWall] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false,
  );

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<BranchWallPostType>('text');
  const [postBody, setPostBody] = useState('');
  const [selectedTags, setSelectedTags] = useState<BranchWallTaggableCandidate[]>([]);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);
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

  // Per-post interactive states
  const [busyReactionId, setBusyReactionId] = useState<string | null>(null);
  const [openCommentPostIds, setOpenCommentPostIds] = useState<Set<string>>(() => new Set());
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [busyCommentPostId, setBusyCommentPostId] = useState<string | null>(null);
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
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
    return () => {
      (Object.values(loadedMediaRef.current) as string[]).forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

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

  const loadBranches = useCallback(async () => {
    if (!currentUser?.uid) return;
    setLoadingBranches(true);
    setErrorMsg(null);
    try {
      const list = await getAccessibleWallBranchesFs(currentUser.uid);
      setBranches(list);
      setSelectedBranchKey((prev) => {
        if (prev && list.some((b) => b.branchKey === prev)) return prev;
        const preferred =
          list.find((b) => b.accessRole !== 'owner' && b.memberCount > 0) ||
          list.find((b) => b.memberCount > 0) ||
          list[0];
        return preferred?.branchKey || '';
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
  }, [loadBranches]);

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
        !loadingMediaIds[p.id],
    );
    if (toFetch.length === 0) return;

    const loadPostMedia = async (post: BranchWallPost) => {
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
  }, [posts, currentUser?.uid, selectedBranchKey, getFreshToken, loadingMediaIds]);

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
    if (!currentUser?.uid || !selectedBranch) return;
    setErrorMsg(null);
    setNotice(null);

    const cleanBody = postBody.trim();
    if (composerMode === 'text' && !cleanBody) {
      setErrorMsg('Write something before posting to this branch wall.');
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
      setErrorMsg('Connect to the internet to upload photos or voice notes to the branch wall.');
      return;
    }

    setPosting(true);
    let uploadedStoragePath = '';
    let usedFirestorePhotoFallback = false;
    try {
      const token = composerMode !== 'text' ? await getFreshToken() : '';
      let contentType = 'text/plain';
      let fileSize = 0;

      if (composerMode !== 'text' && selectedBlob) {
        const expectedMime =
          selectedContentType || (composerMode === 'photo' ? 'image/jpeg' : 'audio/webm');
        const uploadBody = await materializeBlobForUpload(selectedBlob, expectedMime);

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
          const compressed = await compressPhotoForFirestore(uploadBody);
          const fallbackSaved = await saveBranchWallPhotoFallbackFs(
            currentUser.uid,
            selectedBranch.branchKey,
            compressed,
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

      const taggedPeople: BranchWallTaggedPerson[] = selectedTags.map((t) => ({
        label: t.label,
        isLiving: t.isLiving,
        linkedUid: t.isLiving ? t.linkedUid : '',
        personNumericId: t.personNumericId,
        memberId: t.memberId,
      }));

      await createBranchWallPostFs(currentUser.uid, {
        branchKey: selectedBranch.branchKey,
        postType: composerMode,
        mediaType: composerMode === 'photo' ? 'photo' : composerMode === 'voice_note' ? 'audio' : 'none',
        contentType,
        fileSize,
        storagePath: uploadedStoragePath,
        body: cleanBody,
        taggedPeople,
      });

      setPostBody('');
      setSelectedTags([]);
      setTagPickerOpen(false);
      clearComposerMedia();
      setComposerMode('text');
      setComposerOpen(false);
      setNotice(`Posted to ${selectedBranch.branchLabel}.`);
      await loadWallContent(selectedBranch.branchKey);
    } catch (err) {
      if (uploadedStoragePath) {
        if (usedFirestorePhotoFallback) {
          await deleteBranchWallPhotoFallbackFs(
            selectedBranch.branchKey,
            uploadedStoragePath,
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
      setErrorMsg(
        isLikelyFetchNetworkOrRedirectError(err)
          ? formatMediaFetchError(err, 'Could not upload media to this branch wall.')
          : formatFirestoreUiError(err, 'Could not publish your post to this branch wall.'),
      );
    } finally {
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

  const counts = useMemo(() => {
    return {
      all: posts.length + branchEvents.length,
      posts: posts.filter((p) => p.postType === 'text').length,
      photos: posts.filter((p) => p.postType === 'photo').length,
      voice_notes: posts.filter((p) => p.postType === 'voice_note').length,
      events: branchEvents.length,
    };
  }, [posts, branchEvents]);

  const filteredPosts = useMemo(() => {
    switch (filterTab) {
      case 'posts':
        return posts.filter((p) => p.postType === 'text');
      case 'photos':
        return posts.filter((p) => p.postType === 'photo');
      case 'voice_notes':
        return posts.filter((p) => p.postType === 'voice_note');
      case 'events':
        return [];
      default:
        return posts;
    }
  }, [posts, filterTab]);

  const showEventsSection = filterTab === 'events' || (filterTab === 'all' && branchEvents.length > 0);
  const taggableNow = useMemo(
    () => (selectedBranch?.taggableCandidates || []).filter((c) => c.canTag),
    [selectedBranch],
  );
  const unjoinedLivingBlockedTags = useMemo(
    () => (selectedBranch?.taggableCandidates || []).filter((c) => !c.canTag),
    [selectedBranch],
  );

  const reportedPostsCount = useMemo(
    () =>
      selectedBranch?.accessRole === 'owner'
        ? posts.filter((p) => p.reports.length > 0).length
        : 0,
    [posts, selectedBranch?.accessRole],
  );

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 py-4 sm:py-8 space-y-4 sm:space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 sm:items-end">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-bold tracking-tight text-[#05224C]">
            Branch Family Wall
          </h1>
          <p className="hidden sm:block text-sm text-slate-600 mt-1">
            Share updates, photos, voice notes, and events within one single family branch at a time.
          </p>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {headerAction}
          <button
            type="button"
            aria-label="Refresh branch wall"
            onClick={() => selectedBranchKey && void loadWallContent(selectedBranchKey)}
            disabled={loadingWall || loadingBranches || !selectedBranchKey}
            className="inline-flex min-h-11 min-w-11 sm:min-h-10 sm:min-w-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-2.5 sm:px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loadingWall ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Notices */}
      {errorMsg && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Single-Branch Selector Card */}
      <section aria-label="Single family branch selector" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3">
        {loadingBranches ? (
          <div className="py-4 flex items-center gap-2 text-xs text-slate-500">
            <div className="h-4 w-4 rounded-full border-2 border-[#05224C] border-t-transparent animate-spin" />
            <span>Loading your family branches...</span>
          </div>
        ) : branches.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <GitBranch className="h-7 w-7 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-800">No single family branches available yet</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Add relatives to your tree or accept a branch invitation to open a private single-branch wall.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <label className="block flex-1 space-y-1.5">
                <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-600">
                  <GitBranch className="h-3.5 w-3.5 text-[#05224C]" />
                  <span>Single branch (whole tree not combined here)</span>
                </span>
                <select
                  aria-label="Choose a single family branch"
                  value={selectedBranchKey}
                  onChange={(e) => setSelectedBranchKey(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-[#05224C] focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                >
                  {branches.map((b) => (
                    <option key={b.branchKey} value={b.branchKey}>
                      {b.branchLabel} ({b.accessRole === 'owner' ? 'Your branch' : `Shared · ${b.accessRole}`})
                    </option>
                  ))}
                </select>
              </label>

              {selectedBranch && (
                <button
                  type="button"
                  onClick={() => setComposerOpen((open) => !open)}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#05224C] px-4 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#07306b]"
                >
                  {composerOpen ? <X className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
                  <span>{composerOpen ? 'Close post form' : 'Post to this branch'}</span>
                </button>
              )}
            </div>

            {selectedBranch && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                <span className="inline-flex items-center gap-1 font-semibold text-[#05224C]">
                  <Shield className="h-3.5 w-3.5 text-sky-700" />
                  <span>
                    Owner: {selectedBranch.accessRole === 'owner' ? 'You' : selectedBranch.branchOwnerName}
                  </span>
                </span>
                <span className="text-slate-300">·</span>
                <span>{selectedBranch.description}</span>
                {reportedPostsCount > 0 && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      <span>
                        {reportedPostsCount} reported {reportedPostsCount === 1 ? 'post' : 'posts'} for review
                      </span>
                    </span>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {/* Post Composer */}
      {selectedBranch && composerOpen && (
        <form
          onSubmit={handlePublishPost}
          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#05224C]">
                New post on {selectedBranch.branchLabel}
              </h2>
              <p className="text-[11px] text-slate-500">
                Share text, a photo, or a voice note. Video is not supported yet.
              </p>
            </div>
          </div>

          {/* Post Type Switcher (Text | Photo | Voice Note) */}
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setComposerMode('text');
                clearComposerMedia();
              }}
              className={`min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
                composerMode === 'text' ? 'bg-white text-[#05224C] shadow-xs' : 'text-slate-600'
              }`}
            >
              <Type className="h-4 w-4" />
              <span>Text</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerMode('photo');
                if (selectedContentType && !selectedContentType.startsWith('image/')) {
                  clearComposerMedia();
                }
              }}
              className={`min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
                composerMode === 'photo' ? 'bg-white text-[#05224C] shadow-xs' : 'text-slate-600'
              }`}
            >
              <Camera className="h-4 w-4" />
              <span>Photo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerMode('voice_note');
                if (selectedContentType && !selectedContentType.startsWith('audio/')) {
                  clearComposerMedia();
                }
              }}
              className={`min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
                composerMode === 'voice_note' ? 'bg-white text-[#05224C] shadow-xs' : 'text-slate-600'
              }`}
            >
              <Mic className="h-4 w-4" />
              <span>Voice note</span>
            </button>
          </div>

          {/* Photo Picker */}
          {composerMode === 'photo' && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-white border border-slate-300 px-4 py-2 text-xs font-semibold text-[#05224C] hover:bg-slate-50">
                  <ImageIcon className="h-4 w-4" />
                  <span>{optimizingPhoto ? 'Preparing photo...' : selectedBlob ? 'Change photo' : 'Choose or take photo'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoSelected}
                    className="sr-only"
                    disabled={optimizingPhoto || posting}
                  />
                </label>
                {selectedBlob && (
                  <button
                    type="button"
                    onClick={clearComposerMedia}
                    className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
              {previewObjectUrl && (
                <div className="space-y-1.5">
                  <img
                    src={previewObjectUrl}
                    alt="Selected branch wall photo preview"
                    className="max-h-64 w-auto rounded-xl border border-slate-200 object-contain bg-white"
                  />
                  <p className="text-[11px] text-slate-500">
                    {selectedFileName} · {formatCompactFileSize(selectedBlob?.size || 0)}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Voice Note Recorder / Uploader */}
          {composerMode === 'voice_note' && (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {!isRecording ? (
                  <button
                    type="button"
                    onClick={startVoiceRecording}
                    disabled={posting}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
                  >
                    <Mic className="h-4 w-4" />
                    <span>{selectedBlob ? 'Record new voice note' : 'Tap to record'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={stopVoiceRecording}
                    className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white animate-pulse"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    <span>Stop recording ({formatDurationSeconds(recordingSeconds)})</span>
                  </button>
                )}

                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-[#05224C] hover:bg-slate-50">
                  <Upload className="h-4 w-4" />
                  <span>Upload audio file</span>
                  <input
                    type="file"
                    accept="audio/mpeg,audio/mp4,audio/ogg,audio/aac,audio/wav,audio/webm,audio/*"
                    onChange={handleAudioFileSelected}
                    className="sr-only"
                    disabled={isRecording || posting}
                  />
                </label>

                {selectedBlob && !isRecording && (
                  <button
                    type="button"
                    onClick={clearComposerMedia}
                    className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {recorderError && (
                <p className="text-xs text-red-700">{recorderError}</p>
              )}

              {previewObjectUrl && !isRecording && (
                <div className="space-y-1.5">
                  <audio controls src={previewObjectUrl} className="w-full" />
                  <p className="text-[11px] text-slate-500">
                    {selectedFileName} · {formatCompactFileSize(selectedBlob?.size || 0)}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Message / Caption */}
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-700">
              {composerMode === 'text' ? 'Message' : 'Caption or note (optional)'}
            </span>
            <textarea
              rows={3}
              maxLength={4000}
              value={postBody}
              onChange={(e) => setPostBody(e.target.value)}
              placeholder={
                composerMode === 'text'
                  ? 'Share a family update, blessing, or memory with this branch...'
                  : 'Add a short note about this photo or voice recording...'
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#05224C]"
            />
          </label>

          {/* Tag Relatives Control */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setTagPickerOpen((v) => !v)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Tag className="h-3.5 w-3.5 text-[#05224C]" />
                <span>
                  {selectedTags.length > 0
                    ? `Tagged (${selectedTags.length}/5)`
                    : 'Tag relatives in this branch'}
                </span>
              </button>
              <span className="text-[11px] text-slate-500">
                Only joined relatives or deceased ancestors can be tagged.
              </span>
            </div>

            {selectedTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedTags.map((tag) => (
                  <span
                    key={tag.key}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-[#05224C]"
                  >
                    <span>{tag.label}</span>
                    <button
                      type="button"
                      onClick={() => toggleTagCandidate(tag)}
                      aria-label={`Remove tag ${tag.label}`}
                      className="rounded p-0.5 hover:bg-sky-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {tagPickerOpen && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Can be tagged (joined accounts &amp; in memory)
                  </p>
                  {taggableNow.length === 0 ? (
                    <p className="text-xs text-slate-500">No taggable people in this branch yet.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {taggableNow.map((candidate) => {
                        const checked = selectedTags.some((t) => t.key === candidate.key);
                        return (
                          <button
                            key={candidate.key}
                            type="button"
                            onClick={() => toggleTagCandidate(candidate)}
                            disabled={!checked && selectedTags.length >= 5}
                            className={`min-h-10 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                              checked
                                ? 'border-[#05224C] bg-[#05224C] text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50'
                            }`}
                          >
                            {candidate.label} · {candidate.relationshipLabel}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {unjoinedLivingBlockedTags.length > 0 && (
                  <div className="border-t border-slate-200 pt-2.5 space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                      <Lock className="h-3 w-3 shrink-0" />
                      <span>Cannot be tagged (living relatives who have not joined GeoSmart)</span>
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {unjoinedLivingBlockedTags.map((candidate) => (
                        <button
                          key={candidate.key}
                          type="button"
                          disabled
                          title={candidate.disabledReason}
                          className="min-h-9 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs text-slate-400 cursor-not-allowed"
                        >
                          <Lock className="h-3 w-3 shrink-0" />
                          <span>{candidate.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setComposerOpen(false);
                clearComposerMedia();
              }}
              disabled={posting}
              className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={posting || optimizingPhoto || isRecording}
              className="min-h-11 inline-flex items-center gap-1.5 rounded-xl bg-[#05224C] px-5 py-2 text-xs font-semibold text-white hover:bg-[#07306b] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{posting ? 'Posting...' : 'Post to branch wall'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar: All | Posts | Photos | Voice notes | Events */}
      {selectedBranch && (
        <div
          role="tablist"
          aria-label="Filter family wall items"
          className="flex items-stretch gap-1 sm:gap-3 overflow-x-auto border-b border-slate-200"
        >
          {(
            [
              { id: 'all', label: 'All', count: counts.all },
              { id: 'posts', label: 'Posts', count: counts.posts },
              { id: 'photos', label: 'Photos', count: counts.photos },
              { id: 'voice_notes', label: 'Voice', count: counts.voice_notes },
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
                className={`min-h-11 shrink-0 inline-flex items-center gap-1.5 border-b-2 px-2.5 sm:px-3 text-xs whitespace-nowrap transition ${
                  active
                    ? 'border-[#05224C] font-semibold text-[#05224C]'
                    : 'border-transparent font-medium text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                <span className="tabular-nums text-[11px] text-slate-400">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Feed Content */}
      {selectedBranch && (
        <div className="space-y-4">
          {loadingWall ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
              <div className="h-7 w-7 rounded-full border-2 border-[#05224C] border-t-transparent animate-spin mx-auto" />
              <p className="text-xs text-slate-500">Loading {selectedBranch.branchLabel}...</p>
            </div>
          ) : (
            <>
              {/* Events Section for this single branch */}
              {showEventsSection && (
                <section aria-label="Branch events" className="space-y-3">
                  {filterTab === 'all' && (
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
                      Branch Events ({branchEvents.length})
                    </h2>
                  )}
                  {branchEvents.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
                      <CalendarDays className="h-7 w-7 text-slate-400 mx-auto" />
                      <p className="text-sm font-semibold text-slate-800">
                        No events scheduled for {selectedBranch.branchLabel} yet
                      </p>
                      <p className="text-xs text-slate-500">
                        Create branch events in Family Events and select this single branch so members can RSVP here.
                      </p>
                    </div>
                  ) : (
                    branchEvents.map((ev) => {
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
                          className="rounded-2xl border border-sky-200 bg-sky-50/40 p-4 sm:p-5 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-sky-900">
                                <span className="inline-flex items-center gap-1">
                                  <CalendarDays className="h-3.5 w-3.5" />
                                  <span>{formatFriendlyDateYmd(ev.date) || ev.date}</span>
                                </span>
                                <span className="text-slate-300">·</span>
                                <span>{formatFamilyEventTypeLabel(ev.eventType)}</span>
                              </div>
                              <h3 className="text-base font-bold text-[#05224C]">{ev.title}</h3>
                              <p className="text-xs text-slate-600">
                                Hosted by {ev.creatorName}
                                {ev.place ? ` · ${ev.place}` : ''}
                              </p>
                            </div>
                          </div>

                          {ev.description && (
                            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">
                              {ev.description}
                            </p>
                          )}

                          {ev.place && (
                            <p className="text-xs text-slate-600 flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                              <span>{ev.place}</span>
                            </p>
                          )}

                          {ev.canRsvp && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              {rsvpOptions.map((opt) => {
                                const selected = ev.myRsvp === opt.status;
                                const busy = busyRsvpEventKey === `${ev.id}:${opt.status}`;
                                return (
                                  <button
                                    key={opt.status}
                                    type="button"
                                    disabled={Boolean(busyRsvpEventKey)}
                                    onClick={() => handleEventRsvp(ev, opt.status)}
                                    className={`min-h-10 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                                      selected
                                        ? 'border-[#05224C] bg-[#05224C] text-white'
                                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    {busy ? 'Saving...' : opt.label}
                                  </button>
                                );
                              })}
                              <span className="text-[11px] text-slate-500 tabular-nums ml-auto">
                                {ev.counts.going} going · {ev.counts.maybe} maybe
                              </span>
                            </div>
                          )}
                        </article>
                      );
                    })
                  )}
                </section>
              )}

              {/* Wall Posts Section */}
              {filterTab !== 'events' && (
                <>
                  {filteredPosts.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 sm:p-10 text-center space-y-3">
                      <Users className="h-8 w-8 text-slate-400 mx-auto" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-slate-800">
                          {filterTab === 'all'
                            ? `Nothing posted on ${selectedBranch.branchLabel} yet`
                            : `No ${
                                filterTab === 'posts'
                                  ? 'text posts'
                                  : filterTab === 'photos'
                                    ? 'photos'
                                    : 'voice notes'
                              } in this branch yet`}
                        </p>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          Only relatives with access to this single branch can post text, photos, or voice notes here.
                        </p>
                      </div>
                      {!composerOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            if (filterTab === 'photos') setComposerMode('photo');
                            else if (filterTab === 'voice_notes') setComposerMode('voice_note');
                            else setComposerMode('text');
                            setComposerOpen(true);
                          }}
                          className="min-h-11 inline-flex items-center gap-2 rounded-xl bg-[#05224C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#07306b]"
                        >
                          <MessageSquare className="h-4 w-4" />
                          <span>Share the first post</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredPosts.map((post) => {
                      const mediaUrl = loadedMediaMap[post.id];
                      const commentsExpanded = openCommentPostIds.has(post.id) || post.comments.length > 0;
                      const isReportingThis = reportingPostId === post.id;
                      const isConfirmingDelete = confirmDeletePostId === post.id;
                      const isOwner = selectedBranch.accessRole === 'owner';

                      return (
                        <article
                          key={post.id}
                          className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-3.5"
                        >
                          {/* Owner moderation alert if post was reported */}
                          {isOwner && post.reports.length > 0 && (
                            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                                  <span>
                                    Reported by {post.reports.length}{' '}
                                    {post.reports.length === 1 ? 'member' : 'members'}
                                  </span>
                                </p>
                              </div>
                              <ul className="space-y-1 text-xs text-amber-900">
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

                          {/* Header */}
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-slate-900 truncate">
                                  {post.authorName}
                                </span>
                                <span className="text-[11px] font-medium text-slate-500">
                                  {formatRelativeTime(post.createdAt)}
                                </span>
                                <span className="text-[11px] font-semibold text-sky-800">
                                  {post.postType === 'photo'
                                    ? 'Photo'
                                    : post.postType === 'voice_note'
                                      ? 'Voice note'
                                      : 'Post'}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {post.authorUid !== currentUser?.uid && (
                                post.myReport ? (
                                  <span className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900">
                                    <Flag className="h-3 w-3" />
                                    <span>Reported</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReportingPostId(isReportingThis ? null : post.id);
                                      setReportReason('privacy_concern');
                                      setReportDetails('');
                                    }}
                                    className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                                  >
                                    <Flag className="h-3.5 w-3.5" />
                                    <span>Report</span>
                                  </button>
                                )
                              )}

                              {post.canDelete && !isConfirmingDelete && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePostId(post.id)}
                                  className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  <span>{isOwner && post.authorUid !== currentUser?.uid ? 'Remove' : 'Delete'}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Confirm Delete Bar */}
                          {isConfirmingDelete && (
                            <div className="rounded-xl border border-red-200 bg-red-50 p-3 flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-red-900">
                                {isOwner && post.authorUid !== currentUser?.uid
                                  ? 'Remove this post from your branch wall? Comments, reactions, and media will be deleted.'
                                  : 'Delete this post permanently?'}
                              </p>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePostId(null)}
                                  disabled={deletingPostId === post.id}
                                  className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleConfirmRemovePost(post)}
                                  disabled={deletingPostId === post.id}
                                  className="min-h-10 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                                >
                                  {deletingPostId === post.id ? 'Removing...' : 'Confirm remove'}
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Inline Report Form */}
                          {isReportingThis && (
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                              <p className="text-xs font-bold text-slate-900">
                                Report this post to {isOwner ? 'moderation review' : selectedBranch.branchOwnerName}
                              </p>
                              <label className="block space-y-1">
                                <span className="text-[11px] font-semibold text-slate-700">Reason</span>
                                <select
                                  value={reportReason}
                                  onChange={(e) => setReportReason(e.target.value as BranchWallReportReason)}
                                  className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800"
                                >
                                  {REPORT_REASONS.map((r) => (
                                    <option key={r.value} value={r.value}>
                                      {r.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="block space-y-1">
                                <span className="text-[11px] font-semibold text-slate-700">Details (optional)</span>
                                <textarea
                                  rows={2}
                                  maxLength={600}
                                  value={reportDetails}
                                  onChange={(e) => setReportDetails(e.target.value)}
                                  placeholder="Explain briefly why this should be reviewed..."
                                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
                                />
                              </label>
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setReportingPostId(null)}
                                  disabled={submittingReport}
                                  className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSubmitReport(post)}
                                  disabled={submittingReport}
                                  className="min-h-10 rounded-lg bg-[#05224C] px-3.5 text-xs font-semibold text-white hover:bg-[#07306b] disabled:opacity-50"
                                >
                                  {submittingReport ? 'Sending...' : 'Submit report'}
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Post Body */}
                          {post.body && (
                            <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                              {post.body}
                            </p>
                          )}

                          {/* Photo / Voice Note Media */}
                          {post.mediaType === 'photo' && (
                            <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                              {mediaUrl ? (
                                <img
                                  src={mediaUrl}
                                  alt={post.body ? `Photo shared by ${post.authorName}` : `Family branch photo by ${post.authorName}`}
                                  className="max-h-96 w-full object-contain bg-slate-100"
                                />
                              ) : (
                                <div className="py-10 text-center text-xs text-slate-500">
                                  {loadingMediaIds[post.id] ? 'Loading photo...' : 'Photo unavailable right now.'}
                                </div>
                              )}
                            </div>
                          )}

                          {post.mediaType === 'audio' && (
                            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                              {mediaUrl ? (
                                <audio controls src={mediaUrl} className="w-full" />
                              ) : (
                                <p className="text-xs text-slate-500 py-2">
                                  {loadingMediaIds[post.id] ? 'Loading voice note...' : 'Voice note unavailable right now.'}
                                </p>
                              )}
                              <p className="text-[11px] text-slate-500">
                                Voice note · {formatCompactFileSize(post.fileSize)}
                              </p>
                            </div>
                          )}

                          {/* Tagged Joined / Deceased Relatives */}
                          {post.taggedPeople.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-slate-500">With:</span>
                              {post.taggedPeople.map((tp, idx) => (
                                <span
                                  key={`${post.id}-tag-${idx}`}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700"
                                >
                                  <span>{tp.label}</span>
                                  {!tp.isLiving && (
                                    <span className="text-[10px] text-slate-500">(In memory)</span>
                                  )}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Reactions Bar */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100">
                            {REACTION_OPTIONS.map(({ type, label, Icon }) => {
                              const count = post.reactionCounts[type] || 0;
                              const active = post.myReaction === type;
                              return (
                                <button
                                  key={type}
                                  type="button"
                                  disabled={busyReactionId === post.id}
                                  onClick={() => handleToggleReaction(post, type)}
                                  className={`min-h-10 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                                    active
                                      ? 'border-[#05224C] bg-[#05224C] text-white'
                                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <Icon className="h-3.5 w-3.5" />
                                  <span>{label}</span>
                                  {count > 0 && (
                                    <span className={`tabular-nums ${active ? 'text-sky-200' : 'text-slate-500'}`}>
                                      {count}
                                    </span>
                                  )}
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
                              className="ml-auto min-h-10 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              <span className="tabular-nums">
                                {post.comments.length}{' '}
                                {post.comments.length === 1 ? 'comment' : 'comments'}
                              </span>
                            </button>
                          </div>

                          {/* Comments & Reply Box */}
                          {commentsExpanded && (
                            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                              {post.comments.length > 0 && (
                                <ul className="space-y-2">
                                  {post.comments.map((comment) => (
                                    <li
                                      key={comment.id}
                                      className="rounded-lg bg-white border border-slate-200/80 px-3 py-2 flex items-start justify-between gap-2"
                                    >
                                      <div className="min-w-0 space-y-0.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="text-xs font-bold text-slate-900">
                                            {comment.authorName}
                                          </span>
                                          <span className="text-[11px] text-slate-400">
                                            {formatRelativeTime(comment.createdAt)}
                                          </span>
                                        </div>
                                        <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
                                          {comment.body}
                                        </p>
                                      </div>
                                      {comment.canDelete && (
                                        <button
                                          type="button"
                                          aria-label="Delete comment"
                                          onClick={() => handleDeleteComment(post, comment.id)}
                                          className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 shrink-0"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}

                              <div className="flex items-center gap-2">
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
                                  className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#05224C]"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    busyCommentPostId === post.id ||
                                    !(commentDrafts[post.id] || '').trim()
                                  }
                                  onClick={() => handleAddComment(post)}
                                  className="min-h-11 inline-flex items-center gap-1 rounded-xl bg-[#05224C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#07306b] disabled:opacity-50 shrink-0"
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
            </>
          )}
        </div>
      )}

      {/* Privacy Protections Explanation */}
      <footer className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-1">
        <p className="font-bold text-[#05224C]">How your branch wall protects privacy</p>
        <p>
          • <strong>Single branch only:</strong> Each wall belongs to one branch so stories and photos do not mix across your whole tree.
        </p>
        <p>
          • <strong>Tagging &amp; media rules:</strong> Living relatives who have not joined GeoSmart cannot be tagged, and videos are not supported yet.
        </p>
        <p>
          • <strong>Blocking &amp; moderation:</strong> Blocked relatives never see each other&apos;s posts, comments, or reactions; anyone can report a post, and the branch owner can remove posts.
        </p>
      </footer>
    </div>
  );
};
