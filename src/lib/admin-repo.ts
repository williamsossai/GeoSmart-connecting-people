import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  recordEngagementMetricFs,
} from './internal-metrics.ts';
import {
  approveCommunityResourceFs,
  computeActivationProgressPercent,
  DEFAULT_COMMUNITY_ACTIVATION_THRESHOLD,
  DEFAULT_COMMUNITY_MIN_GROUP_SIZE,
  mapStewardInviteDoc,
  mapStewardRequestDoc,
  reviewPlaceFactFs,
  sendBackCommunityResourceFs,
} from './firestore-repo.ts';
import { buildCommunitySearchTerms } from './community-search.ts';
import type {
  AdminAccessLogEntry,
  AdminActiveCommunityDisputeSummary,
  AdminActiveCommunityVerificationSummary,
  AdminPendingOpportunityItem,
  AdminPendingPlaceFactItem,
  AdminPendingResourceItem,
  AdminRoleRecord,
  CommunitySteward,
  CommunityStewardActionStatus,
  CommunityStewardActionType,
  CommunityStewardGroup,
  CommunityStewardRole,
  CommunityStewardStatus,
  ModerationReportRecord,
  ModerationReportStatus,
  PaginatedAdminLogsResult,
  PlaceApproverRecord,
  PlatformConfigDefaultsRecord,
  Release2CommunityKind,
  StewardInviteRecord,
  StewardRefereeRecord,
  StewardRequestRecord,
  StewardRequestStatus,
  StewardRequestTimelineEntry,
  SystemErrorRecord,
} from '../types.ts';

const FALLBACK_PLACE_APPROVER_EMAILS = [
  'alphaonesolutionsltd@gmail.com',
  'samsonossai4life@gmail.com',
];

function clamp(v: string | null | undefined, max: number): string {
  return String(v || '').trim().slice(0, max);
}

function isValidSafeDocId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function toNumericId(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.max(1, (h >>> 0) % 2147483647);
}

function generateSafeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function tsToIso(value: unknown): string {
  if (!value) return new Date(0).toISOString();
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date(0).toISOString();
}

function tsToMs(value: unknown): number {
  const ms = new Date(tsToIso(value)).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function requireVerifiedAdminUser() {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified administrator sign-in required.');
  }
  return user;
}

