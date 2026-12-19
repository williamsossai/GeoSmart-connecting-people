import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  limitToLast,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { recordEngagementMetricFs } from './internal-metrics.ts';
import {
  getUserFamilyFs,
  getUserFamilyGroupsFs,
  listEnrichedConnectionsFs,
  listMyCommunityMembershipsFs,
} from './firestore-repo.ts';
import type {
  ChatMessageRecord,
  ConnectionLabelType,
  ConversationKind,
  ConversationRecord,
  ConversationStateRecord,
  LiveGroupChatTarget,
  MessageablePerson,
} from '../types.ts';

function requireVerifiedUid(): string {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please sign in with a verified account to use messages.');
  }
  return user.uid;
}

function clamp(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate?: unknown }).toDate === 'function') {
    try {
      return ((val as { toDate: () => Date }).toDate()).toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) {
    return val.toMillis();
  }
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis?: unknown }).toMillis === 'function') {
    try {
      return (val as { toMillis: () => number }).toMillis();
    } catch {
      return Date.now();
    }
  }
  if (typeof val === 'string' && val) {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return Date.now();
}

function makeRandomId(prefix: string): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}${hex}`;
}

export function buildDirectConvId(uidA: string, uidB: string): string {
  return uidA < uidB ? `dm__${uidA}__${uidB}` : `dm__${uidB}__${uidA}`;
}

export function buildCommunityConvId(communityId: string): string {
  return `comm__${communityId}`;
}

export function buildFamilyConvId(familyGroupId: string): string {
  return `fam__${familyGroupId}`;
}

export function generateGroupConvId(): string {
  return makeRandomId('grp_');
}

export function formatConnectionLabelDisplay(label: ConnectionLabelType | null | undefined): string {
  if (!label) return 'Connection';
  switch (label) {
    case 'friend':
      return 'Friend';
    case 'colleague':
      return 'Colleague';
    case 'neighbour':
      return 'Neighbour';
    case 'other':
      return 'Other';
    default:
      return 'Connection';
  }
}

export function formatRelationshipBadge(rel: string | null | undefined): string {
  const raw = (rel || '').trim();
  if (!raw) return 'Family';
  return raw.charAt(0).toUpperCase() + raw.slice(1).replace(/_/g, ' ');
}

function mapConversationDoc(id: string, raw: Record<string, unknown>): ConversationRecord {
  const kind = (
    raw.kind === 'direct' ||
    raw.kind === 'group' ||
    raw.kind === 'community' ||
    raw.kind === 'family'
      ? raw.kind
      : 'direct'
  ) as ConversationKind;

  const memberUids = Array.isArray(raw.memberUids)
    ? raw.memberUids.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];

  const participantNames: Record<string, string> = {};
  if (raw.participantNames && typeof raw.participantNames === 'object' && !Array.isArray(raw.participantNames)) {
    for (const [k, v] of Object.entries(raw.participantNames as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        participantNames[k] = v.trim();
      }
    }
  }

  return {
    id,
    kind,
    memberUids,
    name: typeof raw.name === 'string' ? raw.name : '',
    photoUrl: typeof raw.photoUrl === 'string' ? raw.photoUrl : '',
    adminUid: typeof raw.adminUid === 'string' ? raw.adminUid : '',
    contextCommunityId: typeof raw.contextCommunityId === 'string' ? raw.contextCommunityId : '',
    participantNames,
    lastMessageText: typeof raw.lastMessageText === 'string' ? raw.lastMessageText : '',
    lastMessageSenderUid: typeof raw.lastMessageSenderUid === 'string' ? raw.lastMessageSenderUid : '',
    lastMessageAt: tsToIso(raw.lastMessageAt),
    lastMessageMs: tsToMs(raw.lastMessageAt),
    messageCount: typeof raw.messageCount === 'number' && Number.isFinite(raw.messageCount) ? raw.messageCount : 0,
    createdAt: tsToIso(raw.createdAt),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

function mapMessageDoc(id: string, raw: Record<string, unknown>): ChatMessageRecord {
  const attachmentType = raw.attachmentType === 'photo' ? 'photo' : '';
  return {
    id,
    senderUid: typeof raw.senderUid === 'string' ? raw.senderUid : '',
    senderName: typeof raw.senderName === 'string' ? raw.senderName : 'Member',
    senderAvatarUrl: typeof raw.senderAvatarUrl === 'string' ? raw.senderAvatarUrl : '',
    text: typeof raw.text === 'string' ? raw.text : '',
    attachmentUrl: typeof raw.attachmentUrl === 'string' ? raw.attachmentUrl : '',
    attachmentType,
    createdAt: tsToIso(raw.createdAt),
    createdAtMs: tsToMs(raw.createdAt),
  };
}

function mapConversationStateDoc(convId: string, raw: Record<string, unknown>): ConversationStateRecord {
  return {
    convId,
    lastReadCount:
      typeof raw.lastReadCount === 'number' && Number.isFinite(raw.lastReadCount) ? raw.lastReadCount : 0,
    muted: Boolean(raw.muted),
    updatedAt: tsToIso(raw.updatedAt),
  };
}

export function subscribeDirectAndGroupConversationsFs(
  uid: string,
  onUpdate: (conversations: ConversationRecord[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'conversations'),
    where('memberUids', 'array-contains', uid),
    limit(100),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapConversationDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.lastMessageMs - a.lastMessageMs);
      onUpdate(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, 'conversations');
      } catch {
        // Logged via handleFirestoreError
      }
    },
  );
}

export function subscribeSingleConversationFs(
  convId: string,
  onUpdate: (conversation: ConversationRecord | null) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const ref = doc(db, 'conversations', convId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapConversationDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export function subscribeMyConversationStatesFs(
  uid: string,
  onUpdate: (states: Record<string, ConversationStateRecord>) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(collection(db, 'users', uid, 'conversationStates'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, ConversationStateRecord> = {};
      for (const d of snap.docs) {
        map[d.id] = mapConversationStateDoc(d.id, d.data() as Record<string, unknown>);
      }
      onUpdate(map);
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export function subscribeConversationMessagesFs(
  convId: string,
  onUpdate: (messages: ChatMessageRecord[]) => void,
  onError?: (err: unknown) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'conversations', convId, 'messages'),
    orderBy('createdAt', 'asc'),
    limitToLast(200),
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => mapMessageDoc(d.id, d.data() as Record<string, unknown>));
      onUpdate(items);
    },
    (error) => {
      if (onError) onError(error);
    },
  );
}

export async function getConversationOnceFs(convId: string): Promise<ConversationRecord | null> {
  requireVerifiedUid();
  try {
    const snap = await getDoc(doc(db, 'conversations', convId));
    if (!snap.exists()) return null;
    return mapConversationDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function createGroupConversationFs(params: {
  convId?: string;
  name: string;
  photoUrl?: string;
  members: Array<{ uid: string; displayName: string }>;
  myDisplayName: string;
}): Promise<ConversationRecord> {
  const myUid = requireVerifiedUid();
  const cleanName = clamp(params.name, 120);
  if (!cleanName) {
    throw new Error('Please enter a group name.');
  }

  const uniqueMap = new Map<string, string>();
  uniqueMap.set(myUid, clamp(params.myDisplayName || 'You', 120));
  for (const m of params.members) {
    if (m.uid && !uniqueMap.has(m.uid) && uniqueMap.size < 50) {
      uniqueMap.set(m.uid, clamp(m.displayName || 'Member', 120));
    }
  }
  const memberUids = Array.from(uniqueMap.keys());
  if (memberUids.length < 2) {
    throw new Error('Choose at least one other person for the group.');
  }

  const participantNames: Record<string, string> = {};
  for (const [uid, label] of uniqueMap.entries()) {
    participantNames[uid] = label;
  }

  const convId = params.convId && params.convId.startsWith('grp_') ? params.convId : generateGroupConvId();
  const cleanPhotoUrl = clamp(params.photoUrl || '', 300);

  // Firestore rules verify each added member individually (Connection or Family, not blocked).
  // Create the group with the creator, then append each chosen member in order.
  const initialMemberUids = [myUid];
  const initialParticipantNames: Record<string, string> = {
    [myUid]: participantNames[myUid],
  };

  const convRef = doc(db, 'conversations', convId);
  const batch = writeBatch(db);
  batch.set(convRef, {
    kind: 'group',
    memberUids: initialMemberUids,
    name: cleanName,
    photoUrl: cleanPhotoUrl,
    adminUid: myUid,
    participantNames: initialParticipantNames,
    lastMessageText: '',
    lastMessageSenderUid: '',
    lastMessageAt: serverTimestamp(),
    messageCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'users', myUid, 'conversationStates', convId), {
    lastReadCount: 0,
    muted: false,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${convId}`);
  }
  void recordEngagementMetricFs({ conversations: 1 }, { conversations: 1 });

  const currentMemberUids = [...initialMemberUids];
  const currentParticipantNames: Record<string, string> = { ...initialParticipantNames };
  for (const nextUid of memberUids.slice(1)) {
    currentMemberUids.push(nextUid);
    currentParticipantNames[nextUid] = participantNames[nextUid];
    try {
      await updateDoc(convRef, {
        memberUids: [...currentMemberUids],
        participantNames: { ...currentParticipantNames },
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `conversations/${convId}`);
    }
  }

  const nowIso = new Date().toISOString();
  return {
    id: convId,
    kind: 'group',
    memberUids: currentMemberUids,
    name: cleanName,
    photoUrl: cleanPhotoUrl,
    adminUid: myUid,
    participantNames: currentParticipantNames,
    lastMessageText: '',
    lastMessageSenderUid: '',
    lastMessageAt: nowIso,
    lastMessageMs: Date.now(),
    messageCount: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

async function resolveFamilyMessagingProofIdFs(
  myUid: string,
  otherUid: string,
): Promise<string> {
  if (!myUid || !otherUid || myUid === otherUid) return '';
  const validProofId = (id: string) => /^[a-zA-Z0-9_-]{1,128}$/.test(id);

  // 1. Check any active shared branch where both myUid and otherUid are owner or active viewer.
  const [viewerBranchesSnap, ownedBranchesSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, 'sharedBranches'),
        where('viewerUids', 'array-contains', myUid),
        limit(50),
      ),
    ).catch(() => null),
    getDocs(
      query(collection(db, 'sharedBranches'), where('ownerUid', '==', myUid), limit(50)),
    ).catch(() => null),
  ]);

  const branchDocs = [
    ...(viewerBranchesSnap?.docs || []),
    ...(ownedBranchesSnap?.docs || []),
  ];
  for (const d of branchDocs) {
    if (!validProofId(d.id)) continue;
    const data = d.data() as Record<string, unknown>;
    const ownerUid = typeof data.ownerUid === 'string' ? data.ownerUid : '';
    const viewerUids = Array.isArray(data.viewerUids)
      ? data.viewerUids.filter((u): u is string => typeof u === 'string')
      : [];
    const meIn = myUid === ownerUid || viewerUids.includes(myUid);
    const otherIn = otherUid === ownerUid || viewerUids.includes(otherUid);
    if (meIn && otherIn) return d.id;
  }

  // 2. Fallback for legacy accepted invitations created without a branchId.
  const [sentInvSnap, acceptedInvSnap] = await Promise.all([
    getDocs(
      query(
        collection(db, 'familyInvitations'),
        where('inviterUid', '==', myUid),
        limit(50),
      ),
    ).catch(() => null),
    getDocs(
      query(
        collection(db, 'familyInvitations'),
        where('acceptedByUid', '==', myUid),
        limit(50),
      ),
    ).catch(() => null),
  ]);

  const invDocs = [
    ...(sentInvSnap?.docs || []),
    ...(acceptedInvSnap?.docs || []),
  ];
  for (const d of invDocs) {
    if (!validProofId(d.id)) continue;
    const data = d.data() as Record<string, unknown>;
    if (data.status !== 'accepted') continue;
    const branchId = typeof data.branchId === 'string' ? data.branchId.trim() : '';
    if (branchId) continue;
    const inviterUid = typeof data.inviterUid === 'string' ? data.inviterUid : '';
    const acceptedByUid = typeof data.acceptedByUid === 'string' ? data.acceptedByUid : '';
    if (
      (inviterUid === otherUid && acceptedByUid === myUid) ||
      (inviterUid === myUid && acceptedByUid === otherUid)
    ) {
      return d.id;
    }
  }

  return '';
}

