import {
  doc,
  getDoc,
  increment,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import type {
  InternalMetricsOverview,
  InternalMetricSummaryRecord,
  InternalWeeklyMetricRecord,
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

async function incrementSummaryCounters(deltas: {
  totalUsers?: number;
  usersWithHomePlace?: number;
  returningUsers?: number;
  invitationsSent?: number;
  invitationsAccepted?: number;
}): Promise<void> {
  const path = 'internalMetricSummary/global';
  try {
    await setDoc(
      doc(db, 'internalMetricSummary', 'global'),
      {
        id: 'global',
        totalUsersCount: increment(deltas.totalUsers ?? 0),
        usersWithHomePlaceCount: increment(deltas.usersWithHomePlace ?? 0),
        returningUsersCount: increment(deltas.returningUsers ?? 0),
        invitationsSentCount: increment(deltas.invitationsSent ?? 0),
        invitationsAcceptedCount: increment(deltas.invitationsAccepted ?? 0),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    handleMetricWriteError(error, OperationType.WRITE, path);
  }
}

async function incrementWeeklyCounters(
  deltas: {
    activeFamilies?: number;
    returningUsers?: number;
    invitationsSent?: number;
    invitationsAccepted?: number;
  },
  weekInfo: IsoWeekInfo = getUtcIsoWeekInfo(),
): Promise<void> {
  const path = `internalWeeklyMetrics/${weekInfo.weekId}`;
  try {
    await setDoc(
      doc(db, 'internalWeeklyMetrics', weekInfo.weekId),
      {
        id: weekInfo.weekId,
        weekKey: weekInfo.weekKey,
        weekStartIso: weekInfo.weekStartIso,
        weekEndIso: weekInfo.weekEndIso,
        activeFamiliesCount: increment(deltas.activeFamilies ?? 0),
        returningUsersCount: increment(deltas.returningUsers ?? 0),
        invitationsSentCount: increment(deltas.invitationsSent ?? 0),
        invitationsAcceptedCount: increment(deltas.invitationsAccepted ?? 0),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch (error) {
    handleMetricWriteError(error, OperationType.WRITE, path);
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
  const userCounted = readLocalMarker(`gs_m_usr_${scope}`) === '1';
  const homeCounted = hadHomePlace && readLocalMarker(`gs_m_hp_${scope}`) === '1';

  removeLocalMarker(`gs_m_usr_${scope}`);
  removeLocalMarker(`gs_m_hp_${scope}`);
  removeLocalMarker(`gs_m_fam_${scope}`);
  removeLocalMarker(`gs_m_ret_${scope}`);

  if (!userCounted && !homeCounted) return;

  const path = 'internalMetricSummary/global';
  try {
    await updateDoc(doc(db, 'internalMetricSummary', 'global'), {
      ...(userCounted ? { totalUsersCount: increment(-1) } : {}),
      ...(homeCounted ? { usersWithHomePlaceCount: increment(-1) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleMetricWriteError(error, OperationType.UPDATE, path);
  }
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

    const summaryNeedsWrite =
      !prevSummary ||
      Number(prevSummary.totalUsersCount || 0) !== nextTotalUsers ||
      Number(prevSummary.usersWithHomePlaceCount || 0) !== nextUsersWithHome ||
      Number(prevSummary.returningUsersCount || 0) !== nextReturningTotal ||
      Number(prevSummary.invitationsSentCount || 0) !== nextSentTotal ||
      Number(prevSummary.invitationsAcceptedCount || 0) !== nextAcceptedTotal;

    if (summaryNeedsWrite) {
      await setDoc(summaryRef, {
        id: 'global',
        totalUsersCount: nextTotalUsers,
        usersWithHomePlaceCount: nextUsersWithHome,
        returningUsersCount: nextReturningTotal,
        invitationsSentCount: nextSentTotal,
        invitationsAcceptedCount: nextAcceptedTotal,
        updatedAt: serverTimestamp(),
      });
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

    const weekNeedsWrite =
      !prevWeek ||
      Number(prevWeek.activeFamiliesCount || 0) !== nextWeekActive ||
      Number(prevWeek.returningUsersCount || 0) !== nextWeekReturning ||
      Number(prevWeek.invitationsSentCount || 0) !== nextWeekSent ||
      Number(prevWeek.invitationsAcceptedCount || 0) !== nextWeekAccepted;

    if (weekNeedsWrite) {
      await setDoc(weekRef, {
        id: weekInfo.weekId,
        weekKey: weekInfo.weekKey,
        weekStartIso: weekInfo.weekStartIso,
        weekEndIso: weekInfo.weekEndIso,
        activeFamiliesCount: nextWeekActive,
        returningUsersCount: nextWeekReturning,
        invitationsSentCount: nextWeekSent,
        invitationsAcceptedCount: nextWeekAccepted,
        updatedAt: serverTimestamp(),
      });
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

  const summary: InternalMetricSummaryRecord = {
    id: 'global',
    totalUsersCount,
    usersWithHomePlaceCount,
    returningUsersCount: Math.max(0, Number(summaryRaw?.returningUsersCount || 0)),
    invitationsSentCount: Math.max(0, Number(summaryRaw?.invitationsSentCount || 0)),
    invitationsAcceptedCount: Math.max(0, Number(summaryRaw?.invitationsAcceptedCount || 0)),
    updatedAt: summaryRaw?.updatedAt ? safeTimestampToIso(summaryRaw.updatedAt) : new Date(0).toISOString(),
  };

  return {
    summary,
    currentWeek: weekDocs[0] || mapWeeklyDoc(getUtcIsoWeekInfo(), null),
    weeklyHistory: weekDocs,
    homePlaceSharePercent,
  };
}
