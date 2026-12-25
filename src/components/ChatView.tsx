import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  MoreVertical,
  Plus,
  Send,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import {
  ChatPhotoAttachment,
  ConversationAvatar,
  formatDateMarker,
  formatMessageTime,
  getDateDayKey,
} from './MessagingShared.tsx';
import { ZoomablePhotoStage } from './ZoomablePhotoStage.tsx';
import {
  buildCommunityConvId,
  buildDirectConvId,
  buildFamilyConvId,
  formatConnectionLabelDisplay,
  getConversationOnceFs,
  markConversationReadFs,
  sendChatMessageFs,
  setConversationMutedFs,
  subscribeConversationMessagesFs,
  subscribeSingleConversationFs,
  uploadMessageMediaApi,
} from '../lib/messaging-repo.ts';
import { getMyConnectionLabelFs } from '../lib/firestore-repo.ts';
import type {
  ChatMessageRecord,
  ConversationKind,
  ConversationRecord,
  ConversationStateRecord,
  LiveGroupChatTarget,
  OpenChatTarget,
} from '../types.ts';
import type { PersonProfileTarget } from './PersonProfileView.tsx';

interface ChatViewProps {
  myUid: string;
  myDisplayName: string;
  myAvatarUrl?: string;
  target: OpenChatTarget;
  initialConversation: ConversationRecord | null;
  conversationState?: ConversationStateRecord;
  liveGroupTargets: LiveGroupChatTarget[];
  avatarByUid: Record<string, string>;
  onBack: () => void;
  onOpenPerson?: (target: PersonProfileTarget) => void;
  onOpenFamilyGroupDetails?: (familyGroupId: string) => void;
}

function resolveConvMeta(
  target: OpenChatTarget,
  myUid: string,
  conv: ConversationRecord | null,
  liveGroupTargets: LiveGroupChatTarget[],
): {
  convId: string;
  kind: ConversationKind;
  name: string;
  photoUrl: string;
  memberUids: string[];
  otherUid: string;
  defaultSubtitle: string;
} {
  if (target.kind === 'direct') {
    const convId = buildDirectConvId(myUid, target.uid);
    const otherName =
      conv?.participantNames[target.uid] || target.displayName || 'Conversation';
    return {
      convId,
      kind: 'direct',
      name: otherName,
      photoUrl: target.avatarUrl || conv?.photoUrl || '',
      memberUids: [myUid, target.uid].sort(),
      otherUid: target.uid,
      defaultSubtitle: target.subtitle || '',
    };
  }
  if (target.kind === 'community') {
    const convId = buildCommunityConvId(target.communityId);
    return {
      convId,
      kind: 'community',
      name: conv?.name || target.name || 'Community chat',
      photoUrl: conv?.photoUrl || '',
      memberUids: [],
      otherUid: '',
      defaultSubtitle: 'Community group chat',
    };
  }
  if (target.kind === 'family') {
    const convId = buildFamilyConvId(target.familyGroupId);
    const liveTarget = liveGroupTargets.find((t) => t.convId === convId);
    const memberSummary = formatMemberListSummary(liveTarget?.memberNames || [], '');
    return {
      convId,
      kind: 'family',
      name: conv?.name || target.name || 'Family group',
      photoUrl: conv?.photoUrl || '',
      memberUids: [],
      otherUid: '',
      defaultSubtitle: memberSummary || 'Family group chat',
    };
  }

  // target.kind === 'conversation'
  const convId = target.convId;
  const kind: ConversationKind =
    conv?.kind ||
    (convId.startsWith('comm__')
      ? 'community'
      : convId.startsWith('fam__')
        ? 'family'
        : convId.startsWith('dm__')
          ? 'direct'
          : 'group');

  if (kind === 'direct') {
    const parts = convId.split('__');
    const otherUid =
      conv?.memberUids.find((u) => u !== myUid) ||
      (parts.length === 3 ? (parts[1] === myUid ? parts[2] : parts[1]) : '');
    const otherName = conv?.participantNames[otherUid] || conv?.name || 'Conversation';
    return {
      convId,
      kind: 'direct',
      name: otherName,
      photoUrl: conv?.photoUrl || '',
      memberUids: conv?.memberUids || (otherUid ? [myUid, otherUid].sort() : []),
      otherUid,
      defaultSubtitle: '',
    };
  }

  const liveTarget = liveGroupTargets.find((t) => t.convId === convId);
  const participantList = conv
    ? Object.entries(conv.participantNames)
        .filter(([uid]) => uid !== myUid)
        .map(([, n]) => n)
    : liveTarget?.memberNames || [];

  return {
    convId,
    kind,
    name: conv?.name || liveTarget?.name || (kind === 'community' ? 'Community chat' : 'Group chat'),
    photoUrl: conv?.photoUrl || '',
    memberUids: conv?.memberUids || [],
    otherUid: '',
    defaultSubtitle:
      formatMemberListSummary(participantList, 'You') ||
      (kind === 'community' ? 'Community group chat' : 'Group chat'),
  };
}