export async function sendChatMessageFs(params: {
  convId: string;
  kind: ConversationKind;
  name: string;
  photoUrl?: string;
  memberUids: string[];
  participantNames: Record<string, string>;
  existingConv: ConversationRecord | null;
  text: string;
  attachmentUrl?: string;
  attachmentType?: '' | 'photo';
  myDisplayName: string;
  myAvatarUrl?: string;
  currentMuted?: boolean;
  contextCommunityId?: string;
}): Promise<void> {
  const myUid = requireVerifiedUid();
  const cleanText = clamp(params.text, 2000);
  const cleanAttachmentUrl = clamp(params.attachmentUrl || '', 300);
  const attachmentType: '' | 'photo' = params.attachmentType === 'photo' && cleanAttachmentUrl ? 'photo' : '';

  if (!cleanText && !attachmentType) {
    throw new Error('Write a message or attach a photo first.');
  }

  // Guard against stale null existingConv when opening a chat before the live snapshot arrives.
  const latestConv = params.existingConv ?? (await getConversationOnceFs(params.convId));

  const senderName = clamp(params.myDisplayName || 'Member', 120);
  const senderAvatarUrl = clamp(params.myAvatarUrl || '', 300);
  const preview = clamp(
    cleanText || (attachmentType === 'photo' ? 'Sent a photo' : ''),
    200,
  );

  // Merge participant names while respecting 50-key limit
  const mergedNames: Record<string, string> = {};
  const sourceNames = {
    ...(latestConv?.participantNames || {}),
    ...params.participantNames,
    [myUid]: senderName,
  };
  for (const [k, v] of Object.entries(sourceNames)) {
    if (Object.keys(mergedNames).length >= 50) break;
    if (k && typeof v === 'string' && v.trim()) {
      mergedNames[k] = clamp(v, 120);
    }
  }

  const msgId = makeRandomId('msg_');
  const convRef = doc(db, 'conversations', params.convId);
  const msgRef = doc(db, 'conversations', params.convId, 'messages', msgId);
  const stateRef = doc(db, 'users', myUid, 'conversationStates', params.convId);

  const nextCount = latestConv ? latestConv.messageCount + 1 : 1;
  const cleanContextCommunityId = clamp(params.contextCommunityId || '', 128);

  let familyProofId = '';
  if (!latestConv && params.kind === 'direct' && !cleanContextCommunityId) {
    const otherUid = params.memberUids.find((u) => u && u !== myUid) || '';
    if (otherUid) {
      familyProofId = await resolveFamilyMessagingProofIdFs(myUid, otherUid);
    }
  }

  const batch = writeBatch(db);
  if (!latestConv) {
    const memberUids =
      params.kind === 'direct'
        ? [...params.memberUids].sort()
        : params.kind === 'group'
          ? params.memberUids
          : [];
    const convPayload: Record<string, unknown> = {
      kind: params.kind,
      memberUids,
      name: clamp(params.name, 120),
      photoUrl: clamp(params.photoUrl || '', 300),
      adminUid: params.kind === 'group' ? myUid : '',
      participantNames: mergedNames,
      lastMessageText: preview,
      lastMessageSenderUid: myUid,
      lastMessageAt: serverTimestamp(),
      messageCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.kind === 'direct' && cleanContextCommunityId) {
      convPayload.contextCommunityId = cleanContextCommunityId;
    } else if (params.kind === 'direct' && familyProofId) {
      convPayload.contextFamilyProofId = familyProofId;
    }
    batch.set(convRef, convPayload);
  } else {
    batch.update(convRef, {
      lastMessageText: preview,
      lastMessageSenderUid: myUid,
      lastMessageAt: serverTimestamp(),
      messageCount: nextCount,
      updatedAt: serverTimestamp(),
      participantNames: mergedNames,
    });
  }

  batch.set(msgRef, {
    senderUid: myUid,
    senderName,
    senderAvatarUrl,
    text: cleanText,
    attachmentUrl: cleanAttachmentUrl,
    attachmentType,
    createdAt: serverTimestamp(),
  });

  batch.set(stateRef, {
    lastReadCount: nextCount,
    muted: Boolean(params.currentMuted),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${params.convId}/messages/${msgId}`);
  }
  if (!latestConv) {
    void recordEngagementMetricFs({ conversations: 1 }, { conversations: 1 });
  }
}

export async function markConversationReadFs(
  uid: string,
  convId: string,
  messageCount: number,
  currentMuted = false,
): Promise<void> {
  const me = requireVerifiedUid();
  if (me !== uid) return;
  const safeCount = Math.max(0, Math.floor(messageCount));
  try {
    await setDoc(doc(db, 'users', uid, 'conversationStates', convId), {
      lastReadCount: safeCount,
      muted: Boolean(currentMuted),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking read cursor update
  }
}

export async function setConversationMutedFs(
  uid: string,
  convId: string,
  muted: boolean,
  currentLastReadCount = 0,
): Promise<void> {
  const me = requireVerifiedUid();
  if (me !== uid) return;
  const safeCount = Math.max(0, Math.floor(currentLastReadCount));
  try {
    await setDoc(doc(db, 'users', uid, 'conversationStates', convId), {
      lastReadCount: safeCount,
      muted: Boolean(muted),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/conversationStates/${convId}`);
  }
}

