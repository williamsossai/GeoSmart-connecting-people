import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateBillingFreshness,
  fetchCloudBillingSmsExpenditure,
  getBigQueryBillingConfig,
  getUtcMonthKey,
  type BillingSyncSnapshot,
} from './cloud-billing-sync.ts';
import { isValidE164, inferCountryIsoFromE164, PHONE_COUNTRIES_BY_ISO } from './phone-countries.ts';

export type DailySmsLimitOption = '5' | '10' | '20' | '50' | 'unlimited';
export type SmsReservationStatus = 'reserved' | 'initiated' | 'failed' | 'released' | 'expired';

export interface SmsQuotaConfig {
  enabled: boolean;
  dailyLimitMode: DailySmsLimitOption;
  dailyLimitValue: number | null; // null when unlimited
  unlimitedConfirmedAt: string | null;
  unlimitedConfirmedByEmail: string | null;
  monthlySpendingLimitGbp: number;
  resetSchedule: 'midnight_utc';
  autoSuspendedReason: 'spending_limit' | null;
  autoSuspendedAt: string | null;
  updatedAt: string;
  updatedByUid: string | null;
  updatedByEmail: string | null;
}

export interface SmsReservationRecord {
  id: string;
  reservationTokenHash: string;
  utcDate: string; // YYYY-MM-DD
  utcMonth: string; // YYYY-MM
  status: SmsReservationStatus;
  purpose: 'signin' | 'link';
  countryIso: string;
  phoneHash: string;
  ipHash: string;
  uidHash: string | null;
  isTestNumber: boolean;
  errorCode: string | null;
  createdAt: string;
  expiresAt: string;
  updatedAt: string;
}

export interface SmsServerEvent {
  id: string;
  eventType: string;
  actorEmail: string | null;
  previousValue: string | null;
  newValue: string | null;
  reason: string;
  acknowledgedByAdmin: boolean;
  createdAt: string;
}

export interface MobileAuthPublicStatus {
  enabled: boolean;
  available: boolean;
  reasonCode:
    | 'AVAILABLE'
    | 'DISABLED_BY_ADMIN'
    | 'DAILY_QUOTA_EXHAUSTED'
    | 'ZERO_COST_SPENDING_LIMIT'
    | 'SPENDING_LIMIT_REACHED'
    | 'BILLING_DATA_UNAVAILABLE'
    | 'STORAGE_UNAVAILABLE';
  message: string;
  nextResetAtUtc: string;
  resetSchedule: 'midnight_utc';
}

export interface ReserveSmsResult {
  allowed: boolean;
  code:
    | 'RESERVED'
    | 'DISABLED_BY_ADMIN'
    | 'DAILY_QUOTA_EXHAUSTED'
    | 'ZERO_COST_SPENDING_LIMIT'
    | 'SPENDING_LIMIT_REACHED'
    | 'BILLING_DATA_UNAVAILABLE'
    | 'PHONE_COOLDOWN'
    | 'RATE_LIMITED_PHONE'
    | 'RATE_LIMITED_IP'
    | 'RATE_LIMITED_USER'
    | 'INVALID_PHONE'
    | 'STORAGE_UNAVAILABLE';
  message: string;
  reservationId?: string;
  reservationToken?: string;
  expiresAt?: string;
  nextResetAtUtc: string;
  retryAfterSeconds?: number;
}

export interface SmsAdminOverview {
  storageMode: 'supabase' | 'local_dev_fallback' | 'unavailable';
  storageNote: string;
  config: SmsQuotaConfig;
  publicStatus: MobileAuthPublicStatus;
  utcDate: string;
  utcMonth: string;
  nextResetAtUtc: string;
  daily: {
    requestsConsumingQuota: number;
    initiatedCount: number;
    reservedCount: number;
    failedCount: number;
    releasedCount: number;
    expiredCount: number;
    allowance: number | null; // null when unlimited
    remaining: number | null; // null when unlimited
    effectiveZeroCostCap: number;
  };
  monthly: {
    totalConsumingQuota: number;
    initiatedCount: number;
    failedCount: number;
    reservedCount: number;
    byCountry: Array<{
      countryIso: string;
      countryName: string;
      initiated: number;
      failed: number;
      reserved: number;
      total: number;
    }>;
  };
  spending: {
    configuredLimitGbp: number;
    actualExpenditureGbp: number | null; // NEVER faked as 0 when unavailable
    estimatedPendingGbp: number | null;
    remainingAllowanceGbp: number | null;
    spendingStatus: 'protected_zero_cost' | 'within_budget' | 'suspended_limit_reached' | 'billing_unavailable';
    billingConfigured: boolean;
    billingSource: 'bigquery' | 'unconfigured';
    billingStatus: 'ok' | 'unavailable' | 'stale' | 'error';
    billingFreshness: 'fresh' | 'delayed' | 'stale' | 'unavailable';
    billingFreshnessLabel: string;
    lastBillingSyncAt: string | null;
    latestUsageEndTime: string | null;
    billingNote: string;
  };
  unacknowledgedAlerts: SmsServerEvent[];
  recentEvents: SmsServerEvent[];
}

export interface UpdateSmsConfigInput {
  enabled?: boolean;
  dailyLimitMode?: DailySmsLimitOption;
  confirmUnlimitedWarning?: boolean;
  monthlySpendingLimitGbp?: number;
  clearAutoSuspension?: boolean;
  reason: string;
  adminUid: string;
  adminEmail: string;
}

export interface UpdateSmsConfigResult {
  config: SmsQuotaConfig;
  previousSummary: string;
  newSummary: string;
  changedFields: string[];
  reason: string;
  timestamp: string;
}

const FREE_DAILY_ALLOWANCE = 10;
const RESERVATION_TTL_SECONDS = 90;
// Conservative per-SMS pending cost estimate (GBP) used ONLY for pending pre-billing safety checks above free allowance.
const ESTIMATED_PAID_SMS_COST_GBP = 0.05;
const LOCAL_STATE_PATH = path.join(process.cwd(), '.geosmart-sms-state.json');

interface LocalStoreState {
  config: SmsQuotaConfig;
  reservations: SmsReservationRecord[];
  billingSnapshots: Record<string, BillingSyncSnapshot>;
  events: SmsServerEvent[];
}

// Strict in-process serialization mutex for local fallback operations & concurrent protection
let localMutexChain: Promise<void> = Promise.resolve();
function withLocalMutex<T>(fn: () => Promise<T> | T): Promise<T> {
  const resultPromise = localMutexChain.then(() => fn());
  localMutexChain = resultPromise.then(
    () => undefined,
    () => undefined,
  );
  return resultPromise;
}

// Hash secret (never log raw phone numbers, IPs, or tokens)
const HASH_PEPPER =
  process.env.SESSION_SECRET?.trim() ||
  process.env.SUPABASE_SECRET_KEY?.trim() ||
  crypto.createHash('sha256').update(`geosmart-sms-pepper:${process.cwd()}`).digest('hex');

function hmacHash(namespace: string, value: string): string {
  return crypto
    .createHmac('sha256', HASH_PEPPER)
    .update(`${namespace}:${value}`)
    .digest('hex');
}

export function getUtcDateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10); // YYYY-MM-DD
}

export function getNextMidnightUtcIso(date = new Date()): string {
  const next = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1, 0, 0, 0, 0),
  );
  return next.toISOString();
}

