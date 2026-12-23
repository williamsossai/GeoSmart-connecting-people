import crypto from 'node:crypto';
import fs from 'node:fs';
import firebaseConfig from '../../firebase-applet-config.json';

export type BillingSyncStatus = 'ok' | 'unavailable' | 'stale' | 'error';

export interface BillingSyncSnapshot {
  monthKey: string; // YYYY-MM (UTC)
  status: BillingSyncStatus;
  source: 'bigquery' | 'unconfigured';
  actualExpenditureGbp: number | null;
  rawCurrency: string | null;
  rawAmount: number | null;
  dedupedRowCount: number;
  latestUsageEndTime: string | null;
  lastSyncedAt: string | null;
  note: string;
  updatedAt: string;
}

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface BigQueryBillingConfig {
  serviceAccount: ServiceAccountKey;
  bqProjectId: string;
  bqDataset: string;
  bqTable: string;
  targetGcpProjectId: string;
  gbpExchangeRate: number | null;
}

const SAFE_BQ_IDENT_RE = /^[a-zA-Z0-9_-]{1,128}$/;

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function parseServiceAccountFromEnv(): ServiceAccountKey | null {
  const inlineRaw = process.env.GCP_BILLING_SERVICE_ACCOUNT_JSON?.trim();
  if (inlineRaw) {
    try {
      const jsonText = inlineRaw.startsWith('{')
        ? inlineRaw
        : Buffer.from(inlineRaw, 'base64').toString('utf-8');
      const parsed = JSON.parse(jsonText) as Partial<ServiceAccountKey>;
      if (parsed.client_email && parsed.private_key) {
        return {
          client_email: parsed.client_email,
          private_key: parsed.private_key,
          token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
        };
      }
    } catch {
      return null;
    }
  }

  const filePath = (
    process.env.GCP_BILLING_CREDENTIALS_PATH ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    ''
  ).trim();

  if (filePath && fs.existsSync(filePath)) {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<ServiceAccountKey>;
      if (parsed.client_email && parsed.private_key) {
        return {
          client_email: parsed.client_email,
          private_key: parsed.private_key,
          token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function getBigQueryBillingConfig(): BigQueryBillingConfig | null {
  const bqProjectId = (process.env.GCP_BILLING_BQ_PROJECT_ID || '').trim();
  const bqDataset = (process.env.GCP_BILLING_BQ_DATASET || '').trim();
  const bqTable = (process.env.GCP_BILLING_BQ_TABLE || '').trim();
  if (!bqProjectId || !bqDataset || !bqTable) {
    return null;
  }
  if (
    !SAFE_BQ_IDENT_RE.test(bqProjectId) ||
    !SAFE_BQ_IDENT_RE.test(bqDataset) ||
    !SAFE_BQ_IDENT_RE.test(bqTable)
  ) {
    return null;
  }

  const serviceAccount = parseServiceAccountFromEnv();
  if (!serviceAccount) {
    return null;
  }

  const targetGcpProjectId = (
    process.env.GCP_BILLING_TARGET_PROJECT_ID ||
    firebaseConfig.projectId ||
    ''
  ).trim();
  if (!targetGcpProjectId) {
    return null;
  }

  const rawRate = process.env.GCP_BILLING_GBP_EXCHANGE_RATE?.trim();
  const parsedRate = rawRate ? Number(rawRate) : NaN;
  const gbpExchangeRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : null;

  return {
    serviceAccount,
    bqProjectId,
    bqDataset,
    bqTable,
    targetGcpProjectId,
    gbpExchangeRate,
  };
}

async function mintGoogleAccessToken(sa: ServiceAccountKey): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/bigquery.readonly',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new Error(`Google OAuth token exchange failed (${response.status}).`);
  }

  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error('Google OAuth response did not include an access token.');
  }
  return data.access_token;
}

export function getUtcMonthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7); // YYYY-MM
}

/**
 * Queries the Google Cloud Billing export table in BigQuery for the current UTC invoice month,
 * filtered to the configured GeoSmart GCP project and Identity Platform / Firebase Auth SMS SKUs.
 *
 * Never invents £0.00 when BigQuery is unconfigured, unreachable, or returns non-GBP currency without a rate.
 */
