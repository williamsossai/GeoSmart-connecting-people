import {
  collection,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import {
  getIncomingFamilyGroupInvitationsFs,
  isCurrentUserPlaceApproverFs,
  listIncomingKinSuggestionsFs,
  listMyCommunityMembershipsFs,
  listMyConnectionRequestsFs,
  listMyPendingStewardInvitesFs,
  listMyStewardRequestsFs,
  listPublicPlacesFs,
} from './firestore-repo.ts';
import {
  readNotificationPrefs,
  readNotificationsLastSeenMs,
  type NotificationCategoryPreferences,
} from './user-preferences.ts';
import type { PlaceTarget } from '../types.ts';

export type AppNotificationKind =
  | 'connection_request'
  | 'suggested_edit'
  | 'family_invitation'
  | 'family_group_invitation'
  | 'community_announcement'
  | 'steward_invite'
  | 'steward_request_update'
  | 'admin_steward_request'
  | 'admin_join_request'
  | 'admin_resource_approval'
  | 'admin_place_fact_approval';

export interface AppNotificationItem {
  id: string;
  kind: AppNotificationKind;
  title: string;
  subtitle: string;
  createdAtMs: number;
  createdAtIso: string;
  isActionRequired: boolean;
  isUnread: boolean;
  communityId?: string;
  communityName?: string;
  placeTarget?: PlaceTarget;
  stewardInviteId?: string;
  stewardRequestId?: string;
}

export interface NotificationsFeedResult {
  items: AppNotificationItem[];
  unreadCount: number;
  hasAdminRole: boolean;
}

function toMs(raw: unknown): number {
  if (!raw) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof raw === 'object') {
    const rec = raw as { toMillis?: () => number; seconds?: number };
    if (typeof rec.toMillis === 'function') {
      const val = rec.toMillis();
      return Number.isFinite(val) ? val : 0;
    }
    if (typeof rec.seconds === 'number') {
      return rec.seconds * 1000;
    }
  }
  return 0;
}

function toIso(raw: unknown): string {
  const ms = toMs(raw);
  return ms > 0 ? new Date(ms).toISOString() : '';
}

function formatSuggestedFieldName(fieldKey?: string): string {
  switch (fieldKey) {
    case 'bio':
      return 'about me';
    case 'originSummary':
      return 'place of origin';
    case 'currentCity':
    case 'currentResidenceSummary':
      return 'where you live';
    case 'occupation':
      return 'work';
    case 'languages':
      return 'languages';
    case 'traits':
      return 'interests and traits';
    case 'lifeHighlights':
      return 'life highlights';
    case 'birthDate':
      return 'birth date';
    default:
      return 'profile details';
  }
}

function formatPlaceFactCategory(category?: string): string {
  switch (category) {
    case 'land_resources':
      return 'Opportunity or resource';
    case 'leadership':
      return 'Leadership update';
    case 'needs':
      return 'Community need';
    case 'services':
      return 'Services and infrastructure';
    case 'history_story':
      return 'History and story';
    default:
      return 'Place update';
  }
}