function defaultConfig(): SmsQuotaConfig {
  return {
    enabled: true,
    dailyLimitMode: '10',
    dailyLimitValue: 10,
    unlimitedConfirmedAt: null,
    unlimitedConfirmedByEmail: null,
    monthlySpendingLimitGbp: 0,
    resetSchedule: 'midnight_utc',
    autoSuspendedReason: null,
    autoSuspendedAt: null,
    updatedAt: new Date().toISOString(),
    updatedByUid: null,
    updatedByEmail: null,
  };
}

function getSupabaseRestConfig(): { baseUrl: string; secretKey: string } | null {
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const secretKey = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (!rawUrl || !secretKey) return null;
  let baseUrl = rawUrl.replace(/\/+$/, '');
  try {
    baseUrl = new URL(rawUrl).origin;
  } catch {
    // Keep trimmed URL
  }
  return { baseUrl, secretKey };
}

function supabaseRestHeaders(secretKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: secretKey,
    ...(!secretKey.startsWith('sb_secret_') ? { Authorization: `Bearer ${secretKey}` } : {}),
    'Content-Type': 'application/json',
    ...(extra || {}),
  };
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

function readLocalState(): LocalStoreState {
  try {
    if (fs.existsSync(LOCAL_STATE_PATH)) {
      const raw = fs.readFileSync(LOCAL_STATE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<LocalStoreState>;
      return {
        config: { ...defaultConfig(), ...(parsed.config || {}) },
        reservations: Array.isArray(parsed.reservations) ? parsed.reservations : [],
        billingSnapshots: parsed.billingSnapshots && typeof parsed.billingSnapshots === 'object'
          ? parsed.billingSnapshots
          : {},
        events: Array.isArray(parsed.events) ? parsed.events : [],
      };
    }
  } catch {
    // Recreate clean state if corrupted
  }
  return {
    config: defaultConfig(),
    reservations: [],
    billingSnapshots: {},
    events: [],
  };
}

function writeLocalState(state: LocalStoreState): void {
  const tmpPath = `${LOCAL_STATE_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, LOCAL_STATE_PATH);
}

function expireStaleLocalReservations(state: LocalStoreState, nowMs: number): boolean {
  let changed = false;
  const nowIso = new Date(nowMs).toISOString();
  for (const r of state.reservations) {
    if (r.status === 'reserved' && new Date(r.expiresAt).getTime() <= nowMs) {
      r.status = 'expired';
      r.updatedAt = nowIso;
      changed = true;
    }
  }
  // Prune reservations older than 90 days to keep local file compact
  const cutoff = nowMs - 90 * 24 * 60 * 60 * 1000;
  const beforeLen = state.reservations.length;
  state.reservations = state.reservations.filter((r) => new Date(r.createdAt).getTime() >= cutoff);
  if (state.reservations.length !== beforeLen) changed = true;
  return changed;
}

function parseSupabaseConfigRow(row: Record<string, unknown>): SmsQuotaConfig {
  const modeRaw = String(row.daily_limit_mode || '10');
  const dailyLimitMode: DailySmsLimitOption =
    modeRaw === '5' || modeRaw === '10' || modeRaw === '20' || modeRaw === '50' || modeRaw === 'unlimited'
      ? modeRaw
      : '10';
  const dailyLimitValue = dailyLimitMode === 'unlimited' ? null : Number(row.daily_limit_value ?? Number(dailyLimitMode));
  return {
    enabled: row.enabled !== false,
    dailyLimitMode,
    dailyLimitValue,
    unlimitedConfirmedAt: typeof row.unlimited_confirmed_at === 'string' ? row.unlimited_confirmed_at : null,
    unlimitedConfirmedByEmail:
      typeof row.unlimited_confirmed_by_email === 'string' ? row.unlimited_confirmed_by_email : null,
    monthlySpendingLimitGbp: Math.max(0, Number(row.monthly_spending_limit_gbp ?? 0)),
    resetSchedule: 'midnight_utc',
    autoSuspendedReason: row.auto_suspended_reason === 'spending_limit' ? 'spending_limit' : null,
    autoSuspendedAt: typeof row.auto_suspended_at === 'string' ? row.auto_suspended_at : null,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    updatedByUid: typeof row.updated_by_uid === 'string' ? row.updated_by_uid : null,
    updatedByEmail: typeof row.updated_by_email === 'string' ? row.updated_by_email : null,
  };
}

function parseSupabaseBillingRow(row: Record<string, unknown>): BillingSyncSnapshot {
  const statusRaw = String(row.status || 'unavailable');
  const status: BillingSyncSnapshot['status'] =
    statusRaw === 'ok' || statusRaw === 'stale' || statusRaw === 'error' ? statusRaw : 'unavailable';
  const actual = row.actual_expenditure_gbp;
  const rawAmt = row.raw_amount;
  return {
    monthKey: String(row.month_key || getUtcMonthKey()),
    status,
    source: row.source === 'bigquery' ? 'bigquery' : 'unconfigured',
    actualExpenditureGbp: actual === null || actual === undefined ? null : Number(actual),
    rawCurrency: typeof row.raw_currency === 'string' ? row.raw_currency : null,
    rawAmount: rawAmt === null || rawAmt === undefined ? null : Number(rawAmt),
    dedupedRowCount: Number(row.deduped_row_count || 0),
    latestUsageEndTime: typeof row.latest_usage_end_time === 'string' ? row.latest_usage_end_time : null,
    lastSyncedAt: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
    note: typeof row.note === 'string' ? row.note : '',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
  };
}

function parseSupabaseEventRow(row: Record<string, unknown>): SmsServerEvent {
  return {
    id: String(row.id || ''),
    eventType: String(row.event_type || ''),
    actorEmail: typeof row.actor_email === 'string' ? row.actor_email : null,
    previousValue: typeof row.previous_value === 'string' ? row.previous_value : null,
    newValue: typeof row.new_value === 'string' ? row.new_value : null,
    reason: String(row.reason || ''),
    acknowledgedByAdmin: row.acknowledged_by_admin === true,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
  };
}

function parseSupabaseReservationRow(row: Record<string, unknown>): SmsReservationRecord {
  const statusRaw = String(row.status || 'reserved');
  const status: SmsReservationStatus =
    statusRaw === 'initiated' || statusRaw === 'failed' || statusRaw === 'released' || statusRaw === 'expired'
      ? statusRaw
      : 'reserved';
  return {
    id: String(row.id || ''),
    reservationTokenHash: String(row.reservation_token_hash || ''),
    utcDate: String(row.utc_date || ''),
    utcMonth: String(row.utc_month || ''),
    status,
    purpose: row.purpose === 'link' ? 'link' : 'signin',
    countryIso: String(row.country_iso || 'ZZ'),
    phoneHash: String(row.phone_hash || ''),
    ipHash: String(row.ip_hash || ''),
    uidHash: typeof row.uid_hash === 'string' ? row.uid_hash : null,
    isTestNumber: row.is_test_number === true,
    errorCode: typeof row.error_code === 'string' ? row.error_code : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    expiresAt: typeof row.expires_at === 'string' ? row.expires_at : new Date().toISOString(),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
  };
}

function buildPublicStatusMessage(
  reasonCode: MobileAuthPublicStatus['reasonCode'],
  nextResetAtUtc: string,
): string {
  const resetLabel = `${nextResetAtUtc.slice(11, 16)} UTC`;
  switch (reasonCode) {
    case 'AVAILABLE':
      return 'Mobile verification is available.';
    case 'DISABLED_BY_ADMIN':
      return 'Mobile verification is currently disabled. Please sign in with Google or email.';
    case 'DAILY_QUOTA_EXHAUSTED':
    case 'ZERO_COST_SPENDING_LIMIT':
      return `Mobile verification is temporarily unavailable because today's SMS limit has been reached. It will be available again after ${resetLabel} (midnight UTC). You can sign in with Google or email right now.`;
    case 'SPENDING_LIMIT_REACHED':
      return 'Mobile verification is temporarily suspended due to spending protection limits. Please sign in with Google or email.';
    case 'BILLING_DATA_UNAVAILABLE':
      return 'Mobile verification is temporarily paused while billing verification is unavailable. Please sign in with Google or email.';
    case 'STORAGE_UNAVAILABLE':
      return 'Mobile verification is temporarily unavailable. Please sign in with Google or email.';
  }
}