export async function listMessageablePeopleFs(uid: string): Promise<{
  connections: MessageablePerson[];
  family: MessageablePerson[];
}> {
  requireVerifiedUid();
  const [enrichedConns, familyMembers] = await Promise.all([
    listEnrichedConnectionsFs(uid).catch(() => []),
    getUserFamilyFs(uid).catch(() => []),
  ]);

  // Only joined living family members with an account UID can be messaged.
  const familyByUid = new Map<string, MessageablePerson>();
  for (const member of familyMembers) {
    const linkedUid = (member.linkedUid || '').trim();
    if (!linkedUid || linkedUid === uid || !member.isLiving) continue;
    if (familyByUid.has(linkedUid)) continue;
    const fullName =
      `${member.firstName || ''} ${member.lastName || ''}`.trim() ||
      member.userDisplayName ||
      'Family member';
    const relBadge = formatRelationshipBadge(
      member.displayRelationshipLabel || member.relationshipType,
    );
    familyByUid.set(linkedUid, {
      uid: linkedUid,
      displayName: fullName,
      avatarUrl: member.avatarUrl || '',
      category: 'family',
      badgeLabel: relBadge,
      placeName: member.currentCity || '',
    });
  }

  const connections: MessageablePerson[] = [];
  for (const item of enrichedConns) {
    if (!item.otherUid || item.otherUid === uid || familyByUid.has(item.otherUid)) continue;
    connections.push({
      uid: item.otherUid,
      displayName: item.otherName || 'Connection',
      avatarUrl: item.avatarUrl || '',
      category: 'connection',
      badgeLabel: formatConnectionLabelDisplay(item.label),
      placeName: item.placeName || '',
    });
  }

  connections.sort((a, b) => a.displayName.localeCompare(b.displayName));
  const family = Array.from(familyByUid.values()).sort((a, b) =>
    a.displayName.localeCompare(b.displayName),
  );

  return { connections, family };
}