export async function loadUserNotificationsFs(options: {
  uid: string;
  userEmail?: string | null;
  isPlatformAdmin?: boolean;
  familyInvitationsEnabled?: boolean;
  prefsOverride?: NotificationCategoryPreferences;
}): Promise<NotificationsFeedResult> {
  const {
    uid,
    userEmail,
    isPlatformAdmin = false,
    familyInvitationsEnabled = true,
    prefsOverride,
  } = options;

  if (!uid || !auth.currentUser?.emailVerified) {
    return { items: [], unreadCount: 0, hasAdminRole: false };
  }

  const prefs = prefsOverride || readNotificationPrefs(uid);
  const lastSeenMs = readNotificationsLastSeenMs(uid);
  const emailLower = (userEmail || auth.currentUser?.email || '').trim().toLowerCase();

  // Fetch core user data in parallel; every query is strictly backed by existing firestore.rules.
  const [
    connReqResult,
    kinSuggestions,
    groupInvites,
    memberships,
    isPlaceApprover,
    receivedFamilyInvitesSnap,
    receivedDirectFamilyInvitesSnap,
    pendingStewardInvites,
    myStewardRequests,
  ] = await Promise.all([
    prefs.connectionRequests
      ? listMyConnectionRequestsFs(uid).catch(() => ({ incoming: [], outgoing: [] }))
      : Promise.resolve({ incoming: [], outgoing: [] }),
    prefs.suggestedEdits
      ? listIncomingKinSuggestionsFs(uid).catch(() => [])
      : Promise.resolve([]),
    familyInvitationsEnabled
      ? getIncomingFamilyGroupInvitationsFs(uid).catch(() => [])
      : Promise.resolve([]),
    listMyCommunityMembershipsFs(uid).catch(() => []),
    isCurrentUserPlaceApproverFs(uid).catch(() => false),
    familyInvitationsEnabled && emailLower
      ? getDocs(
          query(
            collection(db, 'familyInvitations'),
            where('inviteeEmail', '==', emailLower),
            limit(25),
          ),
        ).catch(() => null)
      : Promise.resolve(null),
    familyInvitationsEnabled
      ? getDocs(
          query(
            collection(db, 'familyInvitations'),
            where('inviteeUid', '==', uid),
            limit(25),
          ),
        ).catch(() => null)
      : Promise.resolve(null),
    listMyPendingStewardInvitesFs(emailLower).catch(() => []),
    listMyStewardRequestsFs(uid).catch(() => []),
  ]);

  const confirmedMemberships = memberships.filter((m) => m.membership.status === 'confirmed');
  const managedMemberships = confirmedMemberships.filter(
    (m) => m.isSteward && m.stewardRole !== 'field_agent',
  );
  const hasAdminRole = Boolean(
    isPlatformAdmin || isPlaceApprover || managedMemberships.length > 0,
  );

  const items: AppNotificationItem[] = [];
  const now = Date.now();

  // 0. Pending steward invitations (highest priority)
  for (const inv of pendingStewardInvites) {
    const ms = toMs(inv.createdAt);
    items.push({
      id: `stew-inv:${inv.id}`,
      kind: 'steward_invite',
      title: `You were invited to steward ${inv.communityName}`,
      subtitle: `${inv.invitedByName} invited you · Tap to accept or decline`,
      createdAtMs: ms,
      createdAtIso: toIso(inv.createdAt),
      isActionRequired: true,
      isUnread: true,
      communityId: inv.communityId,
      communityName: inv.communityName,
      stewardInviteId: inv.id,
    });
  }

  // 0b. Updates on the user's own steward requests
  for (const sreq of myStewardRequests) {
    if (sreq.status === 'withdrawn') continue;
    const ms = toMs(sreq.updatedAt || sreq.createdAt);
    const statusLabel =
      sreq.status === 'needs_info'
        ? 'More information needed'
        : sreq.status === 'approved'
          ? 'Approved — you are now a vetted steward'
          : sreq.status === 'declined'
            ? 'Declined'
            : 'Pending review';
    items.push({
      id: `stew-req:${sreq.id}`,
      kind: 'steward_request_update',
      title: `Steward request for ${sreq.communityName}`,
      subtitle: sreq.reviewerMessage
        ? `${statusLabel} · ${sreq.reviewerMessage.slice(0, 90)}`
        : `${statusLabel} · Tap to view status`,
      createdAtMs: ms,
      createdAtIso: toIso(sreq.updatedAt || sreq.createdAt),
      isActionRequired: sreq.status === 'needs_info',
      isUnread: sreq.status === 'needs_info' || ms > lastSeenMs,
      communityId: sreq.communityId || undefined,
      communityName: sreq.communityName,
      stewardRequestId: sreq.id,
    });
  }

  // 1. Incoming connection requests
  if (prefs.connectionRequests) {
    for (const req of connReqResult.incoming) {
      if (req.status !== 'pending') continue;
      const ms = toMs(req.createdAt);
      const noteSnippet = req.note?.trim();
      items.push({
        id: `conn-req:${req.id}`,
        kind: 'connection_request',
        title: `${req.fromName || 'Someone'} wants to connect`,
        subtitle: noteSnippet
          ? `"${noteSnippet.slice(0, 90)}${noteSnippet.length > 90 ? '…' : ''}"`
          : 'Tap to accept or ignore',
        createdAtMs: ms,
        createdAtIso: toIso(req.createdAt),
        isActionRequired: true,
        isUnread: true,
      });
    }
  }

  // 2. Suggested edits from relatives
  if (prefs.suggestedEdits) {
    for (const sug of kinSuggestions) {
      if (sug.status !== 'pending') continue;
      const ms = toMs(sug.createdAt);
      const fieldLabel = formatSuggestedFieldName(sug.fieldKey);
      items.push({
        id: `kin-sug:${sug.id}`,
        kind: 'suggested_edit',
        title: `${sug.suggesterName || 'A relative'} suggested an edit`,
        subtitle: `Suggested update to your ${fieldLabel} · Tap to review`,
        createdAtMs: ms,
        createdAtIso: toIso(sug.createdAt),
        isActionRequired: true,
        isUnread: true,
      });
    }
  }

  // 3. Pending family invitations (branch & family group)
  if (familyInvitationsEnabled) {
    const seenInviteIds = new Set<string>();
    const combinedInviteDocs = [
      ...(receivedFamilyInvitesSnap?.docs || []),
      ...(receivedDirectFamilyInvitesSnap?.docs || []),
    ];
    for (const d of combinedInviteDocs) {
      if (seenInviteIds.has(d.id)) continue;
      seenInviteIds.add(d.id);
      const data = d.data() as Record<string, unknown>;
      const status = String(data.status || '');
      const inviterUid = String(data.inviterUid || '');
      const expMs = toMs(data.expiresAt);
      if (status !== 'pending' || inviterUid === uid || (expMs > 0 && expMs <= now)) continue;
      const ms = toMs(data.createdAt);
      const inviterName = String(data.inviterName || 'A family member');
      const branchLabel = String(data.branchLabel || '').trim();
      items.push({
        id: `fam-inv:${d.id}`,
        kind: 'family_invitation',
        title: `${inviterName} shared ${branchLabel ? `"${branchLabel}"` : 'a family branch'} with you`,
        subtitle: 'Tap to review and accept or decline',
        createdAtMs: ms,
        createdAtIso: toIso(data.createdAt),
        isActionRequired: true,
        isUnread: true,
      });
    }

    for (const grpInv of groupInvites) {
      if (grpInv.status !== 'pending') continue;
      const ms = toMs(grpInv.invitedAt);
      items.push({
        id: `fam-grp-inv:${grpInv.id}`,
        kind: 'family_group_invitation',
        title: `Invited to ${grpInv.groupName || 'a family group'}`,
        subtitle: `${grpInv.inviterName || 'A relative'} invited you · Tap to respond`,
        createdAtMs: ms,
        createdAtIso: toIso(grpInv.invitedAt),
        isActionRequired: true,
        isUnread: true,
      });
    }
  }

  // 4. Community announcements + Admin community queues (per confirmed community, bounded)
  const communityTasks: Promise<void>[] = [];

  for (const membershipSummary of confirmedMemberships.slice(0, 12)) {
    const cid = membershipSummary.communityId;
    const commName =
      membershipSummary.community?.name ||
      membershipSummary.discovery?.name ||
      'Community';
    const isAdminOfComm = Boolean(
      membershipSummary.isSteward && membershipSummary.stewardRole !== 'field_agent',
    );

    // 4a. Published approved announcements in this community
    if (prefs.communityAnnouncements) {
      communityTasks.push(
        getDocs(
          query(
            collection(db, 'communities', cid, 'notices'),
            where('status', '==', 'published'),
            where('moderationState', '==', 'approved'),
            limit(12),
          ),
        )
          .then((snap) => {
            for (const d of snap.docs) {
              const data = d.data() as Record<string, unknown>;
              const category = String(data.category || '');
              const pinned = Boolean(data.pinned);
              // Focus on announcements (and pinned community updates) so the list stays signal-rich
              if (category !== 'announcement' && !pinned) continue;
              // Skip announcements posted by the current user themselves
              if (String(data.authorUid || '') === uid) continue;
              const ms = toMs(data.updatedAt || data.createdAt);
              const rawTitle = String(data.title || '').trim();
              const rawText = String(data.text || '').trim();
              const displayTitle =
                rawTitle ||
                (rawText.length > 72 ? `${rawText.slice(0, 72)}…` : rawText) ||
                `New announcement in ${commName}`;
              items.push({
                id: `comm-ann:${cid}:${d.id}`,
                kind: 'community_announcement',
                title: displayTitle,
                subtitle: `${commName} · Announcement`,
                createdAtMs: ms,
                createdAtIso: toIso(data.updatedAt || data.createdAt),
                isActionRequired: false,
                isUnread: ms > lastSeenMs,
                communityId: cid,
                communityName: commName,
              });
            }
          })
          .catch(() => undefined),
      );
    }

    // 4b. Community admin queues: join requests & opportunities/resources waiting for approval
    if (isAdminOfComm && prefs.adminApprovals) {
      communityTasks.push(
        getDocs(
          query(
            collection(db, 'communities', cid, 'memberships'),
            where('status', '==', 'pending'),
            limit(25),
          ),
        )
          .then((snap) => {
            for (const d of snap.docs) {
              const data = d.data() as Record<string, unknown>;
              const ms = toMs(data.requestedAt || data.createdAt);
              const personName = String(data.personDisplayName || 'Someone').trim() || 'Someone';
              items.push({
                id: `admin-join:${cid}:${d.id}`,
                kind: 'admin_join_request',
                title: `${personName} asked to join ${commName}`,
                subtitle: 'Join request waiting for approval',
                createdAtMs: ms,
                createdAtIso: toIso(data.requestedAt || data.createdAt),
                isActionRequired: true,
                isUnread: true,
                communityId: cid,
                communityName: commName,
              });
            }
          })
          .catch(() => undefined),
      );

      communityTasks.push(
        getDocs(
          query(
            collection(db, 'communities', cid, 'resources'),
            where('status', '==', 'waiting_approval'),
            limit(25),
          ),
        )
          .then((snap) => {
            for (const d of snap.docs) {
              const data = d.data() as Record<string, unknown>;
              const ms = toMs(data.updatedAt || data.createdAt);
              const resTitle = String(data.title || 'Untitled item').trim();
              const kind = String(data.kind || '');
              const kindLabel = kind === 'opportunity' ? 'Opportunity' : 'Resource';
              items.push({
                id: `admin-res:${cid}:${d.id}`,
                kind: 'admin_resource_approval',
                title: resTitle,
                subtitle: `${commName} · ${kindLabel} waiting for approval`,
                createdAtMs: ms,
                createdAtIso: toIso(data.updatedAt || data.createdAt),
                isActionRequired: true,
                isUnread: true,
                communityId: cid,
                communityName: commName,
              });
            }
          })
          .catch(() => undefined),
      );
    }
  }

  // 5. Place approvers & platform admins: pending place facts / opportunities awaiting approval
  if ((isPlaceApprover || isPlatformAdmin) && prefs.adminApprovals) {
    communityTasks.push(
      listPublicPlacesFs()
        .then(async (places) => {
          const relevantPlaces = places.filter(
            (p) =>
              isPlatformAdmin ||
              (emailLower && p.approverEmail?.trim().toLowerCase() === emailLower),
          );
          await Promise.all(
            relevantPlaces.slice(0, 12).map((place) =>
              getDocs(
                query(
                  collection(db, 'places', place.id, 'facts'),
                  where('status', '==', 'pending'),
                  limit(20),
                ),
              )
                .then((snap) => {
                  for (const d of snap.docs) {
                    const data = d.data() as Record<string, unknown>;
                    const ms = toMs(data.createdAt);
                    const catLabel = formatPlaceFactCategory(String(data.category || ''));
                    const factTitle = String(data.title || '').trim();
                    items.push({
                      id: `admin-place-fact:${place.id}:${d.id}`,
                      kind: 'admin_place_fact_approval',
                      title: factTitle || `${catLabel} for ${place.name}`,
                      subtitle: `${place.name} · ${catLabel} waiting for approval`,
                      createdAtMs: ms,
                      createdAtIso: toIso(data.createdAt),
                      isActionRequired: true,
                      isUnread: true,
                      placeTarget: {
                        placeId: place.id,
                        name: place.name,
                        district: place.district || undefined,
                        region: place.region || undefined,
                        country: place.country || undefined,
                      },
                    });
                  }
                })
                .catch(() => undefined),
            ),
          );
        })
        .catch(() => undefined),
    );
  }

  // 5b. Platform admin: pending steward requests awaiting review
  if (isPlatformAdmin && prefs.adminApprovals) {
    communityTasks.push(
      getDocs(
        query(
          collection(db, 'stewardRequests'),
          where('status', '==', 'pending'),
          limit(25),
        ),
      )
        .then((snap) => {
          for (const d of snap.docs) {
            const data = d.data() as Record<string, unknown>;
            const ms = toMs(data.updatedAt || data.createdAt);
            const cName = String(data.communityName || 'a community');
            const aName = String(data.applicantName || 'Someone');
            items.push({
              id: `admin-stew-req:${d.id}`,
              kind: 'admin_steward_request',
              title: `${aName} asked to steward ${cName}`,
              subtitle: 'Steward request waiting for admin review',
              createdAtMs: ms,
              createdAtIso: toIso(data.updatedAt || data.createdAt),
              isActionRequired: true,
              isUnread: true,
              stewardRequestId: d.id,
              communityId: String(data.communityId || '') || undefined,
              communityName: cName,
            });
          }
        })
        .catch(() => undefined),
    );
  }

  await Promise.all(communityTasks);

  // Single list, newest first
  items.sort((a, b) => b.createdAtMs - a.createdAtMs);

  const unreadCount = items.filter((item) => item.isUnread).length;

  return {
    items,
    unreadCount,
    hasAdminRole,
  };
}