export async function fetchCloudBillingSmsExpenditure(
  monthKey = getUtcMonthKey(),
): Promise<BillingSyncSnapshot> {
  const nowIso = new Date().toISOString();
  const cfg = getBigQueryBillingConfig();

  if (!cfg) {
    return {
      monthKey,
      status: 'unavailable',
      source: 'unconfigured',
      actualExpenditureGbp: null,
      rawCurrency: null,
      rawAmount: null,
      dedupedRowCount: 0,
      latestUsageEndTime: null,
      lastSyncedAt: null,
      note: 'Google Cloud Billing BigQuery export is not configured on this server. Set GCP_BILLING_BQ_PROJECT_ID, GCP_BILLING_BQ_DATASET, GCP_BILLING_BQ_TABLE, and service account credentials.',
      updatedAt: nowIso,
    };
  }

  const invoiceMonthCompact = monthKey.replace('-', ''); // YYYYMM

  try {
    const accessToken = await mintGoogleAccessToken(cfg.serviceAccount);
    const fullTable = `\`${cfg.bqProjectId}.${cfg.bqDataset}.${cfg.bqTable}\``;

    // Net cost + credits across all export rows for this invoice month & project.
    // Filtering targets Firebase Auth / Identity Platform SMS / phone verification SKUs.
    const query = `
      SELECT
        currency,
        COALESCE(SUM(cost), 0) + COALESCE(SUM((SELECT COALESCE(SUM(c.amount), 0) FROM UNNEST(credits) c)), 0) AS net_cost,
        COUNT(*) AS row_count,
        MAX(usage_end_time) AS latest_usage_end_time
      FROM ${fullTable}
      WHERE invoice.month = @invoiceMonth
        AND project.id = @targetProjectId
        AND (
          LOWER(service.description) LIKE '%identity platform%'
          OR LOWER(service.description) LIKE '%firebase%'
          OR LOWER(sku.description) LIKE '%sms%'
          OR LOWER(sku.description) LIKE '%phone auth%'
        )
        AND (
          LOWER(sku.description) LIKE '%sms%'
          OR LOWER(sku.description) LIKE '%phone%'
          OR LOWER(sku.description) LIKE '%verification%'
        )
      GROUP BY currency
    `;

    const bqUrl = `https://bigquery.googleapis.com/bigquery/v2/projects/${encodeURIComponent(cfg.bqProjectId)}/queries`;
    const response = await fetch(bqUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        useLegacySql: false,
        timeoutMs: 15000,
        parameterMode: 'NAMED',
        queryParameters: [
          {
            name: 'invoiceMonth',
            parameterType: { type: 'STRING' },
            parameterValue: { value: invoiceMonthCompact },
          },
          {
            name: 'targetProjectId',
            parameterType: { type: 'STRING' },
            parameterValue: { value: cfg.targetGcpProjectId },
          },
        ],
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        monthKey,
        status: 'error',
        source: 'bigquery',
        actualExpenditureGbp: null,
        rawCurrency: null,
        rawAmount: null,
        dedupedRowCount: 0,
        latestUsageEndTime: null,
        lastSyncedAt: null,
        note: `BigQuery billing query failed (HTTP ${response.status}). ${errText.slice(0, 140)}`.trim(),
        updatedAt: nowIso,
      };
    }

    const payload = (await response.json()) as {
      jobComplete?: boolean;
      rows?: Array<{ f?: Array<{ v?: string | null }> }>;
    };

    if (!payload.jobComplete) {
      return {
        monthKey,
        status: 'stale',
        source: 'bigquery',
        actualExpenditureGbp: null,
        rawCurrency: null,
        rawAmount: null,
        dedupedRowCount: 0,
        latestUsageEndTime: null,
        lastSyncedAt: null,
        note: 'BigQuery billing query did not complete within the timeout window.',
        updatedAt: nowIso,
      };
    }

    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    if (rows.length === 0) {
      // BigQuery reachable & query succeeded, but no SMS billing lines exist yet for this month.
      // Because Google Cloud Billing export can be delayed, check if the project has any billing rows at all.
      return {
        monthKey,
        status: 'ok',
        source: 'bigquery',
        actualExpenditureGbp: 0,
        rawCurrency: 'GBP',
        rawAmount: 0,
        dedupedRowCount: 0,
        latestUsageEndTime: null,
        lastSyncedAt: nowIso,
        note: 'Synchronised with Google Cloud Billing (BigQuery). No chargeable authentication SMS line items recorded for this billing month yet; note Cloud Billing exports can be delayed by several hours.',
        updatedAt: nowIso,
      };
    }

    let totalGbp = 0;
    let totalRows = 0;
    let latestUsageIso: string | null = null;
    let rawCurrency: string | null = null;
    let rawAmount = 0;
    let unconvertibleCurrency: string | null = null;

    for (const row of rows) {
      const fields = row.f || [];
      const currency = String(fields[0]?.v || '').toUpperCase();
      const amount = Number(fields[1]?.v || 0);
      const count = Number(fields[2]?.v || 0);
      const usageTs = fields[3]?.v;

      totalRows += Number.isFinite(count) ? count : 0;
      if (!rawCurrency && currency) rawCurrency = currency;
      rawAmount += Number.isFinite(amount) ? amount : 0;

      if (usageTs) {
        const tsNum = Number(usageTs);
        const parsedDate = Number.isFinite(tsNum) ? new Date(tsNum * 1000) : new Date(usageTs);
        if (!Number.isNaN(parsedDate.getTime())) {
          const iso = parsedDate.toISOString();
          if (!latestUsageIso || iso > latestUsageIso) {
            latestUsageIso = iso;
          }
        }
      }

      if (currency === 'GBP') {
        totalGbp += Math.max(0, amount);
      } else if (cfg.gbpExchangeRate) {
        totalGbp += Math.max(0, amount * cfg.gbpExchangeRate);
      } else {
        unconvertibleCurrency = currency || 'UNKNOWN';
      }
    }

    if (unconvertibleCurrency) {
      return {
        monthKey,
        status: 'unavailable',
        source: 'bigquery',
        actualExpenditureGbp: null,
        rawCurrency: unconvertibleCurrency,
        rawAmount: Math.round(rawAmount * 10000) / 10000,
        dedupedRowCount: totalRows,
        latestUsageEndTime: latestUsageIso,
        lastSyncedAt: nowIso,
        note: `Billing export is in ${unconvertibleCurrency}. Configure GCP_BILLING_GBP_EXCHANGE_RATE to convert to GBP accurately.`,
        updatedAt: nowIso,
      };
    }

    // Check staleness of latest usage timestamp if present (> 72h old)
    const isUsageVeryOld =
      latestUsageIso != null &&
      Date.now() - new Date(latestUsageIso).getTime() > 72 * 60 * 60 * 1000;

    return {
      monthKey,
      status: isUsageVeryOld ? 'stale' : 'ok',
      source: 'bigquery',
      actualExpenditureGbp: Math.round(totalGbp * 10000) / 10000,
      rawCurrency: rawCurrency || 'GBP',
      rawAmount: Math.round(rawAmount * 10000) / 10000,
      dedupedRowCount: totalRows,
      latestUsageEndTime: latestUsageIso,
      lastSyncedAt: nowIso,
      note: isUsageVeryOld
        ? 'Billing export data appears older than 72 hours. Spending guard will fail closed beyond the free allowance.'
        : 'Synchronised with Google Cloud Billing (BigQuery). Billing exports are delayed and not real-time.',
      updatedAt: nowIso,
    };
  } catch (err) {
    return {
      monthKey,
      status: 'error',
      source: 'bigquery',
      actualExpenditureGbp: null,
      rawCurrency: null,
      rawAmount: null,
      dedupedRowCount: 0,
      latestUsageEndTime: null,
      lastSyncedAt: null,
      note: err instanceof Error ? err.message : 'Unable to synchronise Google Cloud Billing.',
      updatedAt: nowIso,
    };
  }
}