export async function listMyLiveGroupChatTargetsFs(uid: string): Promise<LiveGroupChatTarget[]> {
  requireVerifiedUid();
  const [communities, familyGroups] = await Promise.all([
    listMyCommunityMembershipsFs(uid).catch(() => []),
    getUserFamilyGroupsFs(uid).catch(() => []),
  ]);

  const targets: LiveGroupChatTarget[] = [];

  for (const item of communities) {
    if (item.membership.status !== 'confirmed') continue;
    const name = item.community?.name || item.discovery?.name || 'Community chat';
    targets.push({
      convId: buildCommunityConvId(item.communityId),
      kind: 'community',
      targetId: item.communityId,
      name,
      memberNames: [],
    });
  }

  for (const group of familyGroups) {
    if (!group.groupId) continue;
    targets.push({
      convId: buildFamilyConvId(group.groupId),
      kind: 'family',
      targetId: group.groupId,
      name: group.name || 'Family group',
      memberNames: group.members.map((m) => m.name).filter(Boolean),
    });
  }

  return targets;
}

export async function uploadMessageMediaApi(
  convId: string,
  file: File,
  purpose: 'photo' | 'group_photo' = 'photo',
): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in before uploading a photo.');
  }
  const token = await user.getIdToken();
  const res = await fetch(
    `/api/messages/media?convId=${encodeURIComponent(convId)}&purpose=${encodeURIComponent(purpose)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': file.type || 'application/octet-stream',
      },
      body: file,
    },
  );
  const data = (await res.json().catch(() => ({}))) as { mediaUrl?: string; error?: string };
  if (!res.ok || !data.mediaUrl) {
    throw new Error(data.error || 'Could not upload that photo. Please try a smaller JPEG, PNG, or WebP image.');
  }
  return data.mediaUrl;
}

export function computeConversationUnreadCount(
  conv: ConversationRecord,
  state: ConversationStateRecord | undefined,
  myUid: string,
): number {
  if (conv.messageCount <= 0) return 0;
  if (state?.muted) return 0;
  const lastRead = state?.lastReadCount ?? 0;
  const diff = Math.max(0, conv.messageCount - lastRead);
  if (diff === 0) return 0;
  // Never badge our own last message if read cursor lagged slightly
  if (diff === 1 && conv.lastMessageSenderUid === myUid) return 0;
  return diff;
}