function formatMemberListSummary(names: string[], selfLabel: string): string {
  const firstNames = names
    .map((n) => n.trim().split(/\s+/)[0])
    .filter(Boolean);
  if (firstNames.length === 0) return '';
  if (firstNames.length <= 3) {
    return selfLabel ? `${firstNames.join(', ')}, ${selfLabel}` : firstNames.join(', ');
  }
  const shown = firstNames.slice(0, 3).join(', ');
  const rest = firstNames.length - 3;
  return `${shown} and ${rest} ${rest === 1 ? 'other' : 'others'}`;
}

export const ChatView: React.FC<ChatViewProps> = ({
  myUid,
  myDisplayName,
  myAvatarUrl = '',
  target,
  initialConversation,
  conversationState,
  liveGroupTargets,
  avatarByUid,
  onBack,
  onOpenPerson,
  onOpenFamilyGroupDetails,
}) => {
  const [liveConv, setLiveConv] = useState<ConversationRecord | null>(initialConversation);
  const [convDocResolved, setConvDocResolved] = useState<boolean>(Boolean(initialConversation));
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [text, setText] = useState('');
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [pendingPhotoPreview, setPendingPhotoPreview] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [resolvedDirectLabel, setResolvedDirectLabel] = useState<string>('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastMarkedCountRef = useRef<number>(-1);
  const initialConvRef = useRef<ConversationRecord | null>(initialConversation);
  initialConvRef.current = initialConversation;

  const meta = useMemo(
    () => resolveConvMeta(target, myUid, liveConv, liveGroupTargets),
    [target, myUid, liveConv, liveGroupTargets],
  );

  const isGroup = meta.kind !== 'direct';
  const isMuted = Boolean(conversationState?.muted);
  const displayAvatarUrl =
    meta.kind === 'direct'
      ? avatarByUid[meta.otherUid] || meta.photoUrl
      : meta.photoUrl;

  const hasConversationDoc = Boolean(liveConv);

  // If the parent list receives the conversation doc before our single-doc listener emits it, adopt it.
  useEffect(() => {
    if (initialConversation && initialConversation.id === meta.convId && !liveConv) {
      setLiveConv(initialConversation);
      setConvDocResolved(true);
    }
  }, [initialConversation, meta.convId, liveConv]);

  // Subscribe to conversation doc in real time (re-subscribe only when convId changes)
  useEffect(() => {
    const seed = initialConvRef.current?.id === meta.convId ? initialConvRef.current : null;
    setLiveConv(seed);
    setConvDocResolved(Boolean(seed));
    const unsub = subscribeSingleConversationFs(
      meta.convId,
      (docVal) => {
        if (docVal) {
          setLiveConv(docVal);
        }
        setConvDocResolved(true);
      },
      () => {
        setConvDocResolved(true);
      },
    );
    return () => unsub();
  }, [meta.convId]);

  // Subscribe to messages in real time ONLY once the parent conversation doc exists in Firestore.
  // Before the first message is sent, conversations/{convId} does not exist yet, so subscribing
  // prematurely would be rejected by Firestore rules and permanently terminate the listener.
  useEffect(() => {
    if (!hasConversationDoc) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }
    setLoadingMessages(true);
    const unsub = subscribeConversationMessagesFs(
      meta.convId,
      (items) => {
        setMessages(items);
        setLoadingMessages(false);
      },
      () => {
        setLoadingMessages(false);
      },
    );
    return () => unsub();
  }, [meta.convId, hasConversationDoc]);

  // Resolve private label for direct chat header if not already provided
  useEffect(() => {
    if (meta.kind !== 'direct' || !meta.otherUid) {
      setResolvedDirectLabel('');
      return;
    }
    if (meta.defaultSubtitle) {
      setResolvedDirectLabel(meta.defaultSubtitle);
      return;
    }
    let cancelled = false;
    getMyConnectionLabelFs(myUid, meta.otherUid)
      .then((label) => {
        if (!cancelled && label) {
          setResolvedDirectLabel(formatConnectionLabelDisplay(label));
        }
      })
      .catch(() => {
        // Optional label
      });
    return () => {
      cancelled = true;
    };
  }, [meta.kind, meta.otherUid, meta.defaultSubtitle, myUid]);

  // Mark conversation read whenever message count updates while chat is open
  useEffect(() => {
    const count = liveConv?.messageCount ?? 0;
    if (count <= 0) return;
    if (lastMarkedCountRef.current === count) return;
    if ((conversationState?.lastReadCount ?? 0) >= count) {
      lastMarkedCountRef.current = count;
      return;
    }
    lastMarkedCountRef.current = count;
    void markConversationReadFs(myUid, meta.convId, count, isMuted);
  }, [liveConv?.messageCount, conversationState?.lastReadCount, myUid, meta.convId, isMuted]);

  // Scroll to newest message smoothly
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: messages.length <= 1 ? 'auto' : 'smooth' });
  }, [messages.length]);

  // Close overflow menu on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    const handlePointer = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    return () => {
      if (pendingPhotoPreview) URL.revokeObjectURL(pendingPhotoPreview);
    };
  }, [pendingPhotoPreview]);

  const handleAttachPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please choose a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Photo must be 5 MB or smaller.');
      return;
    }
    setErrorMsg(null);
    if (pendingPhotoPreview) URL.revokeObjectURL(pendingPhotoPreview);
    setPendingPhoto(file);
    setPendingPhotoPreview(URL.createObjectURL(file));
  };

  const clearPendingPhoto = () => {
    if (pendingPhotoPreview) URL.revokeObjectURL(pendingPhotoPreview);
    setPendingPhoto(null);
    setPendingPhotoPreview(null);
  };

  const handleToggleMute = async () => {
    setMenuOpen(false);
    try {
      await setConversationMutedFs(
        myUid,
        meta.convId,
        !isMuted,
        liveConv?.messageCount ?? conversationState?.lastReadCount ?? 0,
      );
    } catch {
      setErrorMsg('Could not update notification settings right now.');
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const trimmed = text.trim();
    if (!trimmed && !pendingPhoto) return;

    setSending(true);
    setErrorMsg(null);
    try {
      let attachmentUrl = '';
      let attachmentType: '' | 'photo' = '';
      if (pendingPhoto) {
        attachmentUrl = await uploadMessageMediaApi(meta.convId, pendingPhoto, 'photo');
        attachmentType = 'photo';
      }

      const participantNames: Record<string, string> = {
        ...(liveConv?.participantNames || {}),
        [myUid]: myDisplayName || 'You',
      };
      if (meta.kind === 'direct' && meta.otherUid) {
        participantNames[meta.otherUid] = meta.name;
      }

      await sendChatMessageFs({
        convId: meta.convId,
        kind: meta.kind,
        name: meta.kind === 'direct' ? '' : meta.name,
        photoUrl: meta.kind === 'direct' ? '' : meta.photoUrl,
        memberUids: meta.memberUids,
        participantNames,
        existingConv: liveConv,
        text: trimmed,
        attachmentUrl,
        attachmentType,
        myDisplayName: myDisplayName || 'Member',
        myAvatarUrl,
        currentMuted: isMuted,
        contextCommunityId: target.kind === 'direct' ? target.contextCommunityId : undefined,
      });

      setText('');
      clearPendingPhoto();

      // Ensure liveConv flips to non-null immediately after the very first message creates the
      // conversation doc, even if the single-doc snapshot arrives slightly later.
      if (!liveConv) {
        const createdConv = await getConversationOnceFs(meta.convId);
        if (createdConv) {
          setLiveConv(createdConv);
          setConvDocResolved(true);
        }
      }
    } catch (err) {
      console.error('Could not send message:', err);
      setErrorMsg('We could not send your message. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const headerSubtitle =
    meta.kind === 'direct' ? resolvedDirectLabel : meta.defaultSubtitle;

  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-gs-bg">
      {/* Chat Header (replaces global Navigation header) */}
      <header className="shrink-0 border-b border-gs-border bg-gs-surface">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center gap-2 px-2 sm:px-4">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to messages"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gs-text transition-colors hover:bg-gs-field"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={meta.kind !== 'direct' || !meta.otherUid || !onOpenPerson}
            onClick={() => {
              if (meta.kind === 'direct' && meta.otherUid && onOpenPerson) {
                onOpenPerson({
                  uid: meta.otherUid,
                  displayName: meta.name,
                  avatarUrl: displayAvatarUrl,
                });
              }
            }}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-xl py-1 text-left disabled:cursor-default"
          >
            <ConversationAvatar
              name={meta.name}
              photoUrl={displayAvatarUrl}
              isGroup={isGroup}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] font-semibold leading-tight text-gs-text">
                {meta.name}
              </div>
              {headerSubtitle && (
                <div className="mt-0.5 truncate text-[12px] text-gs-muted">
                  {headerSubtitle}
                </div>
              )}
            </div>
          </button>

          {/* More menu */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Conversation options"
              aria-expanded={menuOpen}
              className="flex h-11 w-11 items-center justify-center rounded-xl text-gs-text transition-colors hover:bg-gs-field"
            >
              <MoreVertical className="h-5 w-5" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-12 z-40 w-52 overflow-hidden rounded-xl border border-gs-border bg-gs-surface py-1 shadow-md"
              >
                {meta.kind === 'direct' && meta.otherUid && onOpenPerson && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenPerson({
                        uid: meta.otherUid,
                        displayName: meta.name,
                        avatarUrl: displayAvatarUrl,
                      });
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-4 text-left text-[14px] text-gs-text hover:bg-gs-field"
                  >
                    <UserIcon className="h-4 w-4 text-gs-muted" />
                    <span>View profile</span>
                  </button>
                )}
                {meta.kind === 'family' && onOpenFamilyGroupDetails && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      const groupId =
                        target.kind === 'family'
                          ? target.familyGroupId
                          : meta.convId.replace(/^fam__/, '');
                      if (groupId) onOpenFamilyGroupDetails(groupId);
                    }}
                    className="flex min-h-[44px] w-full items-center gap-2.5 px-4 text-left text-[14px] text-gs-text hover:bg-gs-field"
                  >
                    <Users className="h-4 w-4 text-gs-muted" />
                    <span>Group details &amp; posts</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={handleToggleMute}
                  className="flex min-h-[44px] w-full items-center gap-2.5 px-4 text-left text-[14px] text-gs-text hover:bg-gs-field"
                >
                  {isMuted ? (
                    <>
                      <Bell className="h-4 w-4 text-gs-muted" />
                      <span>Unmute notifications</span>
                    </>
                  ) : (
                    <>
                      <BellOff className="h-4 w-4 text-gs-muted" />
                      <span>Mute notifications</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Message list */}
      <main className="flex-1 overflow-y-auto px-3 py-4 sm:px-4">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
          {loadingMessages || (!hasConversationDoc && !convDocResolved) ? (
            <div className="py-10 text-center text-[14px] text-gs-muted">
              Loading messages...
            </div>
          ) : messages.length === 0 ? (
            <div className="py-10 text-center text-[14px] text-gs-muted">
              No messages yet. Write a message below to start the conversation.
            </div>
          ) : (
            messages.map((msg, idx) => {
              const prevMsg = idx > 0 ? messages[idx - 1] : null;
              const showDateMarker =
                !prevMsg || getDateDayKey(prevMsg.createdAtMs) !== getDateDayKey(msg.createdAtMs);
              const isMine = msg.senderUid === myUid;
              const showGroupSenderHeader =
                isGroup &&
                !isMine &&
                (showDateMarker || !prevMsg || prevMsg.senderUid !== msg.senderUid);
              const senderAvatar =
                avatarByUid[msg.senderUid] || msg.senderAvatarUrl || '';

              return (
                <React.Fragment key={msg.id}>
                  {showDateMarker && (
                    <div className="my-2 flex justify-center">
                      <span className="rounded-full bg-gs-field px-3 py-1 text-[12px] font-medium text-gs-muted">
                        {formatDateMarker(msg.createdAtMs)}
                      </span>
                    </div>
                  )}

                  {isMine ? (
                    <div className="flex justify-end">
                      <div className="max-w-[82%] rounded-2xl rounded-tr-sm bg-gs-green px-3.5 py-2.5 text-white sm:max-w-[70%]">
                        {msg.attachmentType === 'photo' && msg.attachmentUrl && (
                          <div className={msg.text ? 'mb-2' : ''}>
                            <ChatPhotoAttachment
                              url={msg.attachmentUrl}
                              alt="Photo you sent"
                              onOpenFull={(u) => setLightboxUrl(u)}
                            />
                          </div>
                        )}
                        {msg.text && (
                          <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">
                            {msg.text}
                          </p>
                        )}
                        <div className="mt-1 text-right text-[11px] text-gs-on-green">
                          {formatMessageTime(msg.createdAtMs)}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-end gap-2">
                      {isGroup && (
                        <div className="w-7 shrink-0">
                          {showGroupSenderHeader ? (
                            <ConversationAvatar
                              name={msg.senderName}
                              photoUrl={senderAvatar}
                              size="xs"
                            />
                          ) : null}
                        </div>
                      )}
                      <div className="max-w-[82%] sm:max-w-[70%]">
                        {showGroupSenderHeader && (
                          <div className="mb-1 pl-1 text-[12px] font-semibold text-gs-green">
                            {msg.senderName}
                          </div>
                        )}
                        <div className="rounded-2xl rounded-tl-sm border border-gs-border bg-gs-surface px-3.5 py-2.5 text-gs-text">
                          {msg.attachmentType === 'photo' && msg.attachmentUrl && (
                            <div className={msg.text ? 'mb-2' : ''}>
                              <ChatPhotoAttachment
                                url={msg.attachmentUrl}
                                alt={`Photo from ${msg.senderName}`}
                                onOpenFull={(u) => setLightboxUrl(u)}
                              />
                            </div>
                          )}
                          {msg.text && (
                            <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">
                              {msg.text}
                            </p>
                          )}
                          <div className="mt-1 text-right text-[11px] text-gs-muted">
                            {formatMessageTime(msg.createdAtMs)}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </React.Fragment>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>
      </main>

      {/* Error banner */}
      {errorMsg && (
        <div className="shrink-0 border-t border-gs-border bg-gs-surface px-4 py-2">
          <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2 text-[13px] text-gs-danger">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss error"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-gs-muted hover:text-gs-text"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Pending photo attachment preview strip */}
      {pendingPhotoPreview && (
        <div className="shrink-0 border-t border-gs-border bg-gs-surface px-4 py-2.5">
          <div className="mx-auto flex w-full max-w-3xl items-center gap-3">
            <img
              src={pendingPhotoPreview}
              alt="Photo to send"
              className="h-14 w-14 rounded-lg border border-gs-border object-cover"
            />
            <div className="min-w-0 flex-1 text-[13px] text-gs-muted truncate">
              {pendingPhoto?.name || 'Photo ready to send'}
            </div>
            <button
              type="button"
              onClick={clearPendingPhoto}
              aria-label="Remove attached photo"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-gs-muted hover:bg-gs-field hover:text-gs-text"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Bottom composer bar (replaces mobile tab bar) */}
      <footer className="shrink-0 border-t border-gs-border bg-gs-surface px-3 py-2.5">
        <form
          onSubmit={handleSend}
          className="mx-auto flex w-full max-w-3xl items-center gap-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleAttachPhoto}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={sending}
            aria-label="Attach photo"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gs-field text-gs-text transition-colors hover:bg-gs-green-tint hover:text-gs-green disabled:opacity-50"
          >
            <Plus className="h-5 w-5" />
          </button>

          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a message"
            aria-label="Write a message"
            maxLength={2000}
            className="h-11 min-w-0 flex-1 rounded-full border border-gs-border bg-gs-field px-4 text-[15px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:bg-gs-surface focus:outline-none"
          />

          <button
            type="submit"
            disabled={sending || (!text.trim() && !pendingPhoto)}
            aria-label="Send message"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gs-green text-white transition-colors hover:bg-gs-green-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </footer>

      {/* Photo lightbox with focal-point tap-to-zoom */}
      {lightboxUrl && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Shared photo"
          className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxUrl(null);
          }}
        >
          <div className="flex items-center justify-end px-4 py-3 sm:px-6">
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              aria-label="Close photo"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
          <ZoomablePhotoStage
            src={lightboxUrl}
            alt="Shared photo enlarged"
            onBackdropClick={() => setLightboxUrl(null)}
            className="p-3 sm:p-6"
          />
        </div>
      )}
    </div>
  );
};