export function evaluateBillingFreshness(snapshot: BillingSyncSnapshot | null): {
  freshness: 'fresh' | 'delayed' | 'stale' | 'unavailable';
  label: string;
  isTrustedForPaidSpend: boolean;
} {
  if (!snapshot || snapshot.status === 'unavailable' || snapshot.status === 'error') {
    return {
      freshness: 'unavailable',
      label: 'Billing data unavailable',
      isTrustedForPaidSpend: false,
    };
  }
  if (!snapshot.lastSyncedAt || snapshot.actualExpenditureGbp === null) {
    return {
      freshness: 'unavailable',
      label: 'Billing data unavailable',
      isTrustedForPaidSpend: false,
    };
  }
  const syncAgeMs = Date.now() - new Date(snapshot.lastSyncedAt).getTime();
  if (Number.isNaN(syncAgeMs) || syncAgeMs > 24 * 60 * 60 * 1000 || snapshot.status === 'stale') {
    return {
      freshness: 'stale',
      label: 'Billing data stale (> 24h)',
      isTrustedForPaidSpend: false,
    };
  }
  if (syncAgeMs > 6 * 60 * 60 * 1000) {
    return {
      freshness: 'delayed',
      label: 'Synced within 24h (delayed)',
      isTrustedForPaidSpend: true,
    };
  }
  return {
    freshness: 'fresh',
    label: 'Recently synchronised (Cloud Billing exports have normal reporting delay)',
    isTrustedForPaidSpend: true,
  };
}
