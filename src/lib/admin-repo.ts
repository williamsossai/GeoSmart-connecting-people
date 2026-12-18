import {
  collection,
  collectionGroup,
  deleteDoc,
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
  reviewPlaceFactFs,
  sendBackCommunityResourceFs,
} from './firestore-repo.ts';
import type {
  AdminAccessLogEntry,
  AdminActiveCommunityDisputeSummary,
  AdminActiveCommunityVerificationSummary,
  AdminPendingOpportunityItem,
  AdminPendingPlaceFactItem,
  AdminPendingResourceItem,
  AdminRoleRecord,
  ModerationReportRecord,
  ModerationReportStatus,
  PaginatedAdminLogsResult,
  PlaceApproverRecord,
  PlatformConfigDefaultsRecord,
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
    updatedByUid: '',
    updatedAt: '',
  };
}

export async function adminUpdatePlatformConfigDefaultsFs(input: {
  defaultMinGroupSize: number;
  defaultActivationThreshold: number;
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

  const ref = doc(db, 'platformConfig', 'defaults');
  try {
    await setDoc(ref, {
      id: 'defaults',
      defaultMinGroupSize: minGroup,
      defaultActivationThreshold: actThresh,
      updatedByUid: adminUser.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, ref.path);
  }

  await writeAdminAuditLog({
    action: 'UPDATE_PLATFORM_DEFAULTS',
    targetAccountCode: `min:${minGroup}_act:${actThresh}`,
    reason: cleanReason,
  });

  return {
    id: 'defaults',
    defaultMinGroupSize: minGroup,
    defaultActivationThreshold: actThresh,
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
