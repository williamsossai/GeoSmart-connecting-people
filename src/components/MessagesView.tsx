import React, { useMemo, useState } from 'react';
import { ChevronRight, MessageSquarePlus, Search, Users, X } from 'lucide-react';
import { ConversationAvatar, formatListTimestamp } from './MessagingShared.tsx';
import { computeConversationUnreadCount } from '../lib/messaging-repo.ts';
import type {
  ConversationRecord,
  ConversationStateRecord,
  LiveGroupChatTarget,
  OpenChatTarget,
} from '../types.ts';

interface MessagesViewProps {
  myUid: string;
  conversations: ConversationRecord[];
  liveGroupTargets: LiveGroupChatTarget[];
  conversationStates: Record<string, ConversationStateRecord>;
  avatarByUid: Record<string, string>;
  loading: boolean;
  pendingFamilyGroupInvitesCount?: number;
  onOpenChat: (target: OpenChatTarget) => void;
  onNewMessage: () => void;
  onOpenFamilyGroups?: () => void;
}

interface UnifiedConversationRow {
  convId: string;
  kind: 'direct' | 'group' | 'community' | 'family';
  displayName: string;
  photoUrl: string;
  previewText: string;
  timestampMs: number;
  unreadCount: number;
  muted: boolean;
  groupKindTag: string;
  openTarget: OpenChatTarget;
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  myUid,
  conversations,
  liveGroupTargets,
  conversationStates,
  avatarByUid,
  loading,
  pendingFamilyGroupInvitesCount = 0,
  onOpenChat,
  onNewMessage,
  onOpenFamilyGroups,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const familyGroupsCount = useMemo(
    () => liveGroupTargets.filter((t) => t.kind === 'family').length,
    [liveGroupTargets],
  );

