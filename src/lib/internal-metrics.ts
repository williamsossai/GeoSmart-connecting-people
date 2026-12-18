import {
  doc,
  getDoc,
  increment,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  AdminCommunityRatioRow,
  AdminCommunitySkewLevel,
  CommunityCounterLedger,
  InternalMetricsOverview,
  InternalMetricSummaryRecord,
  InternalWeeklyMetricRecord,
  Release2Community,
} from '../types.ts';

export const BOOTSTRAP_ADMIN_EMAIL = 'alphaonesolutionsltd@gmail.com';

function isCurrentUserExcludedFromMetrics(): boolean {
  const email = auth.currentUser?.email?.trim().toLowerCase();
  return email === BOOTSTRAP_ADMIN_EMAIL;
}

const HOME_PLACE_CONNECTION_TYPES = new Set<string>([
  'residence',
  'origin',
  'birthplace',
  'birth',
  'family_ancestral',
]);

export function isHomePlaceRecord(place: { connectionType: string; isCurrent?: boolean }): boolean {
  return Boolean(place.isCurrent) || HOME_PLACE_CONNECTION_TYPES.has(place.connectionType);
}

export function userHasHomePlaceSet(
  places: Array<{ connectionType: string; isCurrent?: boolean }>,
  user?: { originSummary?: string | null; currentResidenceSummary?: string | null } | null,
): boolean {
  if (places.some((p) => isHomePlaceRecord(p))) return true;
  if (user && (user.originSummary?.trim() || user.currentResidenceSummary?.trim())) return true;
  return false;
}

export interface IsoWeekInfo {
  weekId: string; // week_YYYY_WXX
  weekKey: string; // YYYY-WXX
  weekStartIso: string; // YYYY-MM-DD (Monday UTC)
  weekEndIso: string; // YYYY-MM-DD (Sunday UTC)
  weekStartMs: number;
  weekEndMs: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toUtcDateIso(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function getUtcIsoWeekInfo(referenceDate: Date = new Date()): IsoWeekInfo {
  const utcDayStart = new Date(
    Date.UTC(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth(), referenceDate.getUTCDate()),
  );
  const isoWeekday = utcDayStart.getUTCDay() === 0 ? 7 : utcDayStart.getUTCDay(); // 1..7 (Mon..Sun)
  const thursday = new Date(utcDayStart.getTime());
  thursday.setUTCDate(utcDayStart.getUTCDate() + (4 - isoWeekday));

  const isoYear = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Weekday = jan4.getUTCDay() === 0 ? 7 : jan4.getUTCDay();
  const week1Monday = new Date(jan4.getTime());
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Weekday - 1));

  const diffDays = Math.round((thursday.getTime() - week1Monday.getTime()) / (24 * 60 * 60 * 1000));
  const weekNumber = Math.max(1, Math.min(53, Math.floor(diffDays / 7) + 1));

  const weekStart = new Date(utcDayStart.getTime());
  weekStart.setUTCDate(utcDayStart.getUTCDate() - (isoWeekday - 1));
  const weekEnd = new Date(weekStart.getTime());
  weekEnd.setUTCDate(weekStart.getUTCDate() + 6);

  const weekKey = `${isoYear}-W${pad2(weekNumber)}`;
  const weekId = `week_${isoYear}_W${pad2(weekNumber)}`;
  return {
    weekId,
    weekKey,
    weekStartIso: toUtcDateIso(weekStart),
    weekEndIso: toUtcDateIso(weekEnd),
    weekStartMs: weekStart.getTime(),
    weekEndMs: weekEnd.getTime() + (24 * 60 * 60 * 1000 - 1),
  };
}

export function getRecentUtcIsoWeeks(count: number = 8, referenceDate: Date = new Date()): IsoWeekInfo[] {
  const weeks: IsoWeekInfo[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(referenceDate.getTime() - i * 7 * 24 * 60 * 60 * 1000);
    const info = getUtcIsoWeekInfo(d);
    if (!weeks.some((w) => w.weekId === info.weekId)) {
      weeks.push(info);
    }
  }
  return weeks;
}