function mapReserveErrorMessage(code: ReserveSmsResult['code'], nextResetAtUtc: string): string {
  switch (code) {
    case 'DISABLED_BY_ADMIN':
      return buildPublicStatusMessage('DISABLED_BY_ADMIN', nextResetAtUtc);
    case 'DAILY_QUOTA_EXHAUSTED':
      return buildPublicStatusMessage('DAILY_QUOTA_EXHAUSTED', nextResetAtUtc);
    case 'ZERO_COST_SPENDING_LIMIT':
      return buildPublicStatusMessage('ZERO_COST_SPENDING_LIMIT', nextResetAtUtc);
    case 'SPENDING_LIMIT_REACHED':
      return buildPublicStatusMessage('SPENDING_LIMIT_REACHED', nextResetAtUtc);
    case 'BILLING_DATA_UNAVAILABLE':
      return buildPublicStatusMessage('BILLING_DATA_UNAVAILABLE', nextResetAtUtc);
    case 'PHONE_COOLDOWN':
      return 'A verification code was recently requested for this number. Please wait 45 seconds before requesting another.';
    case 'RATE_LIMITED_PHONE':
      return 'Too many verification attempts for this mobile number. Please wait before trying again or sign in with Google or email.';
    case 'RATE_LIMITED_IP':
      return 'Too many mobile verification requests from this connection. Please wait a few minutes or sign in with Google or email.';
    case 'RATE_LIMITED_USER':
      return 'You have reached your verification attempt limit for now. Please try again later.';
    case 'INVALID_PHONE':
      return 'Please enter a valid international mobile phone number.';
    case 'STORAGE_UNAVAILABLE':
      return 'Mobile verification is temporarily unavailable while quota protection is offline. Please use Google or email sign-in.';
    case 'RESERVED':
      return 'Verification slot reserved.';
  }
}

function computeEstimatedPendingGbp(reservations: SmsReservationRecord[], utcMonth: string): number {
  const byDay = new Map<string, number>();
  for (const r of reservations) {
    if (r.utcMonth !== utcMonth) continue;
    if (r.status === 'reserved' || r.status === 'initiated') {
      byDay.set(r.utcDate, (byDay.get(r.utcDate) || 0) + 1);
    }
  }
  let paidCount = 0;
  for (const count of byDay.values()) {
    if (count > FREE_DAILY_ALLOWANCE) {
      paidCount += count - FREE_DAILY_ALLOWANCE;
    }
  }
  return Math.round(paidCount * ESTIMATED_PAID_SMS_COST_GBP * 10000) / 10000;
}

function evaluatePublicStatus(
  config: SmsQuotaConfig,
  activeToday: number,
  billingSnapshot: BillingSyncSnapshot | null,
  nextResetAtUtc: string,
): MobileAuthPublicStatus {
  if (!config.enabled) {
    return {
      enabled: false,
      available: false,
      reasonCode: 'DISABLED_BY_ADMIN',
      message: buildPublicStatusMessage('DISABLED_BY_ADMIN', nextResetAtUtc),
      nextResetAtUtc,
      resetSchedule: 'midnight_utc',
    };
  }
  if (config.autoSuspendedReason === 'spending_limit') {
    return {
      enabled: true,
      available: false,
      reasonCode: 'SPENDING_LIMIT_REACHED',
      message: buildPublicStatusMessage('SPENDING_LIMIT_REACHED', nextResetAtUtc),
      nextResetAtUtc,
      resetSchedule: 'midnight_utc',
    };
  }
  if (config.dailyLimitMode !== 'unlimited' && config.dailyLimitValue !== null && activeToday >= config.dailyLimitValue) {
    return {
      enabled: true,
      available: false,
      reasonCode: 'DAILY_QUOTA_EXHAUSTED',
      message: buildPublicStatusMessage('DAILY_QUOTA_EXHAUSTED', nextResetAtUtc),
      nextResetAtUtc,
      resetSchedule: 'midnight_utc',
    };
  }
  if (activeToday >= FREE_DAILY_ALLOWANCE) {
    if (config.monthlySpendingLimitGbp <= 0) {
      return {
        enabled: true,
        available: false,
        reasonCode: 'ZERO_COST_SPENDING_LIMIT',
        message: buildPublicStatusMessage('ZERO_COST_SPENDING_LIMIT', nextResetAtUtc),
        nextResetAtUtc,
        resetSchedule: 'midnight_utc',
      };
    }
    const freshness = evaluateBillingFreshness(billingSnapshot);
    if (!freshness.isTrustedForPaidSpend) {
      return {
        enabled: true,
        available: false,
        reasonCode: 'BILLING_DATA_UNAVAILABLE',
        message: buildPublicStatusMessage('BILLING_DATA_UNAVAILABLE', nextResetAtUtc),
        nextResetAtUtc,
        resetSchedule: 'midnight_utc',
      };
    }
  }
  return {
    enabled: true,
    available: true,
    reasonCode: 'AVAILABLE',
    message: buildPublicStatusMessage('AVAILABLE', nextResetAtUtc),
    nextResetAtUtc,
    resetSchedule: 'midnight_utc',
  };
}