export function isBootstrapAdminEmail(email: string | null | undefined): boolean {
  return String(email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
}

async function writeAdminAuditLog(input: {
  action: string;
  targetUid?: string;
  targetAccountCode?: string;
  reason: string;
  result?: 'SUCCESS' | 'DENIED' | 'ERROR';
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  const logId = generateSafeId('log');
  const targetUid = clamp(input.targetUid || '', 128);
  try {
    await setDoc(doc(db, 'adminLogs', logId), {
      id: logId,
      numericId: toNumericId(logId),
      adminUid: adminUser.uid,
      adminNumericId: toNumericId(adminUser.uid),
      adminEmail: clamp((adminUser.email || '').toLowerCase(), 254),
      action: clamp(input.action, 80) || 'ADMIN_ACTION',
      targetUid,
      targetNumericId: targetUid ? toNumericId(targetUid) : 0,
      targetAccountCode: clamp(input.targetAccountCode || '', 80),
      reason: clamp(input.reason, 240) || 'Administrative action',
      result: input.result || 'SUCCESS',
      timestamp: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `adminLogs/${logId}`);
  }
}

export async function adminRecordMobileAuthAuditFs(input: {
  action: string;
  previousValue: string;
  newValue: string;
  reason: string;
  result?: 'SUCCESS' | 'DENIED' | 'ERROR';
}): Promise<void> {
  const combinedReason = clamp(
    `${input.reason.trim()} | Prev: ${input.previousValue} -> New: ${input.newValue}`,
    240,
  );
  await writeAdminAuditLog({
    action: clamp(input.action, 80) || 'MOBILE_AUTH_CONFIG_UPDATED',
    targetAccountCode: 'MOBILE_AUTH',
    reason: combinedReason,
    result: input.result || 'SUCCESS',
  });
}

// ============================================================================
// Slice 1: Live System Health, PII-Free Errors & Server-Side Top-Level Counts
// ============================================================================

export async function getAdminSystemHealthFs(): Promise<{
  database: 'healthy' | 'degraded' | 'error';
  dbLatencyMs: number;
  authService: 'healthy' | 'degraded';
  authCheckStatus: 'verified' | 'unverified' | 'error';
  sessionDurationSeconds: number;
  recentErrorCount24h: number;
  recentErrorCount7d: number;
  recentErrors: SystemErrorRecord[];
  timestamp: string;
}> {
  const user = requireVerifiedAdminUser();
  const started = performance.now();

  let database: 'healthy' | 'degraded' | 'error' = 'healthy';
  try {
    await getDoc(doc(db, 'test', 'connection'));
  } catch {
    database = 'degraded';
  }
  const dbLatencyMs = Math.max(1, Math.round(performance.now() - started));

  let authService: 'healthy' | 'degraded' = 'healthy';
  let authCheckStatus: 'verified' | 'unverified' | 'error' = 'verified';
  try {
    const tokenRes = await user.getIdTokenResult();
    if (!tokenRes?.token || !user.emailVerified) {
      authService = 'degraded';
      authCheckStatus = 'unverified';
    }
  } catch {
    authService = 'degraded';
    authCheckStatus = 'error';
  }

  let recentErrors: SystemErrorRecord[] = [];
  let recentErrorCount24h = 0;
  let recentErrorCount7d = 0;
  const nowMs = Date.now();
  const dayAgoMs = nowMs - 24 * 60 * 60 * 1000;
  const weekAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000;

  try {
    const snap = await getDocs(
      query(collection(db, 'systemErrors'), orderBy('createdAt', 'desc'), limit(100)),
    );
    const all = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      const createdAt = tsToIso(data.createdAt);
      const ms = tsToMs(data.createdAt);
      if (ms >= dayAgoMs) recentErrorCount24h++;
      if (ms >= weekAgoMs) recentErrorCount7d++;
      return {
        id: d.id,
        code: String(data.code || 'unknown'),
        operationType: (String(data.operationType || 'runtime') as SystemErrorRecord['operationType']),
        module: String(data.module || 'app'),
        createdAt,
      };
    });
    recentErrors = all.slice(0, 20);
  } catch {
    // systemErrors may be empty or not yet populated
  }

  return {
    database,
    dbLatencyMs,
    authService,
    authCheckStatus,
    sessionDurationSeconds: Math.floor(performance.now() / 1000),
    recentErrorCount24h,
    recentErrorCount7d,
    recentErrors,
    timestamp: new Date().toISOString(),
  };
}

export async function adminClearSystemErrorsFs(): Promise<number> {
  requireVerifiedAdminUser();
  const snap = await getDocs(query(collection(db, 'systemErrors'), limit(100)));
  if (snap.empty) return 0;
  const batch = writeBatch(db);
  for (const d of snap.docs) {
    batch.delete(d.ref);
  }
  await batch.commit();
  await writeAdminAuditLog({
    action: 'CLEAR_SYSTEM_ERRORS',
    reason: `Cleared ${snap.size} system error telemetry records`,
  });
  return snap.size;
}

export async function adminGetTopLevelCountsFs(): Promise<{
  usersCount: number;
  communitiesCount: number;
  placesCount: number;
  publicOpportunitiesCount: number;
  discoverableProfilesCount: number;
  invitationsCount: number;
  adminLogsCount: number;
  openModerationReportsCount: number;
}> {
  requireVerifiedAdminUser();
  const safeCount = async (q: Parameters<typeof getCountFromServer>[0]): Promise<number> => {
    try {
      const snap = await getCountFromServer(q);
      return snap.data().count;
    } catch {
      return 0;
    }
  };

  const [
    usersCount,
    communitiesCount,
    placesCount,
    publicOpportunitiesCount,
    discoverableProfilesCount,
    invitationsCount,
    adminLogsCount,
    openModerationReportsCount,
  ] = await Promise.all([
    safeCount(collection(db, 'users')),
    safeCount(collection(db, 'communities')),
    safeCount(collection(db, 'places')),
    safeCount(collection(db, 'publicOpportunities')),
    safeCount(query(collection(db, 'discoverablePeople'), where('enabled', '==', true))),
    safeCount(collection(db, 'familyInvitations')),
    safeCount(collection(db, 'adminLogs')),
    safeCount(query(collection(db, 'moderationReports'), where('status', '==', 'open'))),
  ]);

  return {
    usersCount,
    communitiesCount,
    placesCount,
    publicOpportunitiesCount,
    discoverableProfilesCount,
    invitationsCount,
    adminLogsCount,
    openModerationReportsCount,
  };
}

// ============================================================================
// Slice 2: Central Approvals & Moderation Queues
// ============================================================================

export async function adminListPendingPlaceFactsFs(): Promise<AdminPendingPlaceFactItem[]> {
  requireVerifiedAdminUser();
  let snap;
  try {
    snap = await getDocs(
      query(collectionGroup(db, 'facts'), where('status', '==', 'pending'), limit(100)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'places/*/facts');
  }

  const placeCache = new Map<string, { name: string; country: string }>();
  const placeIds = new Set<string>();
  for (const d of snap.docs) {
    const pid = d.ref.parent.parent?.id || '';
    if (pid) placeIds.add(pid);
  }

  await Promise.all(
    Array.from(placeIds).map(async (pid) => {
      try {
        const pSnap = await getDoc(doc(db, 'places', pid));
        if (pSnap.exists()) {
          const p = pSnap.data() as Record<string, unknown>;
          placeCache.set(pid, {
            name: String(p.name || pid),
            country: String(p.country || ''),
          });
        }
      } catch {
        // Fallback to placeId
      }
    }),
  );

  return snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      const placeId = d.ref.parent.parent?.id || String(data.placeId || '');
      const placeMeta = placeCache.get(placeId);
      return {
        id: d.id,
        placeId,
        placeName: placeMeta?.name || placeId,
        placeCountry: placeMeta?.country || '',
        category: String(data.category || 'overview'),
        title: String(data.title || 'Untitled fact'),
        body: String(data.body || ''),
        sourceLabel: String(data.sourceLabel || ''),
        trustLevel: String(data.trustLabel || 'estimated'),
        status: (String(data.status || 'pending') as AdminPendingPlaceFactItem['status']),
        submittedByName: String(data.submittedByName || 'Member'),
        createdAt: tsToIso(data.createdAt),
      };
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function adminReviewQueuedPlaceFactFs(input: {
  placeId: string;
  factId: string;
  decision: 'approve' | 'reject';
  awardCommunityVerified?: boolean;
  reason?: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  await reviewPlaceFactFs(
    adminUser.uid,
    adminUser.displayName || adminUser.email || 'Platform Admin',
    input.placeId,
    input.factId,
    {
      decision: input.decision,
      awardCommunityVerified: input.awardCommunityVerified,
    },
  );
  void recordEngagementMetricFs({
    placeFactsPending: -1,
    ...(input.decision === 'approve' ? { placeFactsApproved: 1 } : {}),
  });
  await writeAdminAuditLog({
    action: input.decision === 'approve' ? 'APPROVE_PLACE_FACT' : 'REJECT_PLACE_FACT',
    targetAccountCode: `${input.placeId}/${input.factId}`.slice(0, 80),
    reason: clamp(input.reason, 240) || `Place fact ${input.decision}d from Admin Console`,
  });
}

export async function adminListPendingResourcesAndOpportunitiesFs(): Promise<{
  resources: AdminPendingResourceItem[];
  opportunities: AdminPendingOpportunityItem[];
}> {
  requireVerifiedAdminUser();
  const [resSnap, oppSnap] = await Promise.all([
    getDocs(
      query(
        collectionGroup(db, 'resources'),
        where('status', '==', 'waiting_approval'),
        limit(100),
      ),
    ).catch((err) => {
      handleFirestoreError(err, OperationType.LIST, 'communities/*/resources');
    }),
    getDocs(query(collection(db, 'publicOpportunities'), limit(100))).catch(() => null),
  ]);

  const commIds = new Set<string>();
  for (const d of resSnap.docs) {
    const cid = d.ref.parent.parent?.id || '';
    if (cid) commIds.add(cid);
  }
  if (oppSnap) {
    for (const d of oppSnap.docs) {
      const cid = String((d.data() as Record<string, unknown>).communityId || '');
      if (cid) commIds.add(cid);
    }
  }

  const commNames = new Map<string, string>();
  await Promise.all(
    Array.from(commIds).map(async (cid) => {
      try {
        const cSnap = await getDoc(doc(db, 'communities', cid));
        if (cSnap.exists()) {
          commNames.set(cid, String((cSnap.data() as Record<string, unknown>).name || cid));
        }
      } catch {
        // ignore
      }
    }),
  );

  const resources: AdminPendingResourceItem[] = resSnap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      const communityId = d.ref.parent.parent?.id || String(data.communityId || '');
      return {
        id: d.id,
        communityId,
        communityName: commNames.get(communityId) || communityId,
        kind: String(data.resourceKind || 'document'),
        title: String(data.title || 'Untitled resource'),
        summary: String(data.summary || ''),
        status: String(data.status || 'waiting_approval'),
        sensitiveKind: String(data.involvesLandOrLeaders ? 'Land or Leadership' : 'Standard'),
        createdByName: String(data.createdByName || 'Community Steward'),
        createdAt: tsToIso(data.createdAt),
      };
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const opportunities: AdminPendingOpportunityItem[] = oppSnap
    ? oppSnap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          const communityId = String(data.communityId || '');
          return {
            id: d.id,
            communityId,
            communityName: commNames.get(communityId) || String(data.communityName || communityId),
            title: String(data.title || 'Untitled opportunity'),
            summary: String(data.summary || ''),
            askType: String(data.askType || 'partnership'),
            status: String(data.status || 'published'),
            createdAt: tsToIso(data.createdAt),
          };
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    : [];

  return { resources, opportunities };
}

export async function adminReviewQueuedResourceFs(input: {
  communityId: string;
  resourceId: string;
  decision: 'approve' | 'return';
  note: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  if (input.decision === 'approve') {
    await approveCommunityResourceFs(adminUser.uid, input.communityId, input.resourceId, input.note);
    void recordEngagementMetricFs({
      communityResourcesPending: -1,
      communityResourcesPublished: 1,
    });
  } else {
    await sendBackCommunityResourceFs(input.communityId, input.resourceId, input.note);
    void recordEngagementMetricFs({
      communityResourcesPending: -1,
    });
  }
  await writeAdminAuditLog({
    action: input.decision === 'approve' ? 'APPROVE_COMMUNITY_RESOURCE' : 'RETURN_COMMUNITY_RESOURCE',
    targetAccountCode: `${input.communityId}/${input.resourceId}`.slice(0, 80),
    reason: clamp(input.note, 240) || `Resource ${input.decision}ed from Admin Console`,
  });
}

export async function adminListModerationReportsFs(
  statusFilter: 'all' | ModerationReportStatus = 'all',
): Promise<ModerationReportRecord[]> {
  requireVerifiedAdminUser();
  const baseRef = collection(db, 'moderationReports');
  const q =
    statusFilter === 'all'
      ? query(baseRef, orderBy('createdAt', 'desc'), limit(100))
      : query(baseRef, where('status', '==', statusFilter), limit(100));

  let snap;
  try {
    snap = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'moderationReports');
  }

  return snap.docs
    .map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        targetKind: (String(data.targetKind || 'community_notice') as ModerationReportRecord['targetKind']),
        targetId: String(data.targetId || ''),
        scopeCode: String(data.scopeCode || ''),
        scopeName: String(data.scopeName || ''),
        reason: String(data.reason || 'other'),
        reporterNote: String(data.reporterNote || ''),
        reporterUid: String(data.reporterUid || ''),
        status: (String(data.status || 'open') as ModerationReportStatus),
        reviewedByUid: String(data.reviewedByUid || ''),
        resolutionNote: String(data.resolutionNote || ''),
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      };
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function adminResolveModerationReportFs(input: {
  reportId: string;
  status: Exclude<ModerationReportStatus, 'open'>;
  resolutionNote: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  const cleanId = clamp(input.reportId, 128);
  const cleanNote = clamp(input.resolutionNote, 400);
  if (!isValidSafeDocId(cleanId)) {
    throw new Error('Invalid moderation report ID.');
  }
  if (cleanNote.length < 3) {
    throw new Error('Add a short resolution note for the audit trail.');
  }
  const ref = doc(db, 'moderationReports', cleanId);
  try {
    await updateDoc(ref, {
      status: input.status,
      reviewedByUid: adminUser.uid,
      resolutionNote: cleanNote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }
  await writeAdminAuditLog({
    action: `MODERATION_REPORT_${input.status.toUpperCase()}`,
    targetAccountCode: cleanId,
    reason: cleanNote,
  });
}

// ============================================================================
// Slice 3: Active Community Verification & Dispute Oversight (Rule #14 Safe)
// ============================================================================

export async function adminGetActiveCommunitiesOversightFs(): Promise<{
  formingCommunitiesMaskedCount: number;
  activeCommunities: AdminActiveCommunityVerificationSummary[];
  disputes: AdminActiveCommunityDisputeSummary[];
}> {
  requireVerifiedAdminUser();
  let commSnap;
  try {
    commSnap = await getDocs(query(collection(db, 'communities'), limit(200)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'communities');
  }

  let formingCommunitiesMaskedCount = 0;
  const activeDocs: Array<{ id: string; name: string; kind: string }> = [];
  for (const d of commSnap.docs) {
    const data = d.data() as Record<string, unknown>;
    if (data.status === 'active') {
      activeDocs.push({
        id: d.id,
        name: String(data.name || d.id),
        kind: String(data.communityKind || 'village'),
      });
    } else {
      formingCommunitiesMaskedCount++;
    }
  }

  const activeCommunities: AdminActiveCommunityVerificationSummary[] = [];
  const allDisputes: AdminActiveCommunityDisputeSummary[] = [];

  await Promise.all(
    activeDocs.slice(0, 40).map(async (comm) => {
      const [verifSnap, dispSnap, actSnap] = await Promise.all([
        getDocs(query(collection(db, 'communities', comm.id, 'verifications'), limit(200))).catch(() => null),
        getDocs(query(collection(db, 'communities', comm.id, 'disputes'), limit(100))).catch(() => null),
        getDocs(query(collection(db, 'communities', comm.id, 'stewardActions'), limit(25))).catch(() => null),
      ]);

      let selfReportedCount = 0;
      let communityConfirmedCount = 0;
      let verifiedCount = 0;
      if (verifSnap) {
        for (const v of verifSnap.docs) {
          const tier = String((v.data() as Record<string, unknown>).tier || 'self-reported');
          if (tier === 'verified') verifiedCount++;
          else if (tier === 'community-confirmed') communityConfirmedCount++;
          else selfReportedCount++;
        }
      }

      let openDisputesCount = 0;
      let closedDisputesCount = 0;
      if (dispSnap) {
        for (const dd of dispSnap.docs) {
          const data = dd.data() as Record<string, unknown>;
          const status = String(data.status || 'open');
          if (status === 'resolved' || status === 'closed' || status === 'dismissed') {
            closedDisputesCount++;
          } else {
            openDisputesCount++;
          }
          const alts = Array.isArray(data.alternativeAccounts) ? data.alternativeAccounts : [];
          allDisputes.push({
            id: dd.id,
            communityId: comm.id,
            communityName: comm.name,
            targetKind: String(data.targetKind || 'record'),
            targetLabel: String(data.targetLabel || data.targetId || 'Contested record'),
            reason: String(data.reason || ''),
            status,
            alternativeAccountsCount: alts.length,
            decisionSummary: String(data.stewardDecision || data.outcomeSummary || ''),
            createdAt: tsToIso(data.createdAt),
          });
        }
      }

      const recentStewardActions = actSnap
        ? actSnap.docs
            .map((a) => {
              const data = a.data() as Record<string, unknown>;
              return {
                id: a.id,
                actionType: String(data.actionType || 'steward_action'),
                targetLabel: String(data.targetLabel || data.targetId || ''),
                status: String(data.status || 'executed'),
                reason: String(data.reason || ''),
                createdAt: tsToIso(data.createdAt),
              };
            })
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, 8)
        : [];

      activeCommunities.push({
        communityId: comm.id,
        communityName: comm.name,
        communityKind: comm.kind,
        selfReportedCount,
        communityConfirmedCount,
        verifiedCount,
        totalVerifications: selfReportedCount + communityConfirmedCount + verifiedCount,
        openDisputesCount,
        closedDisputesCount,
        recentStewardActions,
      });
    }),
  );

  activeCommunities.sort((a, b) => b.openDisputesCount - a.openDisputesCount || a.communityName.localeCompare(b.communityName));
  allDisputes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return {
    formingCommunitiesMaskedCount,
    activeCommunities,
    disputes: allDisputes,
  };
}

// ============================================================================
// Slice 4: Platform & Role Configuration + Paginated Audit Logs
// ============================================================================

export async function adminListRolesAndApproversFs(): Promise<{
  admins: AdminRoleRecord[];
  placeApprovers: PlaceApproverRecord[];
  isCurrentUserBootstrapAdmin: boolean;
}> {
  const currentUser = requireVerifiedAdminUser();
  const [adminsSnap, approversSnap] = await Promise.all([
    getDocs(query(collection(db, 'admins'), limit(100))).catch((err) => {
      handleFirestoreError(err, OperationType.LIST, 'admins');
    }),
    getDocs(query(collection(db, 'placeApprovers'), limit(100))).catch((err) => {
      handleFirestoreError(err, OperationType.LIST, 'placeApprovers');
    }),
  ]);

  const admins: AdminRoleRecord[] = adminsSnap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    const email = String(data.email || '').toLowerCase();
    return {
      uid: d.id,
      email,
      displayName: email,
      isBootstrap: email === BOOTSTRAP_ADMIN_EMAIL,
      createdAt: tsToIso(data.createdAt),
    };
  });

  if (!admins.some((a) => a.email === BOOTSTRAP_ADMIN_EMAIL)) {
    admins.unshift({
      uid: 'bootstrap_admin',
      email: BOOTSTRAP_ADMIN_EMAIL,
      displayName: 'Bootstrap Platform Admin',
      isBootstrap: true,
      createdAt: '',
    });
  }

  const placeApprovers: PlaceApproverRecord[] = approversSnap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    const email = String(data.email || '').toLowerCase();
    return {
      uid: d.id,
      email,
      displayName: String(data.displayName || email),
      appointedByUid: String(data.appointedByUid || ''),
      reason: String(data.reason || ''),
      isFallbackDefault: FALLBACK_PLACE_APPROVER_EMAILS.includes(email),
      createdAt: tsToIso(data.createdAt),
    };
  });

  for (const fallbackEmail of FALLBACK_PLACE_APPROVER_EMAILS) {
    if (!placeApprovers.some((p) => p.email === fallbackEmail)) {
      placeApprovers.push({
        uid: `fallback_${fallbackEmail.split('@')[0]}`,
        email: fallbackEmail,
        displayName: fallbackEmail === BOOTSTRAP_ADMIN_EMAIL ? 'Bootstrap Admin (Default)' : 'Interim Place Approver (Default)',
        appointedByUid: 'system',
        reason: 'Configured fallback place approver in security rules',
        isFallbackDefault: true,
        createdAt: '',
      });
    }
  }

  return {
    admins,
    placeApprovers,
    isCurrentUserBootstrapAdmin: isBootstrapAdminEmail(currentUser.email),
  };
}

export async function adminGrantPlatformAdminFs(input: {
  targetUid: string;
  targetEmail: string;
  reason: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  if (!isBootstrapAdminEmail(adminUser.email)) {
    throw new Error('Only the bootstrap administrator can appoint platform administrators.');
  }
  const cleanUid = clamp(input.targetUid, 128);
  const cleanEmail = clamp(input.targetEmail, 254).toLowerCase();
  const cleanReason = clamp(input.reason, 240);
  if (!isValidSafeDocId(cleanUid) || !cleanEmail.includes('@') || cleanReason.length < 3) {
    throw new Error('Select a valid user and provide a short reason.');
  }

  const batch = writeBatch(db);
  batch.set(doc(db, 'admins', cleanUid), {
    uid: cleanUid,
    email: cleanEmail,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users', cleanUid), {
    role: 'admin',
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${cleanUid}`);
  }

  await writeAdminAuditLog({
    action: 'GRANT_PLATFORM_ADMIN',
    targetUid: cleanUid,
    targetAccountCode: cleanEmail.slice(0, 80),
    reason: cleanReason,
  });
}

export async function adminRevokePlatformAdminFs(input: {
  targetUid: string;
  targetEmail: string;
  reason: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  if (!isBootstrapAdminEmail(adminUser.email)) {
    throw new Error('Only the bootstrap administrator can revoke platform administrators.');
  }
  const cleanUid = clamp(input.targetUid, 128);
  const cleanReason = clamp(input.reason, 240);
  if (!isValidSafeDocId(cleanUid) || cleanUid === adminUser.uid) {
    throw new Error('You cannot remove your own bootstrap administrator role.');
  }
  if (cleanReason.length < 3) {
    throw new Error('Provide a short reason for revoking administrator access.');
  }

  const batch = writeBatch(db);
  batch.delete(doc(db, 'admins', cleanUid));
  batch.update(doc(db, 'users', cleanUid), {
    role: 'user',
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${cleanUid}`);
  }

  await writeAdminAuditLog({
    action: 'REVOKE_PLATFORM_ADMIN',
    targetUid: cleanUid,
    targetAccountCode: clamp(input.targetEmail, 80),
    reason: cleanReason,
  });
}

export async function adminAddPlaceApproverFs(input: {
  targetUid: string;
  targetEmail: string;
  targetDisplayName: string;
  reason: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  if (!isBootstrapAdminEmail(adminUser.email)) {
    throw new Error('Only the bootstrap administrator can add place approvers.');
  }
  const cleanUid = clamp(input.targetUid, 128);
  const cleanEmail = clamp(input.targetEmail, 254).toLowerCase();
  const cleanName = clamp(input.targetDisplayName || cleanEmail, 120);
  const cleanReason = clamp(input.reason, 240);
  if (!isValidSafeDocId(cleanUid) || !cleanEmail.includes('@') || cleanReason.length < 3) {
    throw new Error('Select a valid user and provide a short reason.');
  }

  const ref = doc(db, 'placeApprovers', cleanUid);
  try {
    await setDoc(ref, {
      uid: cleanUid,
      email: cleanEmail,
      displayName: cleanName,
      appointedByUid: adminUser.uid,
      reason: cleanReason,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'ADD_PLACE_APPROVER',
    targetUid: cleanUid,
    targetAccountCode: cleanEmail.slice(0, 80),
    reason: cleanReason,
  });
}

export async function adminRemovePlaceApproverFs(input: {
  targetUid: string;
  targetEmail: string;
  reason: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  if (!isBootstrapAdminEmail(adminUser.email)) {
    throw new Error('Only the bootstrap administrator can remove place approvers.');
  }
  const cleanUid = clamp(input.targetUid, 128);
  const cleanReason = clamp(input.reason, 240);
  if (!isValidSafeDocId(cleanUid) || cleanReason.length < 3) {
    throw new Error('Provide a short reason for removing this place approver.');
  }

  const ref = doc(db, 'placeApprovers', cleanUid);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'REMOVE_PLACE_APPROVER',
    targetUid: cleanUid,
    targetAccountCode: clamp(input.targetEmail, 80),
    reason: cleanReason,
  });
}

export async function getPlatformConfigDefaultsFs(): Promise<PlatformConfigDefaultsRecord> {
  requireVerifiedAdminUser();
  const ref = doc(db, 'platformConfig', 'defaults');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      const minGroup = Math.max(5, Math.min(100, Math.trunc(Number(data.defaultMinGroupSize || 5))));
      const actThresh = Math.max(minGroup, Math.min(500, Math.trunc(Number(data.defaultActivationThreshold || 20))));
      return {
        id: 'defaults',
        defaultMinGroupSize: minGroup,
        defaultActivationThreshold: actThresh,
        stewardRequestsEnabled: data.stewardRequestsEnabled === true,
        updatedByUid: String(data.updatedByUid || ''),
        updatedAt: tsToIso(data.updatedAt),
      };
    }
  } catch {
    // Fallback to built-in defaults
  }
  return {
    id: 'defaults',
    defaultMinGroupSize: 5,
    defaultActivationThreshold: 20,
    stewardRequestsEnabled: false,
    updatedByUid: '',
    updatedAt: '',
  };
}

export async function adminUpdatePlatformConfigDefaultsFs(input: {
  defaultMinGroupSize: number;
  defaultActivationThreshold: number;
  stewardRequestsEnabled?: boolean;
  reason: string;
}): Promise<PlatformConfigDefaultsRecord> {
  const adminUser = requireVerifiedAdminUser();
  const minGroup = Math.trunc(Number(input.defaultMinGroupSize));
  const actThresh = Math.trunc(Number(input.defaultActivationThreshold));
  const cleanReason = clamp(input.reason, 240);
  if (!Number.isFinite(minGroup) || minGroup < 5 || minGroup > 100) {
    throw new Error('Minimum group size must be between 5 and 100 (Privacy Rule 15).');
  }
  if (!Number.isFinite(actThresh) || actThresh < minGroup || actThresh > 500) {
    throw new Error('Activation threshold must be at least the minimum group size and at most 500.');
  }
  if (cleanReason.length < 3) {
    throw new Error('Provide a short reason for changing platform policy defaults.');
  }

  let stewardRequestsEnabled = false;
  if (typeof input.stewardRequestsEnabled === 'boolean') {
    stewardRequestsEnabled = input.stewardRequestsEnabled;
  } else {
    const existing = await getPlatformConfigDefaultsFs();
    stewardRequestsEnabled = existing.stewardRequestsEnabled === true;
  }

  const ref = doc(db, 'platformConfig', 'defaults');
  try {
    await setDoc(ref, {
      id: 'defaults',
      defaultMinGroupSize: minGroup,
      defaultActivationThreshold: actThresh,
      stewardRequestsEnabled,
      updatedByUid: adminUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'UPDATE_PLATFORM_DEFAULTS',
    targetAccountCode: `min:${minGroup}_act:${actThresh}_stewReq:${stewardRequestsEnabled ? 'on' : 'off'}`,
    reason: cleanReason,
  });

  return {
    id: 'defaults',
    defaultMinGroupSize: minGroup,
    defaultActivationThreshold: actThresh,
    stewardRequestsEnabled,
    updatedByUid: adminUser.uid,
    updatedAt: new Date().toISOString(),
  };
}

export async function adminListPaginatedLogsFs(options: {
  pageSize?: number;
  actionFilter?: string;
  resultFilter?: 'ALL' | 'SUCCESS' | 'DENIED' | 'ERROR';
  dateFromIso?: string;
  dateToIso?: string;
  offset?: number;
}): Promise<PaginatedAdminLogsResult> {
  requireVerifiedAdminUser();
  const pageSize = Math.max(10, Math.min(100, options.pageSize || 50));
  const offset = Math.max(0, options.offset || 0);
  const fetchLimit = Math.min(500, offset + pageSize + 1);

  const [snap, countSnap] = await Promise.all([
    getDocs(query(collection(db, 'adminLogs'), orderBy('timestamp', 'desc'), limit(fetchLimit))).catch((err) => {
      handleFirestoreError(err, OperationType.LIST, 'adminLogs');
    }),
    getCountFromServer(collection(db, 'adminLogs')).catch(() => null),
  ]);

  const actionQ = (options.actionFilter || '').trim().toUpperCase();
  const resultQ = options.resultFilter || 'ALL';
  const fromMs = options.dateFromIso ? new Date(`${options.dateFromIso}T00:00:00.000Z`).getTime() : 0;
  const toMs = options.dateToIso ? new Date(`${options.dateToIso}T23:59:59.999Z`).getTime() : Number.MAX_SAFE_INTEGER;

  const filtered = snap.docs
    .map((d) => {
      const l = d.data() as Record<string, unknown>;
      const ms = tsToMs(l.timestamp);
      return {
        docId: d.id,
        ms,
        entry: {
          id: Number(l.numericId || toNumericId(d.id)),
          adminUserId: Number(l.adminNumericId || 0),
          adminEmail: String(l.adminEmail || ''),
          action: String(l.action || ''),
          targetUserId: Number(l.targetNumericId || 0) || null,
          targetAccountCode: String(l.targetAccountCode || '') || null,
          reason: String(l.reason || ''),
          result: (String(l.result || 'SUCCESS') as AdminAccessLogEntry['result']),
          timestamp: tsToIso(l.timestamp),
        } as AdminAccessLogEntry,
      };
    })
    .filter(({ entry, ms }) => {
      if (actionQ && !entry.action.toUpperCase().includes(actionQ)) return false;
      if (resultQ !== 'ALL' && entry.result !== resultQ) return false;
      if (fromMs && ms < fromMs) return false;
      if (toMs !== Number.MAX_SAFE_INTEGER && ms > toMs) return false;
      return true;
    });

  const pageSlice = filtered.slice(offset, offset + pageSize);
  const lastItem = pageSlice[pageSlice.length - 1];
  const hasMore = filtered.length > offset + pageSize;

  return {
    logs: pageSlice.map((x) => x.entry),
    hasMore,
    lastTimestampMs: lastItem ? lastItem.ms : null,
    lastDocId: lastItem ? lastItem.docId : null,
    totalCount: countSnap ? countSnap.data().count : filtered.length,
  };
}

// ============================================================================
// Platform Admin: Communities, Vetted Stewards, Requests & Steward Invites
// ============================================================================

function computeAdminDisplayCounts(
  status: 'forming' | 'active',
  minGroupSize: number,
  resCnt: number,
  extCnt: number,
): { residentDisplayCount: number | null; extendedDisplayCount: number | null } {
  const show = status === 'active' && resCnt >= minGroupSize && extCnt >= minGroupSize;
  return {
    residentDisplayCount: show ? resCnt : null,
    extendedDisplayCount: show ? extCnt : null,
  };
}

export interface AdminCommunityGovernanceItem {
  id: string;
  name: string;
  communityKind: Release2CommunityKind;
  country: string;
  region: string;
  district: string;
  village: string;
  status: 'forming' | 'active';
  stewardCount: number;
  hasVettedSteward: boolean;
  activationThreshold: number;
  minGroupSize: number;
  createdAt: string;
}

export async function adminListCommunitiesGovernanceFs(): Promise<AdminCommunityGovernanceItem[]> {
  requireVerifiedAdminUser();
  const snap = await getDocs(query(collection(db, 'communities'), limit(150))).catch((err) => {
    handleFirestoreError(err, OperationType.LIST, 'communities');
  });
  return snap.docs
    .map((d) => {
      const raw = d.data() as Record<string, unknown>;
      const kind = raw.communityKind;
      return {
        id: d.id,
        name: String(raw.name || ''),
        communityKind: (
          kind === 'clan' || kind === 'association' || kind === 'other' ? kind : 'village'
        ) as Release2CommunityKind,
        country: String(raw.country || ''),
        region: String(raw.region || ''),
        district: String(raw.district || ''),
        village: String(raw.village || ''),
        status: (raw.status === 'active' ? 'active' : 'forming') as 'forming' | 'active',
        stewardCount: typeof raw.stewardCount === 'number' ? raw.stewardCount : 0,
        hasVettedSteward: raw.hasVettedSteward === true,
        activationThreshold:
          typeof raw.activationThreshold === 'number'
            ? raw.activationThreshold
            : DEFAULT_COMMUNITY_ACTIVATION_THRESHOLD,
        minGroupSize:
          typeof raw.minGroupSize === 'number'
            ? raw.minGroupSize
            : DEFAULT_COMMUNITY_MIN_GROUP_SIZE,
        createdAt: tsToIso(raw.createdAt),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function adminListCommunityStewardsFs(
  communityId: string,
): Promise<CommunitySteward[]> {
  requireVerifiedAdminUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) return [];
  const snap = await getDocs(
    query(collection(db, 'communities', cleanCid, 'stewards'), limit(50)),
  ).catch((err) => {
    handleFirestoreError(err, OperationType.LIST, `communities/${cleanCid}/stewards`);
  });
  return snap.docs.map((d) => {
    const raw = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      numericId: typeof raw.numericId === 'number' ? raw.numericId : toNumericId(d.id),
      communityId: cleanCid,
      personUid: String(raw.personUid || d.id),
      personDisplayName: String(raw.personDisplayName || 'Steward'),
      role: (raw.role === 'founding_steward' || raw.role === 'elder_advisor' || raw.role === 'field_agent'
        ? raw.role
        : 'steward') as CommunityStewardRole,
      roleTitle: typeof raw.roleTitle === 'string' ? raw.roleTitle : '',
      stewardGroup: (raw.stewardGroup === 'elders' || raw.stewardGroup === 'women' || raw.stewardGroup === 'youth'
        ? raw.stewardGroup
        : 'general') as CommunityStewardGroup,
      showNameOnProfile: raw.showNameOnProfile === true,
      status: (raw.status === 'stepped_down' || raw.status === 'removed'
        ? raw.status
        : 'active') as CommunityStewardStatus,
      appointedByUid: String(raw.appointedByUid || ''),
      coApprovedByUid: String(raw.coApprovedByUid || ''),
      stewardActionId: String(raw.stewardActionId || ''),
      appointedAtIso: String(raw.appointedAtIso || ''),
      vettedByAdminUid: String(raw.vettedByAdminUid || ''),
      vettedAtIso: String(raw.vettedAtIso || ''),
      inviteId: String(raw.inviteId || ''),
      requestId: String(raw.requestId || ''),
      createdAt: tsToIso(raw.createdAt),
      updatedAt: tsToIso(raw.updatedAt),
    };
  });
}

export async function adminCreateCommunityFs(input: {
  name: string;
  communityKind: Release2CommunityKind;
  country: string;
  region?: string;
  district?: string;
  village?: string;
  description?: string;
  rulesText?: string;
  minGroupSize?: number;
  activationThreshold?: number;
  reason?: string;
}): Promise<{ communityId: string; name: string }> {
  const adminUser = requireVerifiedAdminUser();
  const cleanName = clamp(input.name, 120);
  const cleanCountry = clamp(input.country, 100);
  if (!cleanName) throw new Error('Enter a community name.');
  if (!cleanCountry) throw new Error('Enter the country for this community.');

  const defaults = await getPlatformConfigDefaultsFs().catch(() => ({
    defaultMinGroupSize: DEFAULT_COMMUNITY_MIN_GROUP_SIZE,
    defaultActivationThreshold: DEFAULT_COMMUNITY_ACTIVATION_THRESHOLD,
  }));
  const minGroupSize = Math.max(
    5,
    Math.min(100, Math.trunc(Number(input.minGroupSize || defaults.defaultMinGroupSize))),
  );
  const activationThreshold = Math.max(
    minGroupSize,
    Math.min(10000, Math.trunc(Number(input.activationThreshold || defaults.defaultActivationThreshold))),
  );

  const communityId = generateSafeId('comm');
  const cleanRegion = clamp(input.region || '', 120);
  const cleanDistrict = clamp(input.district || '', 120);
  const cleanVillage = clamp(input.village || '', 120);
  const cleanDescription = clamp(input.description || '', 1500);
  const cleanRulesText =
    clamp(input.rulesText || '', 5000) ||
    'All stewards follow published community rules. Sensitive actions require two vetted stewards to agree and are logged transparently.';
  const cleanKind: Release2CommunityKind =
    input.communityKind === 'clan' ||
    input.communityKind === 'association' ||
    input.communityKind === 'other'
      ? input.communityKind
      : 'village';

  const searchTerms = buildCommunitySearchTerms({
    name: cleanName,
    country: cleanCountry,
    region: cleanRegion,
    district: cleanDistrict,
    village: cleanVillage,
  });

  const commRef = doc(db, 'communities', communityId);
  const discRef = doc(db, 'communityDiscoveries', communityId);
  const cntRef = doc(db, 'communities', communityId, 'stewardCounters', 'summary');

  const batch = writeBatch(db);
  batch.set(commRef, {
    id: communityId,
    numericId: toNumericId(communityId),
    name: cleanName,
    communityKind: cleanKind,
    country: cleanCountry,
    region: cleanRegion,
    district: cleanDistrict,
    village: cleanVillage,
    description: cleanDescription,
    status: 'forming',
    minGroupSize,
    activationThreshold,
    activationProgressPercent: 0,
    residentDisplayCount: null,
    extendedDisplayCount: null,
    stewardCount: 0,
    hasVettedSteward: false,
    rulesText: cleanRulesText,
    creatorUid: adminUser.uid,
    lastGovernanceActionId: '',
    photoUrl: '',
    joinMode: 'request',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(discRef, {
    id: communityId,
    numericId: toNumericId(communityId),
    communityId,
    name: cleanName,
    communityKind: cleanKind,
    country: cleanCountry,
    region: cleanRegion,
    district: cleanDistrict,
    village: cleanVillage,
    status: 'forming',
    hasVettedSteward: false,
    searchTerms,
    photoUrl: '',
    joinMode: 'request',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(cntRef, {
    id: 'summary',
    communityId,
    residentConfirmedCount: 0,
    extendedConfirmedCount: 0,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, commRef.path);
  }

  await writeAdminAuditLog({
    action: 'CREATE_COMMUNITY',
    targetAccountCode: communityId,
    reason: clamp(input.reason || `Created community "${cleanName}" in pending (forming) state`, 240),
  });

  return { communityId, name: cleanName };
}

export async function adminActivateCommunityFs(
  communityId: string,
  reason?: string,
): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  const cleanCid = clamp(communityId, 128);
  if (!isValidSafeDocId(cleanCid)) throw new Error('Invalid community identifier.');

  const commRef = doc(db, 'communities', cleanCid);
  const discRef = doc(db, 'communityDiscoveries', cleanCid);
  const cntRef = doc(db, 'communities', cleanCid, 'stewardCounters', 'summary');
  const [commSnap, cntSnap, discSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path)),
    getDoc(discRef).catch(() => null),
  ]);
  if (!commSnap.exists()) throw new Error('Community not found.');
  const raw = commSnap.data() as Record<string, unknown>;
  if (raw.status === 'active') return;

  const minGroup = typeof raw.minGroupSize === 'number' ? raw.minGroupSize : 5;
  const actThresh = typeof raw.activationThreshold === 'number' ? raw.activationThreshold : 20;
  const cntRaw = cntSnap.exists()
    ? (cntSnap.data() as { residentConfirmedCount?: number; extendedConfirmedCount?: number })
    : {};
  const resCnt = typeof cntRaw.residentConfirmedCount === 'number' ? cntRaw.residentConfirmedCount : 0;
  const extCnt = typeof cntRaw.extendedConfirmedCount === 'number' ? cntRaw.extendedConfirmedCount : 0;
  const displayCounts = computeAdminDisplayCounts('active', minGroup, resCnt, extCnt);
  const progress = computeActivationProgressPercent(resCnt, extCnt, minGroup, actThresh);

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const name = String(raw.name || cleanCid);
  const cleanReason = clamp(reason || `Platform administrator activated "${name}"`, 240);

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'activate_community' as CommunityStewardActionType,
    initiatorStewardUid: adminUser.uid,
    approverStewardUids: [adminUser.uid],
    targetCollection: 'communities',
    targetId: cleanCid,
    summary: clamp(cleanReason, 500),
    rulesClause: 'Platform administrator community activation',
    status: 'executed' as CommunityStewardActionStatus,
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(commRef, {
    status: 'active',
    residentDisplayCount: displayCounts.residentDisplayCount,
    extendedDisplayCount: displayCounts.extendedDisplayCount,
    activationProgressPercent: progress,
    lastGovernanceActionId: actionId,
    updatedAt: serverTimestamp(),
  });
  if (discSnap && discSnap.exists()) {
    batch.update(discRef, {
      name,
      region: String(raw.region || ''),
      district: String(raw.district || ''),
      village: String(raw.village || ''),
      status: 'active',
      hasVettedSteward: raw.hasVettedSteward === true,
      photoUrl: String(raw.photoUrl || ''),
      joinMode: raw.joinMode === 'invite_only' ? 'invite_only' : 'request',
      searchTerms: buildCommunitySearchTerms({
        name,
        country: String(raw.country || ''),
        region: String(raw.region || ''),
        district: String(raw.district || ''),
        village: String(raw.village || ''),
      }),
      creatorUid: deleteField(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, commRef.path);
  }

  await writeAdminAuditLog({
    action: 'ACTIVATE_COMMUNITY',
    targetAccountCode: cleanCid,
    reason: cleanReason,
  });
}

export async function adminGrantStewardRoleFs(input: {
  communityId: string;
  targetUid: string;
  targetDisplayName: string;
  role: 'founding_steward' | 'steward' | 'elder_advisor';
  requestId?: string;
  reason?: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  const cleanCid = clamp(input.communityId, 128);
  const cleanTargetUid = clamp(input.targetUid, 128);
  const cleanTargetName = clamp(input.targetDisplayName, 120) || 'Steward';
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanTargetUid)) {
    throw new Error('Invalid community or user identifier.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const discRef = doc(db, 'communityDiscoveries', cleanCid);
  const cntRef = doc(db, 'communities', cleanCid, 'stewardCounters', 'summary');
  const memRef = doc(db, 'communities', cleanCid, 'memberships', cleanTargetUid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', cleanTargetUid);

  const [commSnap, cntSnap, memSnap, stewSnap, discSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(cntRef).catch((err) => handleFirestoreError(err, OperationType.GET, cntRef.path)),
    getDoc(memRef).catch(() => null),
    getDoc(stewRef).catch(() => null),
    getDoc(discRef).catch(() => null),
  ]);

  if (!commSnap.exists()) throw new Error('Community not found.');
  const commRaw = commSnap.data() as Record<string, unknown>;
  const commName = String(commRaw.name || cleanCid);
  const commStatus = commRaw.status === 'active' ? 'active' : 'forming';
  const curStewardCount = typeof commRaw.stewardCount === 'number' ? commRaw.stewardCount : 0;
  const minGroup = typeof commRaw.minGroupSize === 'number' ? commRaw.minGroupSize : 5;
  const actThresh = typeof commRaw.activationThreshold === 'number' ? commRaw.activationThreshold : 20;

  const existingStewActive =
    stewSnap && stewSnap.exists() && (stewSnap.data() as { status?: string }).status === 'active';
  if (existingStewActive) {
    throw new Error(`${cleanTargetName} is already an active steward of ${commName}.`);
  }

  const existingMem = memSnap && memSnap.exists() ? (memSnap.data() as Record<string, unknown>) : null;
  const wasConfirmed = existingMem?.status === 'confirmed';
  const memType = existingMem?.memberType === 'extended' ? 'extended' : 'resident';

  const cntRaw = cntSnap.exists()
    ? (cntSnap.data() as { residentConfirmedCount?: number; extendedConfirmedCount?: number })
    : {};
  const curRes = typeof cntRaw.residentConfirmedCount === 'number' ? cntRaw.residentConfirmedCount : 0;
  const curExt = typeof cntRaw.extendedConfirmedCount === 'number' ? cntRaw.extendedConfirmedCount : 0;
  const nextRes = !wasConfirmed && memType === 'resident' ? curRes + 1 : curRes;
  const nextExt = !wasConfirmed && memType === 'extended' ? curExt + 1 : curExt;
  const displayCounts = computeAdminDisplayCounts(commStatus, minGroup, nextRes, nextExt);
  const nextProgress = computeActivationProgressPercent(nextRes, nextExt, minGroup, actThresh);

  const nowIso = new Date().toISOString();
  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const cleanReason = clamp(
    input.reason || `Granted vetted ${input.role.replace('_', ' ')} role to ${cleanTargetName}`,
    240,
  );

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType: 'grant_steward' as CommunityStewardActionType,
    initiatorStewardUid: adminUser.uid,
    approverStewardUids: [adminUser.uid],
    targetCollection: 'stewards',
    targetId: cleanTargetUid,
    summary: clamp(cleanReason, 500),
    rulesClause: 'Platform administrator vetted steward grant',
    status: 'executed' as CommunityStewardActionStatus,
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (stewSnap && stewSnap.exists()) {
    batch.update(stewRef, {
      status: 'active',
      role: input.role,
      roleTitle: '',
      vettedByAdminUid: adminUser.uid,
      vettedAtIso: nowIso,
      requestId: clamp(input.requestId || '', 128),
      inviteId: '',
      stewardActionId: actionId,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(stewRef, {
      id: cleanTargetUid,
      numericId: toNumericId(`${cleanCid}_stew_${cleanTargetUid}`),
      communityId: cleanCid,
      personUid: cleanTargetUid,
      personDisplayName: cleanTargetName,
      role: input.role,
      roleTitle: '',
      stewardGroup: 'general' as CommunityStewardGroup,
      showNameOnProfile: false,
      status: 'active' as CommunityStewardStatus,
      appointedByUid: adminUser.uid,
      coApprovedByUid: '',
      stewardActionId: actionId,
      appointedAtIso: nowIso,
      vettedByAdminUid: adminUser.uid,
      vettedAtIso: nowIso,
      inviteId: '',
      requestId: clamp(input.requestId || '', 128),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  if (!existingMem) {
    batch.set(memRef, {
      id: cleanTargetUid,
      numericId: toNumericId(`${cleanCid}_mem_${cleanTargetUid}`),
      communityId: cleanCid,
      personUid: cleanTargetUid,
      personDisplayName: cleanTargetName,
      memberType: 'resident',
      status: 'confirmed',
      declaredOrigin: '',
      inviteId: '',
      vouchers: [],
      vouchSignals: [],
      verificationTier: 'self-reported',
      verificationEvidenceNote: '',
      verifiedByUid: '',
      verifiedByRole: '',
      verifiedAtIso: '',
      consentRecordId: generateSafeId('consent'),
      consentGranted: true,
      consentedAtIso: nowIso,
      revokedAtIso: '',
      approvedByStewardUids: [adminUser.uid],
      stewardActionId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (!wasConfirmed) {
    batch.update(memRef, {
      status: 'confirmed',
      consentGranted: true,
      revokedAtIso: '',
      approvedByStewardUids: [adminUser.uid],
      stewardActionId: actionId,
      updatedAt: serverTimestamp(),
    });
  }

  if (!wasConfirmed && cntSnap.exists()) {
    batch.update(cntRef, {
      residentConfirmedCount: nextRes,
      extendedConfirmedCount: nextExt,
      updatedAt: serverTimestamp(),
    });
  }

  const commPatch: Record<string, unknown> = {
    stewardCount: curStewardCount + 1,
    hasVettedSteward: true,
    lastGovernanceActionId: actionId,
    updatedAt: serverTimestamp(),
  };
  if (cntSnap.exists()) {
    commPatch.residentDisplayCount = displayCounts.residentDisplayCount;
    commPatch.extendedDisplayCount = displayCounts.extendedDisplayCount;
    commPatch.activationProgressPercent = nextProgress;
  }
  batch.update(commRef, commPatch);

  if (discSnap && discSnap.exists()) {
    batch.update(discRef, {
      name: commName,
      region: String(commRaw.region || ''),
      district: String(commRaw.district || ''),
      village: String(commRaw.village || ''),
      status: commStatus,
      hasVettedSteward: true,
      photoUrl: String(commRaw.photoUrl || ''),
      joinMode: commRaw.joinMode === 'invite_only' ? 'invite_only' : 'request',
      searchTerms: buildCommunitySearchTerms({
        name: commName,
        country: String(commRaw.country || ''),
        region: String(commRaw.region || ''),
        district: String(commRaw.district || ''),
        village: String(commRaw.village || ''),
      }),
      creatorUid: deleteField(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, stewRef.path);
  }

  await writeAdminAuditLog({
    action: 'GRANT_STEWARD',
    targetUid: cleanTargetUid,
    targetAccountCode: cleanCid,
    reason: cleanReason,
  });
}

export async function adminRemoveOrHandoverStewardFs(input: {
  communityId: string;
  targetUid: string;
  mode: 'remove' | 'handover';
  reason: string;
}): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  const cleanCid = clamp(input.communityId, 128);
  const cleanTargetUid = clamp(input.targetUid, 128);
  const cleanReason = clamp(input.reason, 240);
  if (!isValidSafeDocId(cleanCid) || !isValidSafeDocId(cleanTargetUid) || cleanReason.length < 3) {
    throw new Error('Provide a short reason for this steward change.');
  }

  const commRef = doc(db, 'communities', cleanCid);
  const discRef = doc(db, 'communityDiscoveries', cleanCid);
  const stewRef = doc(db, 'communities', cleanCid, 'stewards', cleanTargetUid);
  const [commSnap, stewSnap, discSnap] = await Promise.all([
    getDoc(commRef).catch((err) => handleFirestoreError(err, OperationType.GET, commRef.path)),
    getDoc(stewRef).catch((err) => handleFirestoreError(err, OperationType.GET, stewRef.path)),
    getDoc(discRef).catch(() => null),
  ]);
  if (!commSnap.exists() || !stewSnap.exists()) throw new Error('Steward record not found.');
  const commRaw = commSnap.data() as Record<string, unknown>;
  const stewRaw = stewSnap.data() as Record<string, unknown>;
  if (stewRaw.status !== 'active') throw new Error('This steward is no longer active.');

  const isFieldAgent = stewRaw.role === 'field_agent';
  const curCount = typeof commRaw.stewardCount === 'number' ? commRaw.stewardCount : 0;
  const nextCount = isFieldAgent ? curCount : Math.max(0, curCount - 1);
  const nextHasVetted = nextCount >= 1;

  const actionId = generateSafeId('sact');
  const actRef = doc(db, 'communities', cleanCid, 'stewardActions', actionId);
  const actionType: CommunityStewardActionType =
    input.mode === 'handover' ? 'handover_steward' : 'remove_steward';
  const nextStatus: CommunityStewardStatus =
    input.mode === 'handover' ? 'stepped_down' : 'removed';

  const batch = writeBatch(db);
  batch.set(actRef, {
    id: actionId,
    numericId: toNumericId(actionId),
    communityId: cleanCid,
    actionType,
    initiatorStewardUid: adminUser.uid,
    approverStewardUids: [adminUser.uid],
    targetCollection: 'stewards',
    targetId: cleanTargetUid,
    summary: clamp(
      `${input.mode === 'handover' ? 'Handed over' : 'Removed'} steward role for ${String(stewRaw.personDisplayName || cleanTargetUid)}: ${cleanReason}`,
      500,
    ),
    rulesClause: 'Platform administrator steward governance action',
    status: 'executed' as CommunityStewardActionStatus,
    rejectedByUid: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.update(stewRef, {
    status: nextStatus,
    stewardActionId: actionId,
    updatedAt: serverTimestamp(),
  });
  batch.update(commRef, {
    stewardCount: nextCount,
    hasVettedSteward: nextHasVetted,
    lastGovernanceActionId: actionId,
    updatedAt: serverTimestamp(),
  });
  if (discSnap && discSnap.exists()) {
    batch.update(discRef, {
      name: String(commRaw.name || cleanCid),
      region: String(commRaw.region || ''),
      district: String(commRaw.district || ''),
      village: String(commRaw.village || ''),
      status: commRaw.status === 'active' ? 'active' : 'forming',
      hasVettedSteward: nextHasVetted,
      photoUrl: String(commRaw.photoUrl || ''),
      joinMode: commRaw.joinMode === 'invite_only' ? 'invite_only' : 'request',
      searchTerms: buildCommunitySearchTerms({
        name: String(commRaw.name || cleanCid),
        country: String(commRaw.country || ''),
        region: String(commRaw.region || ''),
        district: String(commRaw.district || ''),
        village: String(commRaw.village || ''),
      }),
      creatorUid: deleteField(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, stewRef.path);
  }

  await writeAdminAuditLog({
    action: input.mode === 'handover' ? 'HANDOVER_STEWARD' : 'REMOVE_STEWARD',
    targetUid: cleanTargetUid,
    targetAccountCode: cleanCid,
    reason: cleanReason,
  });
}

export async function adminListStewardRequestsFs(): Promise<StewardRequestRecord[]> {
  requireVerifiedAdminUser();
  const snap = await getDocs(query(collection(db, 'stewardRequests'), limit(150))).catch((err) => {
    handleFirestoreError(err, OperationType.LIST, 'stewardRequests');
  });
  return snap.docs
    .map((d) => mapStewardRequestDoc(d.data() as Record<string, unknown>, d.id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function adminUpdateStewardRequestRefereesFs(
  requestId: string,
  referees: StewardRefereeRecord[],
): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  const cleanId = clamp(requestId, 128);
  if (!isValidSafeDocId(cleanId) || referees.length !== 2) {
    throw new Error('Invalid referee update.');
  }
  const ref = doc(db, 'stewardRequests', cleanId);
  try {
    await updateDoc(ref, {
      referees: referees.map((r) => ({
        name: clamp(r.name, 120),
        contact: clamp(r.contact, 180),
        status: r.status,
      })),
      reviewerUid: adminUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }
}

export async function adminApproveStewardRequestFs(
  requestId: string,
  options?: { note?: string; activateCommunity?: boolean },
): Promise<{ communityId: string }> {
  const adminUser = requireVerifiedAdminUser();
  const cleanId = clamp(requestId, 128);
  if (!isValidSafeDocId(cleanId)) throw new Error('Invalid steward request.');

  const ref = doc(db, 'stewardRequests', cleanId);
  const snap = await getDoc(ref).catch((err) => handleFirestoreError(err, OperationType.GET, ref.path));
  if (!snap.exists()) throw new Error('Steward request not found.');
  const req = mapStewardRequestDoc(snap.data() as Record<string, unknown>, snap.id);
  if (req.status !== 'pending' && req.status !== 'needs_info') {
    throw new Error('This request has already been decided.');
  }

  let targetCommunityId = req.communityId;
  if (req.requestKind === 'start_new') {
    const kindMap: Record<string, Release2CommunityKind> = {
      community: 'village',
      clan: 'clan',
      association: 'association',
      other: 'other',
    };
    const created = await adminCreateCommunityFs({
      name: req.communityName,
      communityKind: kindMap[req.communityKind] || 'village',
      country: req.country || req.placeName,
      region: req.region,
      district: req.district,
      village: req.village || req.placeName,
      description: req.reason.slice(0, 400),
      reason: `Created from approved steward request ${req.id}`,
    });
    targetCommunityId = created.communityId;
  }

  if (!targetCommunityId) {
    throw new Error('No target community could be determined for this request.');
  }

  await adminGrantStewardRoleFs({
    communityId: targetCommunityId,
    targetUid: req.applicantUid,
    targetDisplayName: req.applicantName,
    role: req.requestKind === 'start_new' ? 'founding_steward' : 'steward',
    requestId: req.id,
    reason: clamp(
      options?.note || `Approved steward request from ${req.applicantName} for ${req.communityName}`,
      240,
    ),
  });

  if (options?.activateCommunity) {
    await adminActivateCommunityFs(
      targetCommunityId,
      `Activated "${req.communityName}" upon steward request approval`,
    ).catch(() => undefined);
  }

  const nowIso = new Date().toISOString();
  const nextTimeline: StewardRequestTimelineEntry[] = [
    ...req.timeline.slice(-18),
    { label: 'Approved', atIso: nowIso, actorLabel: 'GeoSmart admin' },
  ];

  try {
    await updateDoc(ref, {
      status: 'approved' as StewardRequestStatus,
      communityId: targetCommunityId,
      reviewerUid: adminUser.uid,
      reviewerMessage: clamp(
        options?.note || 'Your steward request has been approved. You are now a vetted steward.',
        1000,
      ),
      decidedAtIso: nowIso,
      timeline: nextTimeline,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'APPROVE_STEWARD_REQUEST',
    targetUid: req.applicantUid,
    targetAccountCode: targetCommunityId,
    reason: clamp(options?.note || `Approved steward request ${req.id} for ${req.communityName}`, 240),
  });

  return { communityId: targetCommunityId };
}

export async function adminAskMoreInfoStewardRequestFs(
  requestId: string,
  message: string,
): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  const cleanId = clamp(requestId, 128);
  const cleanMessage = clamp(message, 1000);
  if (!isValidSafeDocId(cleanId)) throw new Error('Invalid steward request.');
  if (cleanMessage.length < 5) {
    throw new Error('Tell the applicant what extra information or document is needed.');
  }
  const ref = doc(db, 'stewardRequests', cleanId);
  const snap = await getDoc(ref).catch((err) => handleFirestoreError(err, OperationType.GET, ref.path));
  if (!snap.exists()) throw new Error('Steward request not found.');
  const req = mapStewardRequestDoc(snap.data() as Record<string, unknown>, snap.id);
  const nowIso = new Date().toISOString();
  const nextTimeline: StewardRequestTimelineEntry[] = [
    ...req.timeline.slice(-18),
    { label: 'More information requested', atIso: nowIso, actorLabel: 'GeoSmart admin' },
  ];
  try {
    await updateDoc(ref, {
      status: 'needs_info' as StewardRequestStatus,
      reviewerUid: adminUser.uid,
      reviewerMessage: cleanMessage,
      timeline: nextTimeline,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'ASK_INFO_STEWARD_REQUEST',
    targetUid: req.applicantUid,
    targetAccountCode: req.id,
    reason: clamp(cleanMessage, 240),
  });
}

export async function adminDeclineStewardRequestFs(
  requestId: string,
  message: string,
): Promise<void> {
  const adminUser = requireVerifiedAdminUser();
  const cleanId = clamp(requestId, 128);
  const cleanMessage = clamp(message, 1000);
  if (!isValidSafeDocId(cleanId)) throw new Error('Invalid steward request.');
  if (cleanMessage.length < 5) {
    throw new Error('Add a short explanation for declining this request.');
  }
  const ref = doc(db, 'stewardRequests', cleanId);
  const snap = await getDoc(ref).catch((err) => handleFirestoreError(err, OperationType.GET, ref.path));
  if (!snap.exists()) throw new Error('Steward request not found.');
  const req = mapStewardRequestDoc(snap.data() as Record<string, unknown>, snap.id);
  const nowIso = new Date().toISOString();
  const nextTimeline: StewardRequestTimelineEntry[] = [
    ...req.timeline.slice(-18),
    { label: 'Declined', atIso: nowIso, actorLabel: 'GeoSmart admin' },
  ];
  try {
    await updateDoc(ref, {
      status: 'declined' as StewardRequestStatus,
      reviewerUid: adminUser.uid,
      reviewerMessage: cleanMessage,
      decidedAtIso: nowIso,
      timeline: nextTimeline,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'DECLINE_STEWARD_REQUEST',
    targetUid: req.applicantUid,
    targetAccountCode: req.id,
    reason: clamp(cleanMessage, 240),
  });
}

export async function adminCreateStewardInviteFs(input: {
  communityId: string;
  communityName: string;
  inviteeEmail: string;
  role?: 'founding_steward' | 'steward' | 'elder_advisor';
  message?: string;
}): Promise<StewardInviteRecord> {
  const adminUser = requireVerifiedAdminUser();
  const cleanCid = clamp(input.communityId, 128);
  const cleanName = clamp(input.communityName, 120);
  const emailLower = clamp(input.inviteeEmail, 254).toLowerCase();
  if (!isValidSafeDocId(cleanCid) || !cleanName) {
    throw new Error('Select a community first.');
  }
  if (!emailLower || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLower)) {
    throw new Error('Enter a valid email address.');
  }
  const inviteId = generateSafeId('sinv');
  const nowIso = new Date().toISOString();
  const cleanRole: 'founding_steward' | 'steward' | 'elder_advisor' =
    input.role === 'founding_steward' || input.role === 'elder_advisor' ? input.role : 'steward';
  const cleanMessage = clamp(input.message || '', 600);
  const invitedByName =
    clamp(adminUser.displayName || adminUser.email || 'GeoSmart administrator', 120);

  const payload = {
    id: inviteId,
    communityId: cleanCid,
    communityName: cleanName,
    inviteeEmail: emailLower,
    role: cleanRole,
    message: cleanMessage,
    invitedByUid: adminUser.uid,
    invitedByName,
    status: 'pending',
    acceptedByUid: '',
    respondedAtIso: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const ref = doc(db, 'stewardInvites', inviteId);
  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'INVITE_STEWARD',
    targetAccountCode: `${cleanCid}:${emailLower}`,
    reason: clamp(cleanMessage || `Invited ${emailLower} as steward for ${cleanName}`, 240),
  });

  return mapStewardInviteDoc({ ...payload, createdAt: nowIso, updatedAt: nowIso }, inviteId);
}

export async function adminListStewardInvitesFs(): Promise<StewardInviteRecord[]> {
  requireVerifiedAdminUser();
  const snap = await getDocs(query(collection(db, 'stewardInvites'), limit(100))).catch((err) => {
    handleFirestoreError(err, OperationType.LIST, 'stewardInvites');
  });
  return snap.docs
    .map((d) => mapStewardInviteDoc(d.data() as Record<string, unknown>, d.id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function adminRevokeStewardInviteFs(
  inviteId: string,
  reason?: string,
): Promise<void> {
  requireVerifiedAdminUser();
  const cleanId = clamp(inviteId, 128);
  if (!isValidSafeDocId(cleanId)) throw new Error('Invalid invite identifier.');
  const ref = doc(db, 'stewardInvites', cleanId);
  try {
    await updateDoc(ref, {
      status: 'revoked',
      respondedAtIso: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'REVOKE_STEWARD_INVITE',
    targetAccountCode: cleanId,
    reason: clamp(reason || 'Platform administrator revoked steward invitation', 240),
  });
}