  const rows = useMemo<UnifiedConversationRow[]>(() => {
    const convById = new Map<string, ConversationRecord>();
    for (const c of conversations) {
      convById.set(c.id, c);
    }

    const result: UnifiedConversationRow[] = [];
    const seenIds = new Set<string>();

    // 1. All persisted conversations (1-to-1, custom groups, active community/family chats)
    for (const conv of conversations) {
      seenIds.add(conv.id);
      const state = conversationStates[conv.id];
      const unreadCount = computeConversationUnreadCount(conv, state, myUid);

      let displayName = conv.name;
      let photoUrl = conv.photoUrl;
      let groupKindTag = '';

      if (conv.kind === 'direct') {
        const otherUid = conv.memberUids.find((u) => u !== myUid) || '';
        displayName = conv.participantNames[otherUid] || conv.name || 'Conversation';
        photoUrl = avatarByUid[otherUid] || conv.photoUrl || '';
      } else if (conv.kind === 'community') {
        const target = liveGroupTargets.find((t) => t.convId === conv.id);
        displayName = conv.name || target?.name || 'Community chat';
        groupKindTag = 'Community';
      } else if (conv.kind === 'family') {
        const target = liveGroupTargets.find((t) => t.convId === conv.id);
        displayName = conv.name || target?.name || 'Family group';
        groupKindTag = 'Family';
      }

      const senderPrefix =
        conv.lastMessageText && conv.kind !== 'direct' && conv.lastMessageSenderUid
          ? conv.lastMessageSenderUid === myUid
            ? 'You: '
            : `${(conv.participantNames[conv.lastMessageSenderUid] || '').split(' ')[0] || 'Member'}: `
          : conv.lastMessageText && conv.kind === 'direct' && conv.lastMessageSenderUid === myUid
            ? 'You: '
            : '';

      const previewText = conv.lastMessageText
        ? `${senderPrefix}${conv.lastMessageText}`
        : conv.kind === 'group'
          ? 'Group created. Say hello.'
          : 'No messages yet';

      result.push({
        convId: conv.id,
        kind: conv.kind,
        displayName,
        photoUrl,
        previewText,
        timestampMs: conv.lastMessageMs,
        unreadCount,
        muted: Boolean(state?.muted),
        groupKindTag,
        openTarget: { kind: 'conversation', convId: conv.id },
      });
    }

    // 2. Confirmed community chats and family group chats that haven't had a first message yet
    for (const target of liveGroupTargets) {
      if (seenIds.has(target.convId)) continue;
      seenIds.add(target.convId);
      const state = conversationStates[target.convId];
      result.push({
        convId: target.convId,
        kind: target.kind,
        displayName: target.name,
        photoUrl: '',
        previewText:
          target.kind === 'community'
            ? 'Community group chat'
            : 'Family group chat',
        timestampMs: 0,
        unreadCount: 0,
        muted: Boolean(state?.muted),
        groupKindTag: target.kind === 'community' ? 'Community' : 'Family',
        openTarget:
          target.kind === 'community'
            ? { kind: 'community', communityId: target.targetId, name: target.name }
            : { kind: 'family', familyGroupId: target.targetId, name: target.name },
      });
    }

    // Sort active conversations newest-first, then idle group chats alphabetically
    return result.sort((a, b) => {
      if (a.timestampMs !== b.timestampMs) return b.timestampMs - a.timestampMs;
      return a.displayName.localeCompare(b.displayName);
    });
  }, [conversations, liveGroupTargets, conversationStates, avatarByUid, myUid]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.displayName.toLowerCase().includes(q) ||
        r.previewText.toLowerCase().includes(q) ||
        r.groupKindTag.toLowerCase().includes(q),
    );
  }, [rows, searchQuery]);

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-4 pb-24">
      {/* Search bar */}
      <div className="relative mb-3">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gs-muted"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search messages"
          aria-label="Search messages"
          className="h-11 w-full rounded-xl border border-gs-border bg-gs-field pl-10 pr-10 text-[15px] text-gs-text placeholder:text-gs-muted focus:border-gs-green focus:bg-gs-surface focus:outline-none"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-gs-muted hover:text-gs-text"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Pending family group invitations banner */}
      {onOpenFamilyGroups && pendingFamilyGroupInvitesCount > 0 && (
        <button
          type="button"
          onClick={onOpenFamilyGroups}
          className="mb-3 flex min-h-11 w-full items-center justify-between gap-3 rounded-xl bg-gs-warning-bg px-3.5 py-2.5 text-left text-[13px] font-semibold text-gs-warning-fg transition hover:opacity-95"
        >
          <span>
            {pendingFamilyGroupInvitesCount} family group{' '}
            {pendingFamilyGroupInvitesCount === 1 ? 'invitation' : 'invitations'} waiting
          </span>
          <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      )}

      {/* Family groups & older posts management bar */}
      {onOpenFamilyGroups && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenFamilyGroups}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-gs-border bg-gs-surface px-4 py-1.5 text-[13px] font-semibold text-gs-text transition hover:bg-gs-field"
          >
            <Users className="h-4 w-4 shrink-0 text-gs-green" aria-hidden="true" />
            <span>
              Family groups{familyGroupsCount > 0 ? ` (${familyGroupsCount})` : ''}
            </span>
          </button>
        </div>
      )}

      {/* Loading state */}
      {loading && rows.length === 0 ? (
        <div className="rounded-xl border border-gs-border bg-gs-surface p-6 text-center text-[15px] text-gs-muted">
          Loading messages...
        </div>
      ) : rows.length === 0 ? (
        /* Empty state: one plain sentence + button */
        <div className="rounded-xl border border-gs-border bg-gs-surface px-6 py-10 text-center">
          <p className="mx-auto mb-5 max-w-sm text-[15px] leading-relaxed text-gs-muted">
            You have no messages yet. Start a conversation with family or a connection.
          </p>
          <button
            type="button"
            onClick={onNewMessage}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-gs-green px-5 text-[15px] font-semibold text-white transition-colors hover:bg-gs-green-hover"
          >
            <MessageSquarePlus className="h-4 w-4" />
            <span>New message</span>
          </button>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="rounded-xl border border-gs-border bg-gs-surface px-6 py-8 text-center">
          <p className="text-[15px] text-gs-muted">
            No conversations match &ldquo;{searchQuery.trim()}&rdquo;.
          </p>
        </div>
      ) : (
        /* Conversation list */
        <div className="overflow-hidden rounded-xl border border-gs-border bg-gs-surface divide-y divide-gs-border">
          {filteredRows.map((row) => {
            const isGroup = row.kind !== 'direct';
            return (
              <button
                key={row.convId}
                type="button"
                onClick={() => onOpenChat(row.openTarget)}
                className="flex min-h-[72px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-gs-field focus:outline-none focus-visible:bg-gs-field"
              >
                <ConversationAvatar
                  name={row.displayName}
                  photoUrl={row.photoUrl}
                  isGroup={isGroup}
                  size="lg"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[15px] font-semibold text-gs-text">
                        {row.displayName}
                      </span>
                      {row.groupKindTag && (
                        <span className="shrink-0 rounded-full bg-gs-field px-2 py-0.5 text-[11px] font-medium text-gs-muted">
                          {row.groupKindTag}
                        </span>
                      )}
                    </div>
                    {row.timestampMs > 0 && (
                      <span className="shrink-0 text-[12px] text-gs-muted">
                        {formatListTimestamp(row.timestampMs)}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p
                      className={`truncate text-[14px] ${
                        row.unreadCount > 0 ? 'font-medium text-gs-text' : 'text-gs-muted'
                      }`}
                    >
                      {row.previewText}
                    </p>
                    {row.unreadCount > 0 && (
                      <span
                        aria-label={`${row.unreadCount} unread`}
                        className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-gs-ochre px-1.5 text-[11px] font-bold text-white"
                      >
                        {row.unreadCount > 99 ? '99+' : row.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Floating New message button */}
      <button
        type="button"
        onClick={onNewMessage}
        className="fixed bottom-[88px] right-4 z-20 inline-flex h-12 items-center gap-2 rounded-full bg-gs-green px-5 text-[14px] font-semibold text-white shadow-md transition-colors hover:bg-gs-green-hover md:bottom-6 md:right-6"
      >
        <MessageSquarePlus className="h-4 w-4 shrink-0" />
        <span>New message</span>
      </button>
    </div>
  );
};