async function tryLoadSupabaseOverviewData(utcMonth: string): Promise<{
  ok: true;
  config: SmsQuotaConfig;
  reservations: SmsReservationRecord[];
  billing: BillingSyncSnapshot | null;
  events: SmsServerEvent[];
} | { ok: false; error: string }> {
  const supa = getSupabaseRestConfig();
  if (!supa) {
    return { ok: false, error: 'SUPABASE_URL or SUPABASE_SECRET_KEY is not configured.' };
  }
  const headers = supabaseRestHeaders(supa.secretKey);
  try {
    // Expire stale reserved rows before reading counts
    const nowIso = new Date().toISOString();
    await fetch(
      `${supa.baseUrl}/rest/v1/sms_reservations?status=eq.reserved&expires_at=lte.${encodeURIComponent(nowIso)}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: 'expired', updated_at: nowIso }),
      },
    ).catch(() => {});

    const [cfgRes, resvRes, billRes, evtRes] = await Promise.all([
      fetch(`${supa.baseUrl}/rest/v1/sms_quota_config?id=eq.default&select=*`, { headers }),
      fetch(
        `${supa.baseUrl}/rest/v1/sms_reservations?utc_month=eq.${encodeURIComponent(utcMonth)}&select=*&order=created_at.desc&limit=5000`,
        { headers },
      ),
      fetch(
        `${supa.baseUrl}/rest/v1/sms_billing_snapshots?month_key=eq.${encodeURIComponent(utcMonth)}&select=*`,
        { headers },
      ),
      fetch(`${supa.baseUrl}/rest/v1/sms_server_events?select=*&order=created_at.desc&limit=25`, {
        headers,
      }),
    ]);

    if (!cfgRes.ok || !resvRes.ok || !billRes.ok || !evtRes.ok) {
      return {
        ok: false,
        error: `Supabase SMS tables unavailable (HTTP ${cfgRes.status}/${resvRes.status}). Run supabase/sms_quota_schema.sql in Supabase SQL Editor.`,
      };
    }

    const cfgRows = (await cfgRes.json()) as Array<Record<string, unknown>>;
    const resvRows = (await resvRes.json()) as Array<Record<string, unknown>>;
    const billRows = (await billRes.json()) as Array<Record<string, unknown>>;
    const evtRows = (await evtRes.json()) as Array<Record<string, unknown>>;

    return {
      ok: true,
      config: cfgRows[0] ? parseSupabaseConfigRow(cfgRows[0]) : defaultConfig(),
      reservations: resvRows.map(parseSupabaseReservationRow),
      billing: billRows[0] ? parseSupabaseBillingRow(billRows[0]) : null,
      events: evtRows.map(parseSupabaseEventRow),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Supabase connection error.',
    };
  }
}

export async function getMobileAuthPublicStatus(): Promise<MobileAuthPublicStatus> {
  const now = new Date();
  const utcDate = getUtcDateKey(now);
  const utcMonth = getUtcMonthKey(now);
  const nextResetAtUtc = getNextMidnightUtcIso(now);

  const supaData = await tryLoadSupabaseOverviewData(utcMonth);
  if (supaData.ok) {
    const activeToday = supaData.reservations.filter(
      (r) => r.utcDate === utcDate && (r.status === 'reserved' || r.status === 'initiated'),
    ).length;
    return evaluatePublicStatus(supaData.config, activeToday, supaData.billing, nextResetAtUtc);
  }

  if (isProductionEnv()) {
    return {
      enabled: false,
      available: false,
      reasonCode: 'STORAGE_UNAVAILABLE',
      message: buildPublicStatusMessage('STORAGE_UNAVAILABLE', nextResetAtUtc),
      nextResetAtUtc,
      resetSchedule: 'midnight_utc',
    };
  }

  return withLocalMutex(() => {
    const state = readLocalState();
    if (expireStaleLocalReservations(state, now.getTime())) {
      writeLocalState(state);
    }
    const activeToday = state.reservations.filter(
      (r) => r.utcDate === utcDate && (r.status === 'reserved' || r.status === 'initiated'),
    ).length;
    return evaluatePublicStatus(
      state.config,
      activeToday,
      state.billingSnapshots[utcMonth] || null,
      nextResetAtUtc,
    );
  });
}

export async function reserveSmsQuota(params: {
  phoneE164: string;
  countryIso?: string;
  purpose: 'signin' | 'link';
  clientIp: string;
  uid?: string | null;
  isTestNumber?: boolean;
}): Promise<ReserveSmsResult> {
  const now = new Date();
  const utcDate = getUtcDateKey(now);
  const utcMonth = getUtcMonthKey(now);
  const nextResetAtUtc = getNextMidnightUtcIso(now);

  const cleanPhone = params.phoneE164.trim();
  if (!isValidE164(cleanPhone)) {
    return {
      allowed: false,
      code: 'INVALID_PHONE',
      message: mapReserveErrorMessage('INVALID_PHONE', nextResetAtUtc),
      nextResetAtUtc,
    };
  }

  const inferredIso = (params.countryIso?.trim().toUpperCase() || inferCountryIsoFromE164(cleanPhone) || 'ZZ').slice(0, 4);
  const countryIso = PHONE_COUNTRIES_BY_ISO[inferredIso] ? inferredIso : (inferCountryIsoFromE164(cleanPhone) || 'ZZ');
  const reservationId = `sms_${crypto.randomBytes(12).toString('hex')}`;
  const reservationToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hmacHash('token', reservationToken);
  const phoneHash = hmacHash('phone', cleanPhone);
  const ipHash = hmacHash('ip', params.clientIp || 'unknown');
  const uidHash = params.uid ? hmacHash('uid', params.uid) : null;
  const expiresAt = new Date(now.getTime() + RESERVATION_TTL_SECONDS * 1000).toISOString();

  // 1. Try Supabase atomic RPC first
  const supa = getSupabaseRestConfig();
  if (supa) {
    try {
      const rpcRes = await fetch(`${supa.baseUrl}/rest/v1/rpc/reserve_sms_quota`, {
        method: 'POST',
        headers: supabaseRestHeaders(supa.secretKey),
        body: JSON.stringify({
          p_reservation_id: reservationId,
          p_token_hash: tokenHash,
          p_utc_date: utcDate,
          p_utc_month: utcMonth,
          p_purpose: params.purpose,
          p_country_iso: countryIso,
          p_phone_hash: phoneHash,
          p_ip_hash: ipHash,
          p_uid_hash: uidHash,
          p_is_test_number: params.isTestNumber === true,
          p_ttl_seconds: RESERVATION_TTL_SECONDS,
          p_free_daily_allowance: FREE_DAILY_ALLOWANCE,
          p_estimated_unit_cost_gbp: ESTIMATED_PAID_SMS_COST_GBP,
        }),
      });

      if (rpcRes.ok) {
        const result = (await rpcRes.json()) as { allowed?: boolean; code?: string };
        if (result?.allowed === true) {
          return {
            allowed: true,
            code: 'RESERVED',
            message: mapReserveErrorMessage('RESERVED', nextResetAtUtc),
            reservationId,
            reservationToken,
            expiresAt,
            nextResetAtUtc,
          };
        }
        const code = (result?.code || 'DAILY_QUOTA_EXHAUSTED') as ReserveSmsResult['code'];
        return {
          allowed: false,
          code,
          message: mapReserveErrorMessage(code, nextResetAtUtc),
          nextResetAtUtc,
          retryAfterSeconds: code === 'PHONE_COOLDOWN' ? 45 : undefined,
        };
      }
      if (isProductionEnv()) {
        return {
          allowed: false,
          code: 'STORAGE_UNAVAILABLE',
          message: mapReserveErrorMessage('STORAGE_UNAVAILABLE', nextResetAtUtc),
          nextResetAtUtc,
        };
      }
    } catch {
      if (isProductionEnv()) {
        return {
          allowed: false,
          code: 'STORAGE_UNAVAILABLE',
          message: mapReserveErrorMessage('STORAGE_UNAVAILABLE', nextResetAtUtc),
          nextResetAtUtc,
        };
      }
    }
  } else if (isProductionEnv()) {
    return {
      allowed: false,
      code: 'STORAGE_UNAVAILABLE',
      message: mapReserveErrorMessage('STORAGE_UNAVAILABLE', nextResetAtUtc),
      nextResetAtUtc,
    };
  }

  // 2. Development / Preview atomic mutex-protected local ledger
  return withLocalMutex(() => {
    const state = readLocalState();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    expireStaleLocalReservations(state, nowMs);

    const cfg = state.config;
    if (!cfg.enabled) {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'DISABLED_BY_ADMIN',
        message: mapReserveErrorMessage('DISABLED_BY_ADMIN', nextResetAtUtc),
        nextResetAtUtc,
      };
    }

    if (cfg.autoSuspendedReason === 'spending_limit') {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'SPENDING_LIMIT_REACHED',
        message: mapReserveErrorMessage('SPENDING_LIMIT_REACHED', nextResetAtUtc),
        nextResetAtUtc,
      };
    }

    const activeToday = state.reservations.filter(
      (r) => r.utcDate === utcDate && (r.status === 'reserved' || r.status === 'initiated'),
    ).length;

    if (cfg.dailyLimitMode !== 'unlimited' && cfg.dailyLimitValue !== null && activeToday >= cfg.dailyLimitValue) {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'DAILY_QUOTA_EXHAUSTED',
        message: mapReserveErrorMessage('DAILY_QUOTA_EXHAUSTED', nextResetAtUtc),
        nextResetAtUtc,
      };
    }

    const billingSnapshot = state.billingSnapshots[utcMonth] || null;
    const freshness = evaluateBillingFreshness(billingSnapshot);

    // Immediate spending threshold check when actual expenditure already hits positive limit
    if (
      cfg.monthlySpendingLimitGbp > 0 &&
      freshness.isTrustedForPaidSpend &&
      billingSnapshot &&
      billingSnapshot.actualExpenditureGbp !== null &&
      billingSnapshot.actualExpenditureGbp >= cfg.monthlySpendingLimitGbp
    ) {
      cfg.autoSuspendedReason = 'spending_limit';
      cfg.autoSuspendedAt = nowIso;
      cfg.updatedAt = nowIso;
      state.events.unshift({
        id: `evt_${crypto.randomBytes(8).toString('hex')}`,
        eventType: 'MOBILE_AUTH_AUTO_SUSPENDED',
        actorEmail: 'system@geosmart',
        previousValue: 'active',
        newValue: 'suspended (spending_limit)',
        reason: `Automatic suspension: monthly billing expenditure (£${billingSnapshot.actualExpenditureGbp.toFixed(2)}) reached configured limit (£${cfg.monthlySpendingLimitGbp.toFixed(2)}).`,
        acknowledgedByAdmin: false,
        createdAt: nowIso,
      });
      writeLocalState(state);
      return {
        allowed: false,
        code: 'SPENDING_LIMIT_REACHED',
        message: mapReserveErrorMessage('SPENDING_LIMIT_REACHED', nextResetAtUtc),
        nextResetAtUtc,
      };
    }

    // Zero-cost / paid SMS boundary check (beyond free daily allowance of 10)
    if (activeToday >= FREE_DAILY_ALLOWANCE) {
      if (cfg.monthlySpendingLimitGbp <= 0) {
        writeLocalState(state);
        return {
          allowed: false,
          code: 'ZERO_COST_SPENDING_LIMIT',
          message: mapReserveErrorMessage('ZERO_COST_SPENDING_LIMIT', nextResetAtUtc),
          nextResetAtUtc,
        };
      }

      if (!freshness.isTrustedForPaidSpend || !billingSnapshot || billingSnapshot.actualExpenditureGbp === null) {
        writeLocalState(state);
        return {
          allowed: false,
          code: 'BILLING_DATA_UNAVAILABLE',
          message: mapReserveErrorMessage('BILLING_DATA_UNAVAILABLE', nextResetAtUtc),
          nextResetAtUtc,
        };
      }

      const estimatedPending = computeEstimatedPendingGbp(state.reservations, utcMonth) + ESTIMATED_PAID_SMS_COST_GBP;
      if (billingSnapshot.actualExpenditureGbp + estimatedPending > cfg.monthlySpendingLimitGbp) {
        cfg.autoSuspendedReason = 'spending_limit';
        cfg.autoSuspendedAt = nowIso;
        cfg.updatedAt = nowIso;
        state.events.unshift({
          id: `evt_${crypto.randomBytes(8).toString('hex')}`,
          eventType: 'MOBILE_AUTH_AUTO_SUSPENDED',
          actorEmail: 'system@geosmart',
          previousValue: 'active',
          newValue: 'suspended (spending_limit)',
          reason: `Automatic suspension: actual + estimated SMS spend (£${(billingSnapshot.actualExpenditureGbp + estimatedPending).toFixed(2)}) would exceed limit (£${cfg.monthlySpendingLimitGbp.toFixed(2)}).`,
          acknowledgedByAdmin: false,
          createdAt: nowIso,
        });
        writeLocalState(state);
        return {
          allowed: false,
          code: 'SPENDING_LIMIT_REACHED',
          message: mapReserveErrorMessage('SPENDING_LIMIT_REACHED', nextResetAtUtc),
          nextResetAtUtc,
        };
      }
    }

    // Per-phone rate limits
    const phoneActive = state.reservations.some(
      (r) => r.phoneHash === phoneHash && r.status === 'reserved' && new Date(r.expiresAt).getTime() > nowMs,
    );
    if (phoneActive) {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'PHONE_COOLDOWN',
        message: mapReserveErrorMessage('PHONE_COOLDOWN', nextResetAtUtc),
        nextResetAtUtc,
        retryAfterSeconds: 45,
      };
    }

    const phoneRecent = state.reservations.some(
      (r) =>
        r.phoneHash === phoneHash &&
        (r.status === 'reserved' || r.status === 'initiated') &&
        nowMs - new Date(r.createdAt).getTime() < 45_000,
    );
    if (phoneRecent) {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'PHONE_COOLDOWN',
        message: mapReserveErrorMessage('PHONE_COOLDOWN', nextResetAtUtc),
        nextResetAtUtc,
        retryAfterSeconds: 45,
      };
    }

    const phoneHour = state.reservations.filter(
      (r) =>
        r.phoneHash === phoneHash &&
        (r.status === 'reserved' || r.status === 'initiated') &&
        nowMs - new Date(r.createdAt).getTime() < 3_600_000,
    ).length;
    if (phoneHour >= 3) {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'RATE_LIMITED_PHONE',
        message: mapReserveErrorMessage('RATE_LIMITED_PHONE', nextResetAtUtc),
        nextResetAtUtc,
      };
    }

    const phoneDay = state.reservations.filter(
      (r) =>
        r.phoneHash === phoneHash &&
        r.utcDate === utcDate &&
        (r.status === 'reserved' || r.status === 'initiated'),
    ).length;
    if (phoneDay >= 5) {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'RATE_LIMITED_PHONE',
        message: mapReserveErrorMessage('RATE_LIMITED_PHONE', nextResetAtUtc),
        nextResetAtUtc,
      };
    }

    // Per-IP rate limits
    const ip15m = state.reservations.filter(
      (r) =>
        r.ipHash === ipHash &&
        (r.status === 'reserved' || r.status === 'initiated') &&
        nowMs - new Date(r.createdAt).getTime() < 900_000,
    ).length;
    if (ip15m >= 5) {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'RATE_LIMITED_IP',
        message: mapReserveErrorMessage('RATE_LIMITED_IP', nextResetAtUtc),
        nextResetAtUtc,
      };
    }

    const ipDay = state.reservations.filter(
      (r) =>
        r.ipHash === ipHash &&
        r.utcDate === utcDate &&
        (r.status === 'reserved' || r.status === 'initiated'),
    ).length;
    if (ipDay >= 8) {
      writeLocalState(state);
      return {
        allowed: false,
        code: 'RATE_LIMITED_IP',
        message: mapReserveErrorMessage('RATE_LIMITED_IP', nextResetAtUtc),
        nextResetAtUtc,
      };
    }

    // Per-UID rate limits
    if (uidHash) {
      const uidHour = state.reservations.filter(
        (r) =>
          r.uidHash === uidHash &&
          (r.status === 'reserved' || r.status === 'initiated') &&
          nowMs - new Date(r.createdAt).getTime() < 3_600_000,
      ).length;
      if (uidHour >= 3) {
        writeLocalState(state);
        return {
          allowed: false,
          code: 'RATE_LIMITED_USER',
          message: mapReserveErrorMessage('RATE_LIMITED_USER', nextResetAtUtc),
          nextResetAtUtc,
        };
      }
      const uidDay = state.reservations.filter(
        (r) =>
          r.uidHash === uidHash &&
          r.utcDate === utcDate &&
          (r.status === 'reserved' || r.status === 'initiated'),
      ).length;
      if (uidDay >= 5) {
        writeLocalState(state);
        return {
          allowed: false,
          code: 'RATE_LIMITED_USER',
          message: mapReserveErrorMessage('RATE_LIMITED_USER', nextResetAtUtc),
          nextResetAtUtc,
        };
      }
    }

    state.reservations.push({
      id: reservationId,
      reservationTokenHash: tokenHash,
      utcDate,
      utcMonth,
      status: 'reserved',
      purpose: params.purpose,
      countryIso,
      phoneHash,
      ipHash,
      uidHash,
      isTestNumber: params.isTestNumber === true,
      errorCode: null,
      createdAt: nowIso,
      expiresAt,
      updatedAt: nowIso,
    });
    writeLocalState(state);

    return {
      allowed: true,
      code: 'RESERVED',
      message: mapReserveErrorMessage('RESERVED', nextResetAtUtc),
      reservationId,
      reservationToken,
      expiresAt,
      nextResetAtUtc,
    };
  });
}

export async function finalizeSmsReservation(params: {
  reservationId: string;
  reservationToken: string;
  outcome: 'initiated' | 'failed' | 'released';
  errorCode?: string | null;
}): Promise<{ ok: boolean; status?: SmsReservationStatus; error?: string }> {
  const id = params.reservationId.trim();
  const token = params.reservationToken.trim();
  if (!id || !token || id.length > 80 || token.length > 128) {
    return { ok: false, error: 'Invalid reservation reference.' };
  }
  const tokenHash = hmacHash('token', token);
  const cleanError = params.errorCode ? String(params.errorCode).slice(0, 80) : null;
  const nowIso = new Date().toISOString();

  const supa = getSupabaseRestConfig();
  if (supa) {
    try {
      const res = await fetch(
        `${supa.baseUrl}/rest/v1/sms_reservations?id=eq.${encodeURIComponent(id)}&reservation_token_hash=eq.${encodeURIComponent(tokenHash)}&status=eq.reserved`,
        {
          method: 'PATCH',
          headers: supabaseRestHeaders(supa.secretKey, { Prefer: 'return=representation' }),
          body: JSON.stringify({
            status: params.outcome,
            error_code: cleanError,
            updated_at: nowIso,
          }),
        },
      );
      if (res.ok) {
        const rows = (await res.json()) as Array<Record<string, unknown>>;
        if (rows.length > 0) {
          return { ok: true, status: params.outcome };
        }
        return { ok: false, error: 'Reservation already finalized or expired.' };
      }
      if (isProductionEnv()) {
        return { ok: false, error: 'Could not update SMS reservation status.' };
      }
    } catch {
      if (isProductionEnv()) {
        return { ok: false, error: 'Could not update SMS reservation status.' };
      }
    }
  } else if (isProductionEnv()) {
    return { ok: false, error: 'SMS quota store unavailable.' };
  }

  return withLocalMutex(() => {
    const state = readLocalState();
    const record = state.reservations.find(
      (r) => r.id === id && r.reservationTokenHash === tokenHash,
    );
    if (!record) {
      return { ok: false, error: 'Reservation not found.' };
    }
    if (record.status !== 'reserved') {
      return { ok: true, status: record.status };
    }
    record.status = params.outcome;
    record.errorCode = cleanError;
    record.updatedAt = nowIso;
    writeLocalState(state);
    return { ok: true, status: params.outcome };
  });
}

function buildAdminOverview(
  storageMode: SmsAdminOverview['storageMode'],
  storageNote: string,
  config: SmsQuotaConfig,
  reservations: SmsReservationRecord[],
  billingSnapshot: BillingSyncSnapshot | null,
  events: SmsServerEvent[],
): SmsAdminOverview {
  const now = new Date();
  const utcDate = getUtcDateKey(now);
  const utcMonth = getUtcMonthKey(now);
  const nextResetAtUtc = getNextMidnightUtcIso(now);

  let dailyInitiated = 0;
  let dailyReserved = 0;
  let dailyFailed = 0;
  let dailyReleased = 0;
  let dailyExpired = 0;

  let monthInitiated = 0;
  let monthReserved = 0;
  let monthFailed = 0;

  const countryMap = new Map<
    string,
    { countryIso: string; countryName: string; initiated: number; failed: number; reserved: number; total: number }
  >();

  for (const r of reservations) {
    if (r.utcDate === utcDate) {
      if (r.status === 'initiated') dailyInitiated += 1;
      else if (r.status === 'reserved') dailyReserved += 1;
      else if (r.status === 'failed') dailyFailed += 1;
      else if (r.status === 'released') dailyReleased += 1;
      else if (r.status === 'expired') dailyExpired += 1;
    }

    if (r.utcMonth === utcMonth) {
      if (r.status === 'initiated') monthInitiated += 1;
      else if (r.status === 'reserved') monthReserved += 1;
      else if (r.status === 'failed') monthFailed += 1;

      if (r.status === 'initiated' || r.status === 'reserved' || r.status === 'failed') {
        const iso = r.countryIso || 'ZZ';
        const existing = countryMap.get(iso) || {
          countryIso: iso,
          countryName: PHONE_COUNTRIES_BY_ISO[iso]?.name || (iso === 'ZZ' ? 'Other / Unknown' : iso),
          initiated: 0,
          failed: 0,
          reserved: 0,
          total: 0,
        };
        if (r.status === 'initiated') existing.initiated += 1;
        else if (r.status === 'reserved') existing.reserved += 1;
        else if (r.status === 'failed') existing.failed += 1;
        existing.total = existing.initiated + existing.reserved;
        countryMap.set(iso, existing);
      }
    }
  }

  const activeToday = dailyInitiated + dailyReserved;
  const allowance = config.dailyLimitMode === 'unlimited' ? null : (config.dailyLimitValue ?? 10);
  const remaining = allowance === null ? null : Math.max(0, allowance - activeToday);

  const estimatedPendingGbp = computeEstimatedPendingGbp(reservations, utcMonth);
  const freshness = evaluateBillingFreshness(billingSnapshot);
  const actualExpenditureGbp =
    billingSnapshot && billingSnapshot.status !== 'unavailable' && billingSnapshot.status !== 'error'
      ? billingSnapshot.actualExpenditureGbp
      : null;

  const remainingAllowanceGbp =
    actualExpenditureGbp !== null
      ? Math.max(0, Math.round((config.monthlySpendingLimitGbp - actualExpenditureGbp) * 10000) / 10000)
      : null;

  let spendingStatus: SmsAdminOverview['spending']['spendingStatus'];
  if (config.autoSuspendedReason === 'spending_limit') {
    spendingStatus = 'suspended_limit_reached';
  } else if (config.monthlySpendingLimitGbp <= 0) {
    spendingStatus = 'protected_zero_cost';
  } else if (!freshness.isTrustedForPaidSpend) {
    spendingStatus = 'billing_unavailable';
  } else {
    spendingStatus = 'within_budget';
  }

  const publicStatus =
    storageMode === 'unavailable'
      ? {
          enabled: false,
          available: false,
          reasonCode: 'STORAGE_UNAVAILABLE' as const,
          message: buildPublicStatusMessage('STORAGE_UNAVAILABLE', nextResetAtUtc),
          nextResetAtUtc,
          resetSchedule: 'midnight_utc' as const,
        }
      : evaluatePublicStatus(config, activeToday, billingSnapshot, nextResetAtUtc);

  return {
    storageMode,
    storageNote,
    config,
    publicStatus,
    utcDate,
    utcMonth,
    nextResetAtUtc,
    daily: {
      requestsConsumingQuota: activeToday,
      initiatedCount: dailyInitiated,
      reservedCount: dailyReserved,
      failedCount: dailyFailed,
      releasedCount: dailyReleased,
      expiredCount: dailyExpired,
      allowance,
      remaining,
      effectiveZeroCostCap: FREE_DAILY_ALLOWANCE,
    },
    monthly: {
      totalConsumingQuota: monthInitiated + monthReserved,
      initiatedCount: monthInitiated,
      failedCount: monthFailed,
      reservedCount: monthReserved,
      byCountry: Array.from(countryMap.values()).sort((a, b) => b.total - a.total || b.failed - a.failed),
    },
    spending: {
      configuredLimitGbp: config.monthlySpendingLimitGbp,
      actualExpenditureGbp,
      estimatedPendingGbp: estimatedPendingGbp > 0 ? estimatedPendingGbp : null,
      remainingAllowanceGbp,
      spendingStatus,
      billingConfigured: Boolean(getBigQueryBillingConfig()),
      billingSource: billingSnapshot?.source || (getBigQueryBillingConfig() ? 'bigquery' : 'unconfigured'),
      billingStatus: billingSnapshot?.status || 'unavailable',
      billingFreshness: freshness.freshness,
      billingFreshnessLabel: freshness.label,
      lastBillingSyncAt: billingSnapshot?.lastSyncedAt || null,
      latestUsageEndTime: billingSnapshot?.latestUsageEndTime || null,
      billingNote:
        billingSnapshot?.note ||
        'Google Cloud Billing BigQuery export is not configured on this server yet. Actual expenditure cannot be displayed until configured.',
    },
    unacknowledgedAlerts: events.filter(
      (e) => e.eventType === 'MOBILE_AUTH_AUTO_SUSPENDED' && !e.acknowledgedByAdmin,
    ),
    recentEvents: events.slice(0, 15),
  };
}

export async function getSmsAdminOverview(): Promise<SmsAdminOverview> {
  const utcMonth = getUtcMonthKey();
  const supaData = await tryLoadSupabaseOverviewData(utcMonth);
  if (supaData.ok) {
    return buildAdminOverview(
      'supabase',
      'Backed by Supabase PostgreSQL REST/RPC with atomic quota locking.',
      supaData.config,
      supaData.reservations,
      supaData.billing,
      supaData.events,
    );
  }

  const supaError = 'error' in supaData ? supaData.error : 'Supabase SMS tables unavailable.';

  if (isProductionEnv()) {
    return buildAdminOverview(
      'unavailable',
      supaError,
      defaultConfig(),
      [],
      null,
      [],
    );
  }

  return withLocalMutex(() => {
    const state = readLocalState();
    if (expireStaleLocalReservations(state, Date.now())) {
      writeLocalState(state);
    }
    return buildAdminOverview(
      'local_dev_fallback',
      `Development local fallback active (${supaError}). Production requires Supabase schema initialization.`,
      state.config,
      state.reservations,
      state.billingSnapshots[utcMonth] || null,
      state.events,
    );
  });
}

function summarizeConfig(cfg: SmsQuotaConfig): string {
  const limitLabel = cfg.dailyLimitMode === 'unlimited' ? 'Unlimited' : `${cfg.dailyLimitValue ?? 10}/day`;
  const suspLabel = cfg.autoSuspendedReason ? `suspended:${cfg.autoSuspendedReason}` : 'active';
  return `enabled=${cfg.enabled ? 'ON' : 'OFF'}, daily=${limitLabel}, limit=£${cfg.monthlySpendingLimitGbp.toFixed(2)}, status=${suspLabel}`;
}

export async function updateSmsQuotaConfig(input: UpdateSmsConfigInput): Promise<UpdateSmsConfigResult> {
  const reason = input.reason.trim();
  if (reason.length < 5 || reason.length > 240) {
    throw new Error('A written reason (5 to 240 characters) is required for every Mobile Authentication setting change.');
  }

  if (input.dailyLimitMode !== undefined) {
    const validModes: DailySmsLimitOption[] = ['5', '10', '20', '50', 'unlimited'];
    if (!validModes.includes(input.dailyLimitMode)) {
      throw new Error('Daily SMS limit must be 5, 10, 20, 50, or Unlimited.');
    }
    if (input.dailyLimitMode === 'unlimited' && input.confirmUnlimitedWarning !== true) {
      throw new Error('Explicit confirmation of the financial risk warning is required to enable Unlimited SMS.');
    }
  }

  if (input.monthlySpendingLimitGbp !== undefined) {
    if (
      typeof input.monthlySpendingLimitGbp !== 'number' ||
      !Number.isFinite(input.monthlySpendingLimitGbp) ||
      input.monthlySpendingLimitGbp < 0 ||
      input.monthlySpendingLimitGbp > 10000
    ) {
      throw new Error('Monthly maximum expenditure must be a valid GBP amount between £0 and £10,000.');
    }
  }

  const nowIso = new Date().toISOString();

  const applyChanges = (current: SmsQuotaConfig): { next: SmsQuotaConfig; changedFields: string[] } => {
    const changedFields: string[] = [];
    const next: SmsQuotaConfig = { ...current };

    if (typeof input.enabled === 'boolean' && input.enabled !== current.enabled) {
      next.enabled = input.enabled;
      changedFields.push('enabled');
    }
    if (input.dailyLimitMode !== undefined && input.dailyLimitMode !== current.dailyLimitMode) {
      next.dailyLimitMode = input.dailyLimitMode;
      next.dailyLimitValue = input.dailyLimitMode === 'unlimited' ? null : Number(input.dailyLimitMode);
      if (input.dailyLimitMode === 'unlimited') {
        next.unlimitedConfirmedAt = nowIso;
        next.unlimitedConfirmedByEmail = input.adminEmail;
      } else {
        next.unlimitedConfirmedAt = null;
        next.unlimitedConfirmedByEmail = null;
      }
      changedFields.push('dailyLimit');
    }
    if (input.monthlySpendingLimitGbp !== undefined) {
      const rounded = Math.round(input.monthlySpendingLimitGbp * 100) / 100;
      if (rounded !== current.monthlySpendingLimitGbp) {
        next.monthlySpendingLimitGbp = rounded;
        changedFields.push('monthlySpendingLimitGbp');
      }
    }
    if (input.clearAutoSuspension === true && current.autoSuspendedReason !== null) {
      next.autoSuspendedReason = null;
      next.autoSuspendedAt = null;
      changedFields.push('autoSuspendedReason');
    }

    if (changedFields.length === 0) {
      throw new Error('No settings were changed.');
    }

    next.updatedAt = nowIso;
    next.updatedByUid = input.adminUid;
    next.updatedByEmail = input.adminEmail;
    return { next, changedFields };
  };

  const supa = getSupabaseRestConfig();
  if (supa) {
    const existing = await tryLoadSupabaseOverviewData(getUtcMonthKey());
    if (existing.ok) {
      const previousSummary = summarizeConfig(existing.config);
      const { next, changedFields } = applyChanges(existing.config);
      const newSummary = summarizeConfig(next);

      const patchRes = await fetch(`${supa.baseUrl}/rest/v1/sms_quota_config?id=eq.default`, {
        method: 'PATCH',
        headers: supabaseRestHeaders(supa.secretKey),
        body: JSON.stringify({
          enabled: next.enabled,
          daily_limit_mode: next.dailyLimitMode,
          daily_limit_value: next.dailyLimitValue,
          unlimited_confirmed_at: next.unlimitedConfirmedAt,
          unlimited_confirmed_by_email: next.unlimitedConfirmedByEmail,
          monthly_spending_limit_gbp: next.monthlySpendingLimitGbp,
          auto_suspended_reason: next.autoSuspendedReason,
          auto_suspended_at: next.autoSuspendedAt,
          updated_at: next.updatedAt,
          updated_by_uid: next.updatedByUid,
          updated_by_email: next.updatedByEmail,
        }),
      });
      if (!patchRes.ok) {
        throw new Error(`Failed to persist Mobile Auth settings in Supabase (HTTP ${patchRes.status}).`);
      }

      await fetch(`${supa.baseUrl}/rest/v1/sms_server_events`, {
        method: 'POST',
        headers: supabaseRestHeaders(supa.secretKey),
        body: JSON.stringify({
          id: `evt_${crypto.randomBytes(8).toString('hex')}`,
          event_type: 'MOBILE_AUTH_CONFIG_UPDATED',
          actor_email: input.adminEmail,
          previous_value: previousSummary,
          new_value: newSummary,
          reason,
          acknowledged_by_admin: true,
          created_at: nowIso,
        }),
      }).catch(() => {});

      if (input.clearAutoSuspension) {
        await fetch(
          `${supa.baseUrl}/rest/v1/sms_server_events?event_type=eq.MOBILE_AUTH_AUTO_SUSPENDED&acknowledged_by_admin=eq.false`,
          {
            method: 'PATCH',
            headers: supabaseRestHeaders(supa.secretKey),
            body: JSON.stringify({ acknowledged_by_admin: true }),
          },
        ).catch(() => {});
      }

      return { config: next, previousSummary, newSummary, changedFields, reason, timestamp: nowIso };
    } else if (isProductionEnv()) {
      throw new Error('error' in existing ? existing.error : 'Supabase SMS tables unavailable.');
    }
  } else if (isProductionEnv()) {
    throw new Error('Supabase configuration is missing in production.');
  }

  return withLocalMutex(() => {
    const state = readLocalState();
    const previousSummary = summarizeConfig(state.config);
    const { next, changedFields } = applyChanges(state.config);
    const newSummary = summarizeConfig(next);
    state.config = next;
    state.events.unshift({
      id: `evt_${crypto.randomBytes(8).toString('hex')}`,
      eventType: 'MOBILE_AUTH_CONFIG_UPDATED',
      actorEmail: input.adminEmail,
      previousValue: previousSummary,
      newValue: newSummary,
      reason,
      acknowledgedByAdmin: true,
      createdAt: nowIso,
    });
    if (input.clearAutoSuspension) {
      for (const ev of state.events) {
        if (ev.eventType === 'MOBILE_AUTH_AUTO_SUSPENDED') {
          ev.acknowledgedByAdmin = true;
        }
      }
    }
    state.events = state.events.slice(0, 100);
    writeLocalState(state);
    return { config: next, previousSummary, newSummary, changedFields, reason, timestamp: nowIso };
  });
}

export async function syncAndStoreCloudBilling(monthKey = getUtcMonthKey()): Promise<BillingSyncSnapshot> {
  const snapshot = await fetchCloudBillingSmsExpenditure(monthKey);

  const supa = getSupabaseRestConfig();
  if (supa) {
    try {
      const res = await fetch(`${supa.baseUrl}/rest/v1/sms_billing_snapshots?on_conflict=month_key`, {
        method: 'POST',
        headers: supabaseRestHeaders(supa.secretKey, {
          Prefer: 'resolution=merge-duplicates',
        }),
        body: JSON.stringify({
          month_key: snapshot.monthKey,
          status: snapshot.status,
          source: snapshot.source,
          actual_expenditure_gbp: snapshot.actualExpenditureGbp,
          raw_currency: snapshot.rawCurrency,
          raw_amount: snapshot.rawAmount,
          deduped_row_count: snapshot.dedupedRowCount,
          latest_usage_end_time: snapshot.latestUsageEndTime,
          last_synced_at: snapshot.lastSyncedAt,
          note: snapshot.note,
          updated_at: snapshot.updatedAt,
        }),
      });

      if (res.ok) {
        // Also evaluate immediate auto-suspension if actual expenditure reached configured limit
        const overview = await tryLoadSupabaseOverviewData(monthKey);
        if (
          overview.ok &&
          overview.config.monthlySpendingLimitGbp > 0 &&
          overview.config.autoSuspendedReason === null &&
          snapshot.status === 'ok' &&
          snapshot.actualExpenditureGbp !== null &&
          snapshot.actualExpenditureGbp >= overview.config.monthlySpendingLimitGbp
        ) {
          const nowIso = new Date().toISOString();
          await fetch(`${supa.baseUrl}/rest/v1/sms_quota_config?id=eq.default`, {
            method: 'PATCH',
            headers: supabaseRestHeaders(supa.secretKey),
            body: JSON.stringify({
              auto_suspended_reason: 'spending_limit',
              auto_suspended_at: nowIso,
              updated_at: nowIso,
            }),
          });
          await fetch(`${supa.baseUrl}/rest/v1/sms_server_events`, {
            method: 'POST',
            headers: supabaseRestHeaders(supa.secretKey),
            body: JSON.stringify({
              id: `evt_${crypto.randomBytes(8).toString('hex')}`,
              event_type: 'MOBILE_AUTH_AUTO_SUSPENDED',
              actor_email: 'system@geosmart',
              previous_value: 'active',
              new_value: 'suspended (spending_limit)',
              reason: `Automatic suspension after billing sync: expenditure (£${snapshot.actualExpenditureGbp.toFixed(2)}) reached limit (£${overview.config.monthlySpendingLimitGbp.toFixed(2)}).`,
              acknowledged_by_admin: false,
              created_at: nowIso,
            }),
          });
        }
        return snapshot;
      }
    } catch {
      // Fall through in dev
    }
  }

  if (!isProductionEnv()) {
    await withLocalMutex(() => {
      const state = readLocalState();
      state.billingSnapshots[monthKey] = snapshot;
      if (
        state.config.monthlySpendingLimitGbp > 0 &&
        state.config.autoSuspendedReason === null &&
        snapshot.status === 'ok' &&
        snapshot.actualExpenditureGbp !== null &&
        snapshot.actualExpenditureGbp >= state.config.monthlySpendingLimitGbp
      ) {
        const nowIso = new Date().toISOString();
        state.config.autoSuspendedReason = 'spending_limit';
        state.config.autoSuspendedAt = nowIso;
        state.config.updatedAt = nowIso;
        state.events.unshift({
          id: `evt_${crypto.randomBytes(8).toString('hex')}`,
          eventType: 'MOBILE_AUTH_AUTO_SUSPENDED',
          actorEmail: 'system@geosmart',
          previousValue: 'active',
          newValue: 'suspended (spending_limit)',
          reason: `Automatic suspension after billing sync: expenditure (£${snapshot.actualExpenditureGbp.toFixed(2)}) reached limit (£${state.config.monthlySpendingLimitGbp.toFixed(2)}).`,
          acknowledgedByAdmin: false,
          createdAt: nowIso,
        });
      }
      writeLocalState(state);
    });
  }

  return snapshot;
}

let billingSyncTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Starts periodic background billing sync (every 60 minutes) ONLY when BigQuery billing export is configured.
 */
export function startPeriodicCloudBillingSync(): void {
  if (billingSyncTimer) return;
  if (!getBigQueryBillingConfig()) return;
  void syncAndStoreCloudBilling().catch((err) => {
    console.warn('[GeoSmart Billing Sync] Initial sync warning:', err?.message || err);
  });
  billingSyncTimer = setInterval(() => {
    void syncAndStoreCloudBilling().catch((err) => {
      console.warn('[GeoSmart Billing Sync] Periodic sync warning:', err?.message || err);
    });
  }, 60 * 60 * 1000);
  if (typeof billingSyncTimer.unref === 'function') {
    billingSyncTimer.unref();
  }
}