function hashScopeKey(uid: string): string {
  let h = 2166136261;
  for (let i = 0; i < uid.length; i++) {
    h ^= uid.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function readLocalMarker(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalMarker(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function removeLocalMarker(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function safeTimestampToIso(value: unknown): string {
  if (!value) return new Date(0).toISOString();
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  if (typeof (value as { toDate?: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date(0).toISOString();
}

function handleMetricWriteError(error: unknown, operationType: OperationType, path: string): void {
  const code = (error as { code?: string })?.code;
  const msg = error instanceof Error ? error.message : String(error);
  if (code === 'permission-denied' || /missing or insufficient permissions/i.test(msg)) {
    try {
      handleFirestoreError(error, operationType, path);
    } catch {
      // Structured error logged via handleFirestoreError; metrics must never block core user actions
    }
  }
}

export interface SummaryMetricDeltas {
  totalUsers?: number;
  usersWithHomePlace?: number;
  returningUsers?: number;
  invitationsSent?: number;
  invitationsAccepted?: number;
  communitiesForming?: number;
  communitiesActive?: number;
  stewardsAppointed?: number;
  joinRequestsApproved?: number;
  directoryListings?: number;
  disputesOpened?: number;
  disputesClosed?: number;
  accountDeletions?: number;
  dataExports?: number;
  consentRevocations?: number;
  places?: number;
  placeFactsApproved?: number;
  placeFactsPending?: number;
  placeFactsDisputed?: number;
  communityResourcesPublished?: number;
  communityResourcesPending?: number;
  publicOpportunities?: number;
  opportunityEnquiries?: number;
  pendingJoinRequests?: number;
  communityNotices?: number;
  communityPollsOpen?: number;
  communityPollsTotal?: number;
  heritageLinks?: number;
  communityInvites?: number;
  verificationsSelfReported?: number;
  verificationsCommunityConfirmed?: number;
  verificationsVerified?: number;
  stories?: number;
  sharedStories?: number;
  wallPosts?: number;
  familyEvents?: number;
  familyGroups?: number;
  childProfiles?: number;
  childHandovers?: number;
  branchPermissions?: number;
  discoverableProfiles?: number;
  connectionRequestsSent?: number;
  connectionsActive?: number;
  conversations?: number;
}

export interface WeeklyMetricDeltas {
  activeFamilies?: number;
  returningUsers?: number;
  invitationsSent?: number;
  invitationsAccepted?: number;
  stewardsAppointed?: number;
  joinRequestsApproved?: number;
  directoryListings?: number;
  disputesOpened?: number;
  disputesClosed?: number;
  stories?: number;
  wallPosts?: number;
  familyEvents?: number;
  connectionsActive?: number;
  conversations?: number;
  placeFactsSubmitted?: number;
  communityNotices?: number;
  dataExports?: number;
  accountDeletions?: number;
}

const SUMMARY_DELTA_FIELD_MAP: Array<[keyof SummaryMetricDeltas, string]> = [
  ['communitiesForming', 'communitiesFormingCount'],
  ['communitiesActive', 'communitiesActiveCount'],
  ['stewardsAppointed', 'stewardsAppointedCount'],
  ['joinRequestsApproved', 'joinRequestsApprovedCount'],
  ['directoryListings', 'directoryListingsCount'],
  ['disputesOpened', 'disputesOpenedCount'],
  ['disputesClosed', 'disputesClosedCount'],
  ['accountDeletions', 'accountDeletionsCount'],
  ['dataExports', 'dataExportsCount'],
  ['consentRevocations', 'consentRevocationsCount'],
  ['places', 'placesCount'],
  ['placeFactsApproved', 'placeFactsApprovedCount'],
  ['placeFactsPending', 'placeFactsPendingCount'],
  ['placeFactsDisputed', 'placeFactsDisputedCount'],
  ['communityResourcesPublished', 'communityResourcesPublishedCount'],
  ['communityResourcesPending', 'communityResourcesPendingCount'],
  ['publicOpportunities', 'publicOpportunitiesCount'],
  ['opportunityEnquiries', 'opportunityEnquiriesCount'],
  ['pendingJoinRequests', 'pendingJoinRequestsCount'],
  ['communityNotices', 'communityNoticesCount'],
  ['communityPollsOpen', 'communityPollsOpenCount'],
  ['communityPollsTotal', 'communityPollsTotalCount'],
  ['heritageLinks', 'heritageLinksCount'],
  ['communityInvites', 'communityInvitesCount'],
  ['verificationsSelfReported', 'verificationsSelfReportedCount'],
  ['verificationsCommunityConfirmed', 'verificationsCommunityConfirmedCount'],
  ['verificationsVerified', 'verificationsVerifiedCount'],
  ['stories', 'storiesCount'],
  ['sharedStories', 'sharedStoriesCount'],
  ['wallPosts', 'wallPostsCount'],
  ['familyEvents', 'familyEventsCount'],
  ['familyGroups', 'familyGroupsCount'],
  ['childProfiles', 'childProfilesCount'],
  ['childHandovers', 'childHandoversCount'],
  ['branchPermissions', 'branchPermissionsCount'],
  ['discoverableProfiles', 'discoverableProfilesCount'],
  ['connectionRequestsSent', 'connectionRequestsSentCount'],
  ['connectionsActive', 'connectionsActiveCount'],
  ['conversations', 'conversationsCount'],
];

const WEEKLY_DELTA_FIELD_MAP: Array<[keyof WeeklyMetricDeltas, string]> = [
  ['stewardsAppointed', 'stewardsAppointedCount'],
  ['joinRequestsApproved', 'joinRequestsApprovedCount'],
  ['directoryListings', 'directoryListingsCount'],
  ['disputesOpened', 'disputesOpenedCount'],
  ['disputesClosed', 'disputesClosedCount'],
  ['stories', 'storiesCount'],
  ['wallPosts', 'wallPostsCount'],
  ['familyEvents', 'familyEventsCount'],
  ['connectionsActive', 'connectionsActiveCount'],
  ['conversations', 'conversationsCount'],
  ['placeFactsSubmitted', 'placeFactsSubmittedCount'],
  ['communityNotices', 'communityNoticesCount'],
  ['dataExports', 'dataExportsCount'],
  ['accountDeletions', 'accountDeletionsCount'],
];

async function incrementSummaryCounters(deltas: SummaryMetricDeltas): Promise<void> {
  const path = 'internalMetricSummary/global';
  const payload: Record<string, unknown> = {
    id: 'global',
    totalUsersCount: increment(deltas.totalUsers ?? 0),
    usersWithHomePlaceCount: increment(deltas.usersWithHomePlace ?? 0),
    returningUsersCount: increment(deltas.returningUsers ?? 0),
    invitationsSentCount: increment(deltas.invitationsSent ?? 0),
    invitationsAcceptedCount: increment(deltas.invitationsAccepted ?? 0),
    updatedAt: serverTimestamp(),
  };

  let hasNegativeDelta = false;
  for (const [key, field] of SUMMARY_DELTA_FIELD_MAP) {
    const val = deltas[key];
    if (typeof val === 'number' && val !== 0) {
      if (val < 0) hasNegativeDelta = true;
      payload[field] = increment(val);
    }
  }
  if ((deltas.totalUsers ?? 0) < 0 || (deltas.usersWithHomePlace ?? 0) < 0) {
    hasNegativeDelta = true;
  }

  try {
    if (!hasNegativeDelta) {
      await setDoc(doc(db, 'internalMetricSummary', 'global'), payload, { merge: true });
      return;
    }

    // Clamp decrements at 0 in a transaction so rules nnInt() never rejects a decrement on 0
    const summaryRef = doc(db, 'internalMetricSummary', 'global');
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(summaryRef);
      const prev = snap.exists() ? (snap.data() as Record<string, unknown>) : {};
      const next: Record<string, unknown> = {
        id: 'global',
        totalUsersCount: Math.max(0, Math.trunc(Number(prev.totalUsersCount || 0)) + (deltas.totalUsers ?? 0)),
        usersWithHomePlaceCount: Math.max(
          0,
          Math.trunc(Number(prev.usersWithHomePlaceCount || 0)) + (deltas.usersWithHomePlace ?? 0),
        ),
        returningUsersCount: Math.max(
          0,
          Math.trunc(Number(prev.returningUsersCount || 0)) + (deltas.returningUsers ?? 0),
        ),
        invitationsSentCount: Math.max(
          0,
          Math.trunc(Number(prev.invitationsSentCount || 0)) + (deltas.invitationsSent ?? 0),
        ),
        invitationsAcceptedCount: Math.max(
          0,
          Math.trunc(Number(prev.invitationsAcceptedCount || 0)) + (deltas.invitationsAccepted ?? 0),
        ),
        updatedAt: serverTimestamp(),
      };
      for (const [key, field] of SUMMARY_DELTA_FIELD_MAP) {
        const val = deltas[key];
        if (typeof val === 'number' && val !== 0) {
          next[field] = Math.max(0, Math.trunc(Number(prev[field] || 0)) + val);
        }
      }
      tx.set(summaryRef, next, { merge: true });
    });
  } catch (error) {
    handleMetricWriteError(error, OperationType.WRITE, path);
  }
}

async function incrementWeeklyCounters(
  deltas: WeeklyMetricDeltas,
  weekInfo: IsoWeekInfo = getUtcIsoWeekInfo(),
): Promise<void> {
  const path = `internalWeeklyMetrics/${weekInfo.weekId}`;
  const payload: Record<string, unknown> = {
    id: weekInfo.weekId,
    weekKey: weekInfo.weekKey,
    weekStartIso: weekInfo.weekStartIso,
    weekEndIso: weekInfo.weekEndIso,
    activeFamiliesCount: increment(deltas.activeFamilies ?? 0),
    returningUsersCount: increment(deltas.returningUsers ?? 0),
    invitationsSentCount: increment(deltas.invitationsSent ?? 0),
    invitationsAcceptedCount: increment(deltas.invitationsAccepted ?? 0),
    updatedAt: serverTimestamp(),
  };
  for (const [key, field] of WEEKLY_DELTA_FIELD_MAP) {
    const val = deltas[key];
    if (typeof val === 'number' && val > 0) {
      payload[field] = increment(val);
    }
  }
  try {
    await setDoc(doc(db, 'internalWeeklyMetrics', weekInfo.weekId), payload, { merge: true });
  } catch (error) {
    handleMetricWriteError(error, OperationType.WRITE, path);
  }
}

export async function recordEngagementMetricFs(
  summaryDeltas: SummaryMetricDeltas,
  weeklyDeltas?: WeeklyMetricDeltas,
): Promise<void> {
  if (isCurrentUserExcludedFromMetrics()) return;
  const tasks: Array<Promise<void>> = [incrementSummaryCounters(summaryDeltas)];
  if (weeklyDeltas && Object.keys(weeklyDeltas).length > 0) {
    tasks.push(incrementWeeklyCounters(weeklyDeltas));
  }
  await Promise.all(tasks);
}

export async function recordModerationTicketFs(input: {
  targetKind: 'wall_post' | 'community_notice';
  targetId: string;
  scopeCode: string;
  scopeName: string;
  reason: string;
  reporterNote?: string;
  reporterUid: string;
}): Promise<void> {
  const nowMs = Date.now();
  const reportId = `mod_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `moderationReports/${reportId}`;
  try {
    await setDoc(doc(db, 'moderationReports', reportId), {
      id: reportId,
      targetKind: input.targetKind,
      targetId: input.targetId.slice(0, 128),
      scopeCode: input.scopeCode.slice(0, 64) || 'SCOPE',
      scopeName: (input.scopeName || '').slice(0, 120),
      reason: (input.reason || 'other').slice(0, 120),
      reporterNote: (input.reporterNote || '').slice(0, 400),
      reporterUid: input.reporterUid.slice(0, 128),
      status: 'open',
      reviewedByUid: '',
      resolutionNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleMetricWriteError(error, OperationType.CREATE, path);
  }
}

export async function recordNewUserMetricFs(uid: string): Promise<void> {
  if (isCurrentUserExcludedFromMetrics()) return;
  const scope = hashScopeKey(uid);
  const weekInfo = getUtcIsoWeekInfo();
  writeLocalMarker(`gs_m_usr_${scope}`, '1');
  writeLocalMarker(`gs_m_ret_${scope}`, weekInfo.weekKey);
  await incrementSummaryCounters({ totalUsers: 1 });
}

export async function recordReturningUserIfEligibleFs(
  uid: string,
  createdAtValue: unknown,
): Promise<void> {
  if (isCurrentUserExcludedFromMetrics()) return;
  const createdMs = new Date(safeTimestampToIso(createdAtValue)).getTime();
  if (!Number.isFinite(createdMs) || createdMs <= 0) return;

  const now = new Date();
  const createdUtcDay = toUtcDateIso(new Date(createdMs));
  const todayUtcDay = toUtcDateIso(now);
  if (createdUtcDay === todayUtcDay) return;
  if (now.getTime() - createdMs < 12 * 60 * 60 * 1000) return;

  const scope = hashScopeKey(uid);
  const weekInfo = getUtcIsoWeekInfo(now);
  const markerKey = `gs_m_ret_${scope}`;
  if (readLocalMarker(markerKey) === weekInfo.weekKey) return;

  writeLocalMarker(markerKey, weekInfo.weekKey);
  await Promise.all([
    incrementSummaryCounters({ returningUsers: 1 }),
    incrementWeeklyCounters({ returningUsers: 1 }, weekInfo),
  ]);
}

export async function recordActiveFamilyThisWeekFs(uid: string): Promise<void> {
  if (isCurrentUserExcludedFromMetrics()) return;
  const scope = hashScopeKey(uid);
  const weekInfo = getUtcIsoWeekInfo();
  const markerKey = `gs_m_fam_${scope}`;
  if (readLocalMarker(markerKey) === weekInfo.weekKey) return;

  writeLocalMarker(markerKey, weekInfo.weekKey);
  await incrementWeeklyCounters({ activeFamilies: 1 }, weekInfo);
}

export async function recordInvitationSentMetricFs(uid: string): Promise<void> {
  if (isCurrentUserExcludedFromMetrics()) return;
  const scope = hashScopeKey(uid);
  const weekInfo = getUtcIsoWeekInfo();
  const markerKey = `gs_m_fam_${scope}`;
  const markFamilyActive = readLocalMarker(markerKey) !== weekInfo.weekKey ? 1 : 0;
  if (markFamilyActive) {
    writeLocalMarker(markerKey, weekInfo.weekKey);
  }

  await Promise.all([
    incrementSummaryCounters({ invitationsSent: 1 }),
    incrementWeeklyCounters(
      { activeFamilies: markFamilyActive, invitationsSent: 1 },
      weekInfo,
    ),
  ]);
}

export async function recordInvitationAcceptedMetricFs(uid: string): Promise<void> {
  if (isCurrentUserExcludedFromMetrics()) return;
  const scope = hashScopeKey(uid);
  const weekInfo = getUtcIsoWeekInfo();
  const markerKey = `gs_m_fam_${scope}`;
  const markFamilyActive = readLocalMarker(markerKey) !== weekInfo.weekKey ? 1 : 0;
  if (markFamilyActive) {
    writeLocalMarker(markerKey, weekInfo.weekKey);
  }

  await Promise.all([
    incrementSummaryCounters({ invitationsAccepted: 1 }),
    incrementWeeklyCounters(
      { activeFamilies: markFamilyActive, invitationsAccepted: 1 },
      weekInfo,
    ),
  ]);
}

export async function recordHomePlaceTransitionMetricFs(
  uid: string,
  hadHomePlace: boolean,
  hasHomePlace: boolean,
): Promise<void> {
  if (isCurrentUserExcludedFromMetrics()) return;
  const scope = hashScopeKey(uid);
  const markerKey = `gs_m_hp_${scope}`;

  if (!hadHomePlace && hasHomePlace) {
    writeLocalMarker(markerKey, '1');
    await incrementSummaryCounters({ usersWithHomePlace: 1 });
    return;
  }

  if (hadHomePlace && !hasHomePlace && readLocalMarker(markerKey) === '1') {
    removeLocalMarker(markerKey);
    const path = 'internalMetricSummary/global';
    try {
      await updateDoc(doc(db, 'internalMetricSummary', 'global'), {
        usersWithHomePlaceCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleMetricWriteError(error, OperationType.UPDATE, path);
    }
  }
}

export async function recordAccountDeletedMetricFs(
  uid: string,
  hadHomePlace: boolean,
): Promise<void> {
  if (isCurrentUserExcludedFromMetrics()) return;
  const scope = hashScopeKey(uid);
  removeLocalMarker(`gs_m_usr_${scope}`);
  removeLocalMarker(`gs_m_hp_${scope}`);
  removeLocalMarker(`gs_m_fam_${scope}`);
  removeLocalMarker(`gs_m_ret_${scope}`);

  await Promise.all([
    incrementSummaryCounters({
      totalUsers: -1,
      usersWithHomePlace: hadHomePlace ? -1 : 0,
      accountDeletions: 1,
    }),
    incrementWeeklyCounters({ accountDeletions: 1 }),
  ]);
}

export async function recordCommunityProposedMetricFs(): Promise<void> {
  await Promise.all([
    incrementSummaryCounters({ communitiesForming: 1, stewardsAppointed: 1 }),
    incrementWeeklyCounters({ stewardsAppointed: 1 }),
  ]);
}

export async function recordCommunityActivatedMetricFs(): Promise<void> {
  const path = 'internalMetricSummary/global';
  const summaryRef = doc(db, 'internalMetricSummary', 'global');
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(summaryRef);
      if (!snap.exists()) {
        tx.set(summaryRef, {
          id: 'global',
          totalUsersCount: 0,
          usersWithHomePlaceCount: 0,
          returningUsersCount: 0,
          invitationsSentCount: 0,
          invitationsAcceptedCount: 0,
          communitiesFormingCount: 0,
          communitiesActiveCount: 1,
          updatedAt: serverTimestamp(),
        });
        return;
      }
      const prev = snap.data() as Record<string, unknown>;
      const curForming = Math.max(0, Math.trunc(Number(prev.communitiesFormingCount || 0)));
      const curActive = Math.max(0, Math.trunc(Number(prev.communitiesActiveCount || 0)));
      tx.update(summaryRef, {
        communitiesFormingCount: Math.max(0, curForming - 1),
        communitiesActiveCount: curActive + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleMetricWriteError(error, OperationType.WRITE, path);
  }
}

export async function recordStewardAppointedMetricFs(): Promise<void> {
  await Promise.all([
    incrementSummaryCounters({ stewardsAppointed: 1 }),
    incrementWeeklyCounters({ stewardsAppointed: 1 }),
  ]);
}

export async function recordJoinRequestApprovedMetricFs(): Promise<void> {
  await Promise.all([
    incrementSummaryCounters({ joinRequestsApproved: 1 }),
    incrementWeeklyCounters({ joinRequestsApproved: 1 }),
  ]);
}

export async function recordDirectoryListingDeltaMetricFs(delta: 1 | -1): Promise<void> {
  if (delta === 1) {
    await Promise.all([
      incrementSummaryCounters({ directoryListings: 1 }),
      incrementWeeklyCounters({ directoryListings: 1 }),
    ]);
    return;
  }

  const path = 'internalMetricSummary/global';
  const summaryRef = doc(db, 'internalMetricSummary', 'global');
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(summaryRef);
      if (!snap.exists()) return;
      const prev = snap.data() as Record<string, unknown>;
      const cur = Math.max(0, Math.trunc(Number(prev.directoryListingsCount || 0)));
      if (cur <= 0) return;
      tx.update(summaryRef, {
        directoryListingsCount: cur - 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleMetricWriteError(error, OperationType.WRITE, path);
  }
}

export async function recordDisputeOpenedMetricFs(): Promise<void> {
  await Promise.all([
    incrementSummaryCounters({ disputesOpened: 1 }),
    incrementWeeklyCounters({ disputesOpened: 1 }),
  ]);
}

export async function recordDisputeClosedMetricFs(): Promise<void> {
  await Promise.all([
    incrementSummaryCounters({ disputesClosed: 1 }),
    incrementWeeklyCounters({ disputesClosed: 1 }),
  ]);
}

function mapWeeklyDoc(
  weekInfo: IsoWeekInfo,
  raw?: Record<string, unknown> | null,
): InternalWeeklyMetricRecord {
  const activeFamiliesCount = Math.max(0, Number(raw?.activeFamiliesCount || 0));
  const returningUsersCount = Math.max(0, Number(raw?.returningUsersCount || 0));
  const invitationsSentCount = Math.max(0, Number(raw?.invitationsSentCount || 0));
  const invitationsAcceptedCount = Math.max(0, Number(raw?.invitationsAcceptedCount || 0));
  const ratio =
    activeFamiliesCount > 0
      ? Math.round((invitationsSentCount / activeFamiliesCount) * 10) / 10
      : 0;

  return {
    id: weekInfo.weekId,
    weekKey: weekInfo.weekKey,
    weekStartIso: weekInfo.weekStartIso,
    weekEndIso: weekInfo.weekEndIso,
    activeFamiliesCount,
    returningUsersCount,
    invitationsSentCount,
    invitationsAcceptedCount,
    relativesInvitedPerActiveFamily: ratio,
    stewardsAppointedCount: Math.max(0, Number(raw?.stewardsAppointedCount || 0)),
    joinRequestsApprovedCount: Math.max(0, Number(raw?.joinRequestsApprovedCount || 0)),
    directoryListingsCount: Math.max(0, Number(raw?.directoryListingsCount || 0)),
    disputesOpenedCount: Math.max(0, Number(raw?.disputesOpenedCount || 0)),
    disputesClosedCount: Math.max(0, Number(raw?.disputesClosedCount || 0)),
    storiesCount: Math.max(0, Number(raw?.storiesCount || 0)),
    wallPostsCount: Math.max(0, Number(raw?.wallPostsCount || 0)),
    familyEventsCount: Math.max(0, Number(raw?.familyEventsCount || 0)),
    connectionsActiveCount: Math.max(0, Number(raw?.connectionsActiveCount || 0)),
    conversationsCount: Math.max(0, Number(raw?.conversationsCount || 0)),
    placeFactsSubmittedCount: Math.max(0, Number(raw?.placeFactsSubmittedCount || 0)),
    communityNoticesCount: Math.max(0, Number(raw?.communityNoticesCount || 0)),
    dataExportsCount: Math.max(0, Number(raw?.dataExportsCount || 0)),
    accountDeletionsCount: Math.max(0, Number(raw?.accountDeletionsCount || 0)),
    updatedAt: raw?.updatedAt ? safeTimestampToIso(raw.updatedAt) : new Date(0).toISOString(),
  };
}

export async function reconcileInternalMetricsBaselineFs(input: {
  totalUsersCount: number;
  usersWithHomePlaceCount: number;
  returningUsersBaseline: number;
  invitationsSentBaseline: number;
  invitationsAcceptedBaseline: number;
  currentWeekActiveFamiliesBaseline: number;
  currentWeekReturningUsersBaseline: number;
  currentWeekInvitationsSentBaseline: number;
  currentWeekInvitationsAcceptedBaseline: number;
  communitiesFormingBaseline?: number;
  communitiesActiveBaseline?: number;
  placesBaseline?: number;
  publicOpportunitiesBaseline?: number;
  discoverableProfilesBaseline?: number;
}): Promise<void> {
  const weekInfo = getUtcIsoWeekInfo();
  const summaryRef = doc(db, 'internalMetricSummary', 'global');
  const weekRef = doc(db, 'internalWeeklyMetrics', weekInfo.weekId);

  try {
    const [summarySnap, weekSnap] = await Promise.all([getDoc(summaryRef), getDoc(weekRef)]);
    const prevSummary = summarySnap.exists() ? (summarySnap.data() as Record<string, unknown>) : null;
    const prevWeek = weekSnap.exists() ? (weekSnap.data() as Record<string, unknown>) : null;

    const nextTotalUsers = Math.max(0, Math.trunc(input.totalUsersCount));
    const nextUsersWithHome = Math.max(0, Math.min(nextTotalUsers, Math.trunc(input.usersWithHomePlaceCount)));
    const nextReturningTotal = Math.max(
      Number(prevSummary?.returningUsersCount || 0),
      Math.trunc(input.returningUsersBaseline),
    );
    const nextSentTotal = Math.max(
      Number(prevSummary?.invitationsSentCount || 0),
      Math.trunc(input.invitationsSentBaseline),
    );
    const nextAcceptedTotal = Math.max(
      Number(prevSummary?.invitationsAcceptedCount || 0),
      Math.trunc(input.invitationsAcceptedBaseline),
    );
    const nextForming =
      typeof input.communitiesFormingBaseline === 'number'
        ? Math.max(0, Math.trunc(input.communitiesFormingBaseline))
        : Math.max(0, Math.trunc(Number(prevSummary?.communitiesFormingCount || 0)));
    const nextActive =
      typeof input.communitiesActiveBaseline === 'number'
        ? Math.max(0, Math.trunc(input.communitiesActiveBaseline))
        : Math.max(0, Math.trunc(Number(prevSummary?.communitiesActiveCount || 0)));
    const curStewardsTotal = Math.max(0, Math.trunc(Number(prevSummary?.stewardsAppointedCount || 0)));
    const curApprovedTotal = Math.max(0, Math.trunc(Number(prevSummary?.joinRequestsApprovedCount || 0)));
    const curDirectoryTotal = Math.max(0, Math.trunc(Number(prevSummary?.directoryListingsCount || 0)));
    const curDisputesOpenTotal = Math.max(0, Math.trunc(Number(prevSummary?.disputesOpenedCount || 0)));
    const curDisputesClosedTotal = Math.max(0, Math.trunc(Number(prevSummary?.disputesClosedCount || 0)));

    const summaryNeedsWrite =
      !prevSummary ||
      Number(prevSummary.totalUsersCount || 0) !== nextTotalUsers ||
      Number(prevSummary.usersWithHomePlaceCount || 0) !== nextUsersWithHome ||
      Number(prevSummary.returningUsersCount || 0) !== nextReturningTotal ||
      Number(prevSummary.invitationsSentCount || 0) !== nextSentTotal ||
      Number(prevSummary.invitationsAcceptedCount || 0) !== nextAcceptedTotal ||
      (typeof input.communitiesFormingBaseline === 'number' &&
        Number(prevSummary.communitiesFormingCount ?? -1) !== nextForming) ||
      (typeof input.communitiesActiveBaseline === 'number' &&
        Number(prevSummary.communitiesActiveCount ?? -1) !== nextActive);

    if (summaryNeedsWrite) {
      await setDoc(
        summaryRef,
        {
          id: 'global',
          totalUsersCount: nextTotalUsers,
          usersWithHomePlaceCount: nextUsersWithHome,
          returningUsersCount: nextReturningTotal,
          invitationsSentCount: nextSentTotal,
          invitationsAcceptedCount: nextAcceptedTotal,
          communitiesFormingCount: nextForming,
          communitiesActiveCount: nextActive,
          stewardsAppointedCount: curStewardsTotal,
          joinRequestsApprovedCount: curApprovedTotal,
          directoryListingsCount: curDirectoryTotal,
          disputesOpenedCount: curDisputesOpenTotal,
          disputesClosedCount: curDisputesClosedTotal,
          ...(typeof input.placesBaseline === 'number'
            ? { placesCount: Math.max(0, Math.trunc(input.placesBaseline)) }
            : {}),
          ...(typeof input.publicOpportunitiesBaseline === 'number'
            ? { publicOpportunitiesCount: Math.max(0, Math.trunc(input.publicOpportunitiesBaseline)) }
            : {}),
          ...(typeof input.discoverableProfilesBaseline === 'number'
            ? { discoverableProfilesCount: Math.max(0, Math.trunc(input.discoverableProfilesBaseline)) }
            : {}),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }

    const nextWeekActive = Math.max(
      Number(prevWeek?.activeFamiliesCount || 0),
      Math.trunc(input.currentWeekActiveFamiliesBaseline),
    );
    const nextWeekReturning = Math.max(
      Number(prevWeek?.returningUsersCount || 0),
      Math.trunc(input.currentWeekReturningUsersBaseline),
    );
    const nextWeekSent = Math.max(
      Number(prevWeek?.invitationsSentCount || 0),
      Math.trunc(input.currentWeekInvitationsSentBaseline),
    );
    const nextWeekAccepted = Math.max(
      Number(prevWeek?.invitationsAcceptedCount || 0),
      Math.trunc(input.currentWeekInvitationsAcceptedBaseline),
    );
    const curWeekStewards = Math.max(0, Math.trunc(Number(prevWeek?.stewardsAppointedCount || 0)));
    const curWeekApproved = Math.max(0, Math.trunc(Number(prevWeek?.joinRequestsApprovedCount || 0)));
    const curWeekDirectory = Math.max(0, Math.trunc(Number(prevWeek?.directoryListingsCount || 0)));
    const curWeekDisputesOpen = Math.max(0, Math.trunc(Number(prevWeek?.disputesOpenedCount || 0)));
    const curWeekDisputesClosed = Math.max(0, Math.trunc(Number(prevWeek?.disputesClosedCount || 0)));

    const weekNeedsWrite =
      !prevWeek ||
      Number(prevWeek.activeFamiliesCount || 0) !== nextWeekActive ||
      Number(prevWeek.returningUsersCount || 0) !== nextWeekReturning ||
      Number(prevWeek.invitationsSentCount || 0) !== nextWeekSent ||
      Number(prevWeek.invitationsAcceptedCount || 0) !== nextWeekAccepted;

    if (weekNeedsWrite) {
      await setDoc(
        weekRef,
        {
          id: weekInfo.weekId,
          weekKey: weekInfo.weekKey,
          weekStartIso: weekInfo.weekStartIso,
          weekEndIso: weekInfo.weekEndIso,
          activeFamiliesCount: nextWeekActive,
          returningUsersCount: nextWeekReturning,
          invitationsSentCount: nextWeekSent,
          invitationsAcceptedCount: nextWeekAccepted,
          stewardsAppointedCount: curWeekStewards,
          joinRequestsApprovedCount: curWeekApproved,
          directoryListingsCount: curWeekDirectory,
          disputesOpenedCount: curWeekDisputesOpen,
          disputesClosedCount: curWeekDisputesClosed,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }
  } catch (error) {
    handleMetricWriteError(error, OperationType.WRITE, 'internalMetricSummary/global');
  }
}

export async function getInternalMetricsFs(weekCount: number = 8): Promise<InternalMetricsOverview> {
  const weeks = getRecentUtcIsoWeeks(weekCount);
  let summaryRaw: Record<string, unknown> | null = null;
  try {
    const summarySnap = await getDoc(doc(db, 'internalMetricSummary', 'global'));
    if (summarySnap.exists()) {
      summaryRaw = summarySnap.data() as Record<string, unknown>;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'internalMetricSummary/global');
  }

  const weekDocs = await Promise.all(
    weeks.map(async (weekInfo) => {
      const path = `internalWeeklyMetrics/${weekInfo.weekId}`;
      try {
        const snap = await getDoc(doc(db, 'internalWeeklyMetrics', weekInfo.weekId));
        return mapWeeklyDoc(weekInfo, snap.exists() ? (snap.data() as Record<string, unknown>) : null);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path);
        return mapWeeklyDoc(weekInfo, null);
      }
    }),
  );

  const totalUsersCount = Math.max(0, Number(summaryRaw?.totalUsersCount || 0));
  const usersWithHomePlaceCount = Math.max(
    0,
    Math.min(totalUsersCount, Number(summaryRaw?.usersWithHomePlaceCount || 0)),
  );
  const homePlaceSharePercent =
    totalUsersCount > 0 ? Math.round((usersWithHomePlaceCount / totalUsersCount) * 100) : 0;

  const n = (k: string): number => Math.max(0, Number(summaryRaw?.[k] || 0));
  const summary: InternalMetricSummaryRecord = {
    id: 'global',
    totalUsersCount,
    usersWithHomePlaceCount,
    returningUsersCount: n('returningUsersCount'),
    invitationsSentCount: n('invitationsSentCount'),
    invitationsAcceptedCount: n('invitationsAcceptedCount'),
    communitiesFormingCount: n('communitiesFormingCount'),
    communitiesActiveCount: n('communitiesActiveCount'),
    stewardsAppointedCount: n('stewardsAppointedCount'),
    joinRequestsApprovedCount: n('joinRequestsApprovedCount'),
    directoryListingsCount: n('directoryListingsCount'),
    disputesOpenedCount: n('disputesOpenedCount'),
    disputesClosedCount: n('disputesClosedCount'),
    accountDeletionsCount: n('accountDeletionsCount'),
    dataExportsCount: n('dataExportsCount'),
    consentRevocationsCount: n('consentRevocationsCount'),
    placesCount: n('placesCount'),
    placeFactsApprovedCount: n('placeFactsApprovedCount'),
    placeFactsPendingCount: n('placeFactsPendingCount'),
    placeFactsDisputedCount: n('placeFactsDisputedCount'),
    communityResourcesPublishedCount: n('communityResourcesPublishedCount'),
    communityResourcesPendingCount: n('communityResourcesPendingCount'),
    publicOpportunitiesCount: n('publicOpportunitiesCount'),
    opportunityEnquiriesCount: n('opportunityEnquiriesCount'),
    pendingJoinRequestsCount: n('pendingJoinRequestsCount'),
    communityNoticesCount: n('communityNoticesCount'),
    communityPollsOpenCount: n('communityPollsOpenCount'),
    communityPollsTotalCount: n('communityPollsTotalCount'),
    heritageLinksCount: n('heritageLinksCount'),
    communityInvitesCount: n('communityInvitesCount'),
    verificationsSelfReportedCount: n('verificationsSelfReportedCount'),
    verificationsCommunityConfirmedCount: n('verificationsCommunityConfirmedCount'),
    verificationsVerifiedCount: n('verificationsVerifiedCount'),
    storiesCount: n('storiesCount'),
    sharedStoriesCount: n('sharedStoriesCount'),
    wallPostsCount: n('wallPostsCount'),
    familyEventsCount: n('familyEventsCount'),
    familyGroupsCount: n('familyGroupsCount'),
    childProfilesCount: n('childProfilesCount'),
    childHandoversCount: n('childHandoversCount'),
    branchPermissionsCount: n('branchPermissionsCount'),
    discoverableProfilesCount: n('discoverableProfilesCount'),
    connectionRequestsSentCount: n('connectionRequestsSentCount'),
    connectionsActiveCount: n('connectionsActiveCount'),
    conversationsCount: n('conversationsCount'),
    updatedAt: summaryRaw?.updatedAt ? safeTimestampToIso(summaryRaw.updatedAt) : new Date(0).toISOString(),
  };

  return {
    summary,
    currentWeek: weekDocs[0] || mapWeeklyDoc(getUtcIsoWeekInfo(), null),
    weeklyHistory: weekDocs,
    homePlaceSharePercent,
  };
}

export function computeAdminCommunityRatioRows(
  rows: Array<{ community: Release2Community; counters: CommunityCounterLedger | null }>,
): AdminCommunityRatioRow[] {
  const mapped: AdminCommunityRatioRow[] = rows.map(({ community, counters }) => {
    const numId = Math.abs(Math.trunc(Number(community.numericId || 1)));
    const communityCode = `COM-${10000 + (numId % 90000)}`;
    const minGroupSize = Math.max(1, Math.trunc(Number(community.minGroupSize || 5)));
    const activationThreshold = Math.max(minGroupSize, Math.trunc(Number(community.activationThreshold || 20)));
    const resCnt = Math.max(0, Math.trunc(Number(counters?.residentConfirmedCount ?? 0)));
    const extCnt = Math.max(0, Math.trunc(Number(counters?.extendedConfirmedCount ?? 0)));
    const aboveMinGroupSize = resCnt >= minGroupSize && extCnt >= minGroupSize;

    if (!aboveMinGroupSize) {
      return {
        communityCode,
        communityKind: community.communityKind,
        status: community.status,
        minGroupSize,
        activationThreshold,
        aboveMinGroupSize: false,
        residentCount: null,
        extendedCount: null,
        residentSharePercent: null,
        extendedSharePercent: null,
        ratioText: 'Hidden below minimum group size',
        skewLevel: 'hidden_below_minimum',
        skewLabel: 'Hidden (< min group size)',
      };
    }

    const total = resCnt + extCnt;
    const residentSharePercent = total > 0 ? Math.round((resCnt / total) * 100) : 50;
    const extendedSharePercent = 100 - residentSharePercent;
    const ratioText =
      resCnt >= extCnt
        ? `${(resCnt / extCnt).toFixed(1)} : 1`
        : `1 : ${(extCnt / resCnt).toFixed(1)}`;
    const dominance = Math.max(resCnt / extCnt, extCnt / resCnt);

    let skewLevel: AdminCommunitySkewLevel = 'balanced';
    let skewLabel = 'Balanced';
    if (dominance > 2.5) {
      skewLevel = 'high_skew';
      skewLabel = resCnt > extCnt ? 'High skew (resident-heavy)' : 'High skew (extended-heavy)';
    } else if (dominance > 1.5) {
      skewLevel = 'moderate_skew';
      skewLabel = resCnt > extCnt ? 'Moderate skew (resident-heavy)' : 'Moderate skew (extended-heavy)';
    }

    return {
      communityCode,
      communityKind: community.communityKind,
      status: community.status,
      minGroupSize,
      activationThreshold,
      aboveMinGroupSize: true,
      residentCount: resCnt,
      extendedCount: extCnt,
      residentSharePercent,
      extendedSharePercent,
      ratioText,
      skewLevel,
      skewLabel,
    };
  });

  return mapped.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    if (a.aboveMinGroupSize !== b.aboveMinGroupSize) return a.aboveMinGroupSize ? -1 : 1;
    return a.communityCode.localeCompare(b.communityCode);
  });
}
