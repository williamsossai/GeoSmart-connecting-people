import express from 'express';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { createServer as createViteServer } from 'vite';
import { CountryStateCity } from '@tansuasici/country-state-city';

// Local development secrets live in .env.local; deployment-provided values
// remain authoritative because dotenv does not override existing variables.
dotenv.config({ path: '.env.local' });
dotenv.config();
import firebaseConfig from './firebase-applet-config.json';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  ALLOWED_EVIDENCE_MIME_TYPES,
  ALLOWED_STORY_AUDIO_MIME_TYPES,
  ALLOWED_STORY_PHOTO_MIME_TYPES,
  deleteAllUserStoryObjects,
  deleteFamilyStoryObject,
  fetchFamilyStoryObject,
  getFamilyStoryStorageStatus,
  STORY_MIME_TYPES,
  uploadFamilyStoryObject,
} from './src/lib/family-story-storage.ts';
import {
  ALLOWED_AVATAR_MIME_TYPES,
  MAX_GROUP_PHOTO_BYTES,
  MAX_MESSAGE_PHOTO_BYTES,
  deleteProfileAvatar,
  detectImageMimeFromMagic,
  readMessageMedia,
  readProfileAvatar,
  saveMessageMedia,
  saveProfileAvatar,
} from './src/lib/avatar-storage.ts';
import { sendWelcomeEmailForVerifiedUser } from './src/lib/welcome-email.ts';
import {
  finalizeSmsReservation,
  getMobileAuthPublicStatus,
  getSmsAdminOverview,
  reserveSmsQuota,
  startPeriodicCloudBillingSync,
  syncAndStoreCloudBilling,
  updateSmsQuotaConfig,
  type DailySmsLimitOption,
} from './src/lib/sms-quota-store.ts';

function resolveListenPort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex >= 0 && process.argv[portArgIndex + 1]) {
    const cliPort = Number(process.argv[portArgIndex + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0 && cliPort < 65536) {
      return cliPort;
    }
  }
  const envPort = Number(process.env.DEFAULT_APP_PORT || process.env.PORT || 3000);
  return Number.isInteger(envPort) && envPort > 0 && envPort < 65536 ? envPort : 3000;
}

const app = express();
const PORT = resolveListenPort();
const startTime = Date.now();

app.use(express.json({ limit: '32kb' }));

type RateLimitBucket = { count: number; resetAt: number };
const rateLimitBuckets = new Map<string, RateLimitBucket>();
function createIpRateLimit(limit: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = `${req.socket.remoteAddress || 'unknown'}:${req.path}`;
    let bucket = rateLimitBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateLimitBuckets.set(key, bucket);
    }
    if (rateLimitBuckets.size > 5000) {
      for (const [bucketKey, value] of rateLimitBuckets) {
        if (value.resetAt <= now) rateLimitBuckets.delete(bucketKey);
      }
    }
    bucket.count += 1;
    if (bucket.count > limit) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      return res.status(429).json({ error: 'Too many attempts. Please wait and try again.' });
    }
    next();
  };
}
const welcomeEmailRateLimit = createIpRateLimit(20, 15 * 60 * 1000);

// Public health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
    timestamp: new Date().toISOString(),
  });
});

// --- Location Lookups ---

// Standard country > region > populated-place selectors for family origins.
app.get('/api/locations/countries', (_req, res) => {
  try {
    const countries = CountryStateCity.getAllCountries();
    if (!Array.isArray(countries)) throw new Error('Country data is not available');
    res.json(countries
      .map(({ id, iso2, name }) => ({ id, code: iso2, name }))
      .sort((a, b) => a.name.localeCompare(b.name)));
  } catch (error) {
    console.error('Error in GET /api/locations/countries:', error);
    res.status(500).json({ error: 'Failed to load countries' });
  }
});

app.get('/api/locations/regions', (req, res) => {
  const countryCode = String(req.query.countryCode || '').trim().toUpperCase();
  if (!countryCode) return res.status(400).json({ error: 'Country code is required' });
  try {
    const regions = CountryStateCity.getStatesByCountryCode(countryCode);
    if (!Array.isArray(regions)) throw new Error('Region data is not available');
    res.json(regions
      .map(({ id, stateCode, name }) => ({ id, code: stateCode, name }))
      .sort((a, b) => a.name.localeCompare(b.name)));
  } catch (error) {
    console.error('Error in GET /api/locations/regions:', error);
    res.status(500).json({ error: 'Failed to load regions' });
  }
});

app.get('/api/locations/districts', (req, res) => {
  const countryCode = String(req.query.countryCode || '').trim().toUpperCase();
  const regionId = req.query.regionId ? Number.parseInt(String(req.query.regionId), 10) : null;
  if (!countryCode || (req.query.regionId && !Number.isInteger(regionId))) {
    return res.status(400).json({ error: 'A valid country and region are required' });
  }
  try {
    const rawDistricts = regionId
      ? CountryStateCity.getDistrictsByStateId(regionId)
      : CountryStateCity.getDistrictsByCountryCode(countryCode);
    const districts = Array.isArray(rawDistricts) ? rawDistricts : [];
    res.json(districts
      .filter((district) => district.countryCode.toUpperCase() === countryCode)
      .map(({ id, name, stateName, stateId }) => ({ id, name, stateName, regionId: stateId }))
      .sort((a, b) => a.name.localeCompare(b.name)));
  } catch (error) {
    console.error('Error in GET /api/locations/districts:', error);
    res.status(500).json({ error: 'Failed to load districts' });
  }
});

app.get('/api/locations/places', (req, res) => {
  const countryCode = String(req.query.countryCode || '').trim().toUpperCase();
  const regionId = req.query.regionId ? Number.parseInt(String(req.query.regionId), 10) : null;
  if (!countryCode || (req.query.regionId && !Number.isInteger(regionId))) {
    return res.status(400).json({ error: 'A valid country and region are required' });
  }
  try {
    const country = CountryStateCity.getCountryByIso2(countryCode);
    if (!country) return res.status(404).json({ error: 'Country not found' });
    if (regionId) {
      const region = CountryStateCity.getStateById(regionId);
      if (!region || region.countryCode !== countryCode) {
        return res.status(400).json({ error: 'Region does not belong to the selected country' });
      }
    }
    const places = regionId
      ? CountryStateCity.getCitiesByStateId(regionId)
      : CountryStateCity.getCitiesByCountryId(country.id);
    if (!Array.isArray(places)) throw new Error('Place data is not available');
    res.json(places
      .map(({ id, name, stateName, stateCode }) => ({
        id,
        name,
        country: country.name,
        countryCode: country.iso2,
        stateRegion: stateName || null,
        stateCode: stateCode || null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)));
  } catch (error) {
    console.error('Error in GET /api/locations/places:', error);
    res.status(500).json({ error: 'Failed to load places' });
  }
});

// Coarse community/ward-level centroid lookup (strictly rounded to 1 decimal place).
app.get('/api/locations/centroid', (req, res) => {
  const countryQuery = String(req.query.country || '').trim().toLowerCase();
  const regionQuery = String(req.query.region || '').trim().toLowerCase();
  const districtQuery = String(req.query.district || '').trim().toLowerCase();
  const placeQuery = String(req.query.place || '').trim().toLowerCase();
  if (!countryQuery) {
    return res.status(400).json({ error: 'Country is required for coarse centroid lookup' });
  }
  const round1 = (raw: unknown, min: number, max: number): number | null => {
    const num = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''));
    if (!Number.isFinite(num)) return null;
    const clamped = Math.max(min, Math.min(max, num));
    return Math.round(clamped * 10) / 10;
  };
  try {
    const countries = CountryStateCity.getAllCountries() as any[];
    const country = countries.find(
      (c) =>
        String(c?.name || '').toLowerCase() === countryQuery ||
        String(c?.iso2 || '').toLowerCase() === countryQuery,
    );
    if (!country) {
      return res.status(404).json({ error: 'Country centroid not found' });
    }
    let lat = round1(country.latitude, -85, 85);
    let lng = round1(country.longitude, -180, 180);
    let matchedLevel: 'country' | 'region' | 'place' = 'country';

    const states = (CountryStateCity.getStatesByCountryCode(country.iso2) || []) as any[];
    const matchedState = regionQuery
      ? states.find(
          (s) =>
            String(s?.name || '').toLowerCase() === regionQuery ||
            String(s?.name || '').toLowerCase().includes(regionQuery) ||
            regionQuery.includes(String(s?.name || '').toLowerCase()),
        )
      : undefined;

    if (matchedState) {
      const sLat = round1(matchedState.latitude, -85, 85);
      const sLng = round1(matchedState.longitude, -180, 180);
      if (sLat !== null && sLng !== null) {
        lat = sLat;
        lng = sLng;
        matchedLevel = 'region';
      }
    }

    const cities = (matchedState
      ? CountryStateCity.getCitiesByStateId(matchedState.id)
      : CountryStateCity.getCitiesByCountryId(country.id)) as any[];
    const needle = placeQuery || districtQuery;
    if (needle && Array.isArray(cities)) {
      const matchedCity =
        cities.find((c) => String(c?.name || '').toLowerCase() === needle) ||
        cities.find((c) => String(c?.name || '').toLowerCase().includes(needle)) ||
        (districtQuery && districtQuery !== needle
          ? cities.find((c) => String(c?.name || '').toLowerCase().includes(districtQuery))
          : undefined);
      if (matchedCity) {
        const cLat = round1(matchedCity.latitude, -85, 85);
        const cLng = round1(matchedCity.longitude, -180, 180);
        if (cLat !== null && cLng !== null) {
          lat = cLat;
          lng = cLng;
          matchedLevel = 'place';
        }
      }
    }

    if (lat === null || lng === null) {
      return res.status(404).json({ error: 'Centroid coordinates unavailable' });
    }
    res.json({ lat, lng, precision: 'coarse_area', matchedLevel });
  } catch (error) {
    console.error('Error in GET /api/locations/centroid:', error);
    res.status(500).json({ error: 'Failed to resolve coarse centroid' });
  }
});



const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_STORAGE_PATH_RE = /^[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_STORY_MIME_TYPES = new Set(STORY_MIME_TYPES);

interface FirebaseAuthRequest extends express.Request {
  firebaseUid?: string;
  firebaseToken?: string;
  firebaseEmail?: string;
  firebaseEmailVerified?: boolean;
  firebasePhoneNumber?: string;
  firebaseName?: string;
}

const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'alphaonesolutionsltd@gmail.com';
const mobileStatusRateLimit = createIpRateLimit(60, 60_000);
const mobileReserveRateLimit = createIpRateLimit(15, 15 * 60_000);
const mobileFinalizeRateLimit = createIpRateLimit(30, 15 * 60_000);

function resolveClientIp(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function drainAndRespondJson(
  req: express.Request,
  res: express.Response,
  status: number,
  body: Record<string, unknown>,
) {
  if (!req.readableEnded) {
    req.on('error', () => {});
    req.resume();
  }
  return res.status(status).json(body);
}

async function requireFirebaseVerifiedAuth(
  req: FirebaseAuthRequest,
  res: express.Response,
  next: express.NextFunction,
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return drainAndRespondJson(req, res, 401, { error: 'Authentication required.' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return drainAndRespondJson(req, res, 401, { error: 'Authentication token is missing.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const hasVerifiedEmail = typeof decoded.email === 'string' && decoded.email.length > 0 && decoded.email_verified === true;
    const hasVerifiedPhone = typeof decoded.phone_number === 'string' && decoded.phone_number.length > 0;
    if ((!hasVerifiedEmail && !hasVerifiedPhone) || !SAFE_DOC_ID_RE.test(decoded.uid)) {
      return drainAndRespondJson(req, res, 403, { error: 'A verified email address or mobile number is required.' });
    }
    req.firebaseUid = decoded.uid;
    req.firebaseToken = token;
    req.firebaseEmail = typeof decoded.email === 'string' ? decoded.email : undefined;
    req.firebaseEmailVerified = hasVerifiedEmail;
    req.firebasePhoneNumber = hasVerifiedPhone ? decoded.phone_number : undefined;
    req.firebaseName = typeof decoded.name === 'string' ? decoded.name : undefined;
    return next();
  } catch (error) {
    console.error('Firebase token verification error:', error);
    return drainAndRespondJson(req, res, 401, { error: 'Your session expired. Sign in again and retry.' });
  }
}

async function requireFirebaseVerifiedAdmin(
  req: FirebaseAuthRequest,
  res: express.Response,
  next: express.NextFunction,
) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return drainAndRespondJson(req, res, 401, { error: 'Administrator authentication required.' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return drainAndRespondJson(req, res, 401, { error: 'Authentication token is missing.' });
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    // Security rule: Platform administrator privileges are strictly restricted to verified email accounts.
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    if (!email || decoded.email_verified !== true || !SAFE_DOC_ID_RE.test(decoded.uid)) {
      return drainAndRespondJson(req, res, 403, {
        error: 'Platform administrator access requires a verified email account.',
      });
    }
    let isAdmin = email === BOOTSTRAP_SUPER_ADMIN_EMAIL;
    if (!isAdmin) {
      const adminDoc = await fetchFirestoreDocAsCaller(`admins/${decoded.uid}`, token);
      isAdmin = adminDoc.status === 200 && adminDoc.doc !== null;
    }
    if (!isAdmin) {
      return drainAndRespondJson(req, res, 403, {
        error: 'Authorised platform administrator privileges are required.',
      });
    }
    req.firebaseUid = decoded.uid;
    req.firebaseToken = token;
    req.firebaseEmail = email;
    req.firebaseEmailVerified = true;
    req.firebaseName = typeof decoded.name === 'string' ? decoded.name : undefined;
    return next();
  } catch (error) {
    console.error('Admin token verification error:', error);
    return drainAndRespondJson(req, res, 401, { error: 'Your administrator session expired. Sign in again.' });
  }
}

// --- Mobile Authentication SMS Quota & Spending Protection Endpoints ---
app.get('/api/auth/mobile/status', mobileStatusRateLimit, async (_req, res) => {
  try {
    const status = await getMobileAuthPublicStatus();
    return res.json(status);
  } catch (error) {
    console.error('Error in GET /api/auth/mobile/status:', error);
    return res.status(503).json({
      enabled: false,
      available: false,
      reasonCode: 'STORAGE_UNAVAILABLE',
      message: 'Mobile verification is temporarily unavailable. Please sign in with Google or email.',
      nextResetAtUtc: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1)).toISOString(),
      resetSchedule: 'midnight_utc',
    });
  }
});

app.post('/api/auth/mobile/reserve', mobileReserveRateLimit, async (req, res) => {
  try {
    const body = req.body ?? {};
    const phoneE164 = typeof body.phoneE164 === 'string' ? body.phoneE164.trim() : '';
    const countryIso = typeof body.countryIso === 'string' ? body.countryIso.trim().toUpperCase() : undefined;
    const purpose = body.purpose === 'link' ? 'link' : 'signin';
    const isTestNumber = body.isTestNumber === true;

    let callerUid: string | null = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const decoded = await adminAuth.verifyIdToken(authHeader.slice('Bearer '.length).trim());
        if (SAFE_DOC_ID_RE.test(decoded.uid)) {
          callerUid = decoded.uid;
        }
      } catch {
        if (purpose === 'link') {
          return res.status(401).json({ allowed: false, code: 'INVALID_SESSION', message: 'Please sign in again before linking a mobile number.' });
        }
      }
    } else if (purpose === 'link') {
      return res.status(401).json({ allowed: false, code: 'INVALID_SESSION', message: 'You must be signed in to link a mobile number.' });
    }

    const result = await reserveSmsQuota({
      phoneE164,
      countryIso,
      purpose,
      clientIp: resolveClientIp(req),
      uid: callerUid,
      isTestNumber,
    });

    if (!result.allowed) {
      const httpStatus =
        result.code === 'INVALID_PHONE'
          ? 400
          : result.code === 'DISABLED_BY_ADMIN'
            ? 403
            : result.code === 'STORAGE_UNAVAILABLE' || result.code === 'BILLING_DATA_UNAVAILABLE'
              ? 503
              : 429;
      return res.status(httpStatus).json(result);
    }

    return res.status(201).json(result);
  } catch (error) {
    console.error('Error in POST /api/auth/mobile/reserve:', error);
    return res.status(503).json({
      allowed: false,
      code: 'STORAGE_UNAVAILABLE',
      message: 'Mobile verification is temporarily unavailable. Please sign in with Google or email.',
    });
  }
});

app.post('/api/auth/mobile/confirm-initiated', mobileFinalizeRateLimit, async (req, res) => {
  try {
    const body = req.body ?? {};
    const reservationId = typeof body.reservationId === 'string' ? body.reservationId : '';
    const reservationToken = typeof body.reservationToken === 'string' ? body.reservationToken : '';
    const result = await finalizeSmsReservation({
      reservationId,
      reservationToken,
      outcome: 'initiated',
    });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (error) {
    console.error('Error in POST /api/auth/mobile/confirm-initiated:', error);
    return res.status(500).json({ ok: false, error: 'Could not confirm SMS initiation.' });
  }
});

app.post('/api/auth/mobile/release', mobileFinalizeRateLimit, async (req, res) => {
  try {
    const body = req.body ?? {};
    const reservationId = typeof body.reservationId === 'string' ? body.reservationId : '';
    const reservationToken = typeof body.reservationToken === 'string' ? body.reservationToken : '';
    const outcome = body.outcome === 'failed' ? 'failed' : 'released';
    const errorCode = typeof body.errorCode === 'string' ? body.errorCode.slice(0, 80) : null;
    const result = await finalizeSmsReservation({
      reservationId,
      reservationToken,
      outcome,
      errorCode,
    });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  } catch (error) {
    console.error('Error in POST /api/auth/mobile/release:', error);
    return res.status(500).json({ ok: false, error: 'Could not release SMS reservation.' });
  }
});

// --- Super Admin Mobile Authentication & Billing Controls (Verified Email Admins Only) ---
app.get('/api/admin/mobile-auth/overview', requireFirebaseVerifiedAdmin, async (_req: FirebaseAuthRequest, res) => {
  try {
    const overview = await getSmsAdminOverview();
    return res.json(overview);
  } catch (error) {
    console.error('Error in GET /api/admin/mobile-auth/overview:', error);
    return res.status(500).json({ error: 'Could not load mobile authentication overview.' });
  }
});

app.patch('/api/admin/mobile-auth/config', requireFirebaseVerifiedAdmin, async (req: FirebaseAuthRequest, res) => {
  try {
    const body = req.body ?? {};
    const result = await updateSmsQuotaConfig({
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      dailyLimitMode: typeof body.dailyLimitMode === 'string' ? (body.dailyLimitMode as DailySmsLimitOption) : undefined,
      confirmUnlimitedWarning: body.confirmUnlimitedWarning === true,
      monthlySpendingLimitGbp:
        typeof body.monthlySpendingLimitGbp === 'number' ? body.monthlySpendingLimitGbp : undefined,
      clearAutoSuspension: body.clearAutoSuspension === true,
      reason: typeof body.reason === 'string' ? body.reason : '',
      adminUid: req.firebaseUid!,
      adminEmail: req.firebaseEmail!,
    });
    const overview = await getSmsAdminOverview();
    return res.json({ change: result, overview });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not update Mobile Authentication settings.';
    return res.status(400).json({ error: message });
  }
});

app.post('/api/admin/mobile-auth/billing/sync', requireFirebaseVerifiedAdmin, async (_req: FirebaseAuthRequest, res) => {
  try {
    const snapshot = await syncAndStoreCloudBilling();
    const overview = await getSmsAdminOverview();
    return res.json({ snapshot, overview });
  } catch (error) {
    console.error('Error in POST /api/admin/mobile-auth/billing/sync:', error);
    return res.status(500).json({ error: 'Could not synchronise Google Cloud Billing right now.' });
  }
});

app.post(
  '/api/auth/welcome-email',
  welcomeEmailRateLimit,
  requireFirebaseVerifiedAuth,
  async (req: FirebaseAuthRequest, res) => {
    try {
      if (!req.firebaseEmail || !req.firebaseEmailVerified) {
        return res.json({ status: 'skipped', reason: 'no_verified_email' });
      }
      const result = await sendWelcomeEmailForVerifiedUser({
        uid: req.firebaseUid!,
        email: req.firebaseEmail,
        tokenDisplayName: req.firebaseName,
        idToken: req.firebaseToken!,
      });
      if (result.status === 'failed') {
        return res.status(502).json(result);
      }
      return res.json(result);
    } catch (error) {
      console.error('Error in POST /api/auth/welcome-email:', error);
      return res.status(500).json({
        status: 'failed',
        retryable: true,
        error: 'Could not process welcome email right now.',
      });
    }
  },
);

type FirestoreRestDoc = {
  fields?: {
    ownerUid?: { stringValue?: string };
    authorUid?: { stringValue?: string };
    branchOwnerUid?: { stringValue?: string };
    mediaType?: { stringValue?: string };
    postType?: { stringValue?: string };
    storagePath?: { stringValue?: string };
    visibility?: { stringValue?: string };
    audience?: { stringValue?: string };
    bio?: { stringValue?: string };
    contentType?: { stringValue?: string };
    avatarUrl?: { stringValue?: string };
    status?: { stringValue?: string };
    stewardRequestsEnabled?: { booleanValue?: boolean };
    fieldVisibility?: {
      mapValue?: {
        fields?: {
          photo?: { stringValue?: string };
        };
      };
    };
  };
};

async function fetchFirestoreDocAsCaller(
  docPath: string,
  idToken: string,
): Promise<{ status: number; doc: FirestoreRestDoc | null }> {
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(databaseId)}/documents/${docPath}`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!response.ok) {
    return { status: response.status, doc: null };
  }
  const data = (await response.json()) as FirestoreRestDoc;
  return { status: response.status, doc: data };
}

app.post(
  '/api/profile/avatar',
  requireFirebaseVerifiedAuth,
  express.raw({ type: ['image/*', 'application/octet-stream'], limit: '1mb' }),
  async (req: FirebaseAuthRequest, res) => {
    try {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'Choose an image file to upload.' });
      }
      if (req.body.length > 512 * 1024) {
        return res.status(400).json({ error: 'Profile image must be 512 KB or smaller.' });
      }
      const detectedMime = detectImageMimeFromMagic(req.body);
      const headerMime = String(req.header('content-type') || '').split(';')[0].trim().toLowerCase();
      if (
        !detectedMime ||
        (!ALLOWED_AVATAR_MIME_TYPES.has(headerMime) && headerMime !== '' && headerMime !== 'application/octet-stream') ||
        (ALLOWED_AVATAR_MIME_TYPES.has(headerMime) && detectedMime !== headerMime)
      ) {
        return res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP image.' });
      }

      const uid = req.firebaseUid!;
      await saveProfileAvatar(uid, detectedMime, req.body);
      return res.status(201).json({
        avatarUrl: `/api/profile/avatar/${encodeURIComponent(uid)}?v=${Date.now()}`,
      });
    } catch (error) {
      console.error('Error in POST /api/profile/avatar:', error);
      return res.status(500).json({ error: 'Could not save your profile photo right now.' });
    }
  },
);

app.get('/api/profile/avatar/:uid', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const targetUid = String(req.params.uid || '').trim();
    if (!SAFE_DOC_ID_RE.test(targetUid)) {
      return res.status(400).json({ error: 'Invalid user identifier.' });
    }

    const callerUid = req.firebaseUid!;
    if (callerUid !== targetUid) {
      const expectedPrefix = `/api/profile/avatar/${encodeURIComponent(targetUid)}`;
      const matchesTargetAvatar = (url: string) =>
        Boolean(url && (url === expectedPrefix || url.startsWith(`${expectedPrefix}?`)));

      // 1. Check 4-tier backend-enforced photo section (Only me / Family / Family and connections / Everyone)
      const photoSecResult = await fetchFirestoreDocAsCaller(
        `profileSections/${targetUid}/sections/photo`,
        req.firebaseToken!,
      );
      const photoSecAudience = photoSecResult.doc?.fields?.audience?.stringValue?.trim();
      const photoSecUrl =
        photoSecResult.doc?.fields?.bio?.stringValue?.trim() ||
        photoSecResult.doc?.fields?.avatarUrl?.stringValue?.trim() ||
        '';
      const allowedViaPhotoSection = Boolean(
        photoSecResult.doc &&
          photoSecAudience &&
          photoSecAudience !== 'only_me' &&
          matchesTargetAvatar(photoSecUrl),
      );

      // 2. Fallback to sharedProfiles/{targetUid} for family & shared-branch kin
      let allowedViaSharedProfile = false;
      if (!allowedViaPhotoSection) {
        const spResult = await fetchFirestoreDocAsCaller(`sharedProfiles/${targetUid}`, req.firebaseToken!);
        const visibility = spResult.doc?.fields?.visibility?.stringValue?.trim();
        const photoVisibility = spResult.doc?.fields?.fieldVisibility?.mapValue?.fields?.photo?.stringValue?.trim();
        const sharedAvatarUrl = spResult.doc?.fields?.avatarUrl?.stringValue?.trim() || '';
        allowedViaSharedProfile = Boolean(
          spResult.doc &&
            (visibility === 'shared' || visibility === 'public') &&
            photoVisibility &&
            photoVisibility !== 'private' &&
            sharedAvatarUrl,
        );
      }

      // 3. Fallback to profileSections/{targetUid} header (populated only when photo is shared with Everyone)
      let allowedViaProfileSections = false;
      if (!allowedViaPhotoSection && !allowedViaSharedProfile) {
        const psResult = await fetchFirestoreDocAsCaller(`profileSections/${targetUid}`, req.firebaseToken!);
        const sectionAvatarUrl = psResult.doc?.fields?.avatarUrl?.stringValue?.trim() || '';
        allowedViaProfileSections = Boolean(psResult.doc && matchesTargetAvatar(sectionAvatarUrl));
      }

      if (!allowedViaPhotoSection && !allowedViaSharedProfile && !allowedViaProfileSections) {
        return res.status(403).json({ error: 'You do not have access to this profile picture.' });
      }
    }

    const avatar = await readProfileAvatar(targetUid);
    if (!avatar) {
      return res.status(404).json({ error: 'Profile picture not found.' });
    }

    res.setHeader('Content-Type', avatar.contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(avatar.bytes);
  } catch (error) {
    console.error('Error in GET /api/profile/avatar/:uid:', error);
    return res.status(500).json({ error: 'Could not load profile picture.' });
  }
});

app.delete('/api/profile/avatar', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    await deleteProfileAvatar(req.firebaseUid!);
    return res.json({ success: true });
  } catch (error) {
    console.error('Error in DELETE /api/profile/avatar:', error);
    return res.status(500).json({ error: 'Could not delete profile picture.' });
  }
});

// --- Private Messaging Media (Participant-Gated Photo Attachments & Group Photos) ---
async function verifyCallerConversationAccess(
  convId: string,
  callerUid: string,
  idToken: string,
  allowPendingGroupPhoto: boolean,
): Promise<boolean> {
  const convRes = await fetchFirestoreDocAsCaller(`conversations/${convId}`, idToken);
  if (convRes.doc) return true;
  // Allow first-message or pre-creation upload when caller is demonstrably authorised for the target ID namespace.
  if (convRes.status !== 404) return false;
  const parts = convId.split('__');
  if (parts.length === 3 && parts[0] === 'dm') {
    return parts[1] === callerUid || parts[2] === callerUid;
  }
  if (parts.length === 2 && parts[0] === 'comm' && SAFE_DOC_ID_RE.test(parts[1])) {
    const memRes = await fetchFirestoreDocAsCaller(`communities/${parts[1]}/memberships/${callerUid}`, idToken);
    return memRes.doc?.fields?.status?.stringValue === 'confirmed';
  }
  if (parts.length === 2 && parts[0] === 'fam' && SAFE_DOC_ID_RE.test(parts[1])) {
    const fgRes = await fetchFirestoreDocAsCaller(`familyGroups/${parts[1]}`, idToken);
    return Boolean(fgRes.doc);
  }
  if (allowPendingGroupPhoto && parts.length === 1 && convId.startsWith('grp_')) {
    return true;
  }
  return false;
}

app.post(
  '/api/messages/media',
  requireFirebaseVerifiedAuth,
  express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }),
  async (req: FirebaseAuthRequest, res) => {
    try {
      const convId = String(req.query.convId || '').trim();
      const purpose = String(req.query.purpose || 'photo').trim();
      if (!SAFE_DOC_ID_RE.test(convId)) {
        return res.status(400).json({ error: 'Invalid conversation identifier.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'Choose an image file to upload.' });
      }
      const isGroupPhoto = purpose === 'group_photo';
      const maxBytes = isGroupPhoto ? MAX_GROUP_PHOTO_BYTES : MAX_MESSAGE_PHOTO_BYTES;
      if (req.body.length > maxBytes) {
        return res.status(400).json({
          error: isGroupPhoto
            ? 'Group photo must be 512 KB or smaller.'
            : 'Photo must be 5 MB or smaller.',
        });
      }
      const detectedMime = detectImageMimeFromMagic(req.body);
      const headerMime = String(req.header('content-type') || '').split(';')[0].trim().toLowerCase();
      if (
        !detectedMime ||
        (!ALLOWED_AVATAR_MIME_TYPES.has(headerMime) && headerMime !== '' && headerMime !== 'application/octet-stream') ||
        (ALLOWED_AVATAR_MIME_TYPES.has(headerMime) && detectedMime !== headerMime)
      ) {
        return res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP image.' });
      }

      const allowed = await verifyCallerConversationAccess(
        convId,
        req.firebaseUid!,
        req.firebaseToken!,
        isGroupPhoto,
      );
      if (!allowed) {
        return res.status(403).json({ error: 'You cannot attach photos to this conversation.' });
      }

      const mediaId = randomUUID().replace(/-/g, '');
      await saveMessageMedia(convId, mediaId, detectedMime, req.body, req.firebaseUid!, maxBytes);
      return res.status(201).json({
        mediaUrl: `/api/messages/${encodeURIComponent(convId)}/media/${encodeURIComponent(mediaId)}`,
      });
    } catch (error) {
      console.error('Error in POST /api/messages/media:', error);
      return res.status(500).json({ error: 'Could not upload your photo right now.' });
    }
  },
);

app.get(
  '/api/messages/:convId/media/:mediaId',
  requireFirebaseVerifiedAuth,
  async (req: FirebaseAuthRequest, res) => {
    try {
      const convId = String(req.params.convId || '').trim();
      const mediaId = String(req.params.mediaId || '').trim();
      if (!SAFE_DOC_ID_RE.test(convId) || !SAFE_DOC_ID_RE.test(mediaId)) {
        return res.status(400).json({ error: 'Invalid media identifier.' });
      }

      const media = await readMessageMedia(convId, mediaId);
      if (!media) {
        return res.status(404).json({ error: 'Photo not found.' });
      }

      const convRes = await fetchFirestoreDocAsCaller(`conversations/${convId}`, req.firebaseToken!);
      const isParticipant = Boolean(convRes.doc);
      const isPendingUploader = !convRes.doc && convRes.status === 404 && media.uploaderUid === req.firebaseUid;
      if (!isParticipant && !isPendingUploader) {
        return res.status(403).json({ error: 'You do not have access to this photo.' });
      }

      res.setHeader('Content-Type', media.contentType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(media.bytes);
    } catch (error) {
      console.error('Error in GET /api/messages/:convId/media/:mediaId:', error);
      return res.status(500).json({ error: 'Could not load photo.' });
    }
  },
);

app.get('/api/family/stories/storage-status', requireFirebaseVerifiedAuth, async (_req: FirebaseAuthRequest, res) => {
  try {
    const status = await getFamilyStoryStorageStatus();
    res.json(status);
  } catch (error) {
    console.error('Error in GET /api/family/stories/storage-status:', error);
    res.json({
      configured: false,
      ready: false,
      message: 'Private media storage status could not be verified right now.',
    });
  }
});

app.post(
  '/api/family/stories/media',
  requireFirebaseVerifiedAuth,
  express.raw({ type: ['audio/*', 'video/*', 'image/*', 'application/octet-stream'], limit: '50mb' }),
  async (req: FirebaseAuthRequest, res) => {
    let storagePath: string | null = null;
    try {
      const storage = await getFamilyStoryStorageStatus();
      if (!storage.ready) {
        return res.status(503).json({ error: storage.message || 'Private media storage is unavailable.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'Choose an audio, video, or photo file to upload.' });
      }
      if (req.body.length > 50 * 1024 * 1024) {
        return res.status(400).json({ error: 'Choose a file smaller than 50 MB.' });
      }
      const rawContentType = String(req.header('content-type') || '').split(';')[0].trim().toLowerCase();
      const detectedPhotoMime = detectImageMimeFromMagic(req.body);
      const contentType =
        (!rawContentType || rawContentType === 'application/octet-stream') && detectedPhotoMime
          ? detectedPhotoMime
          : rawContentType;
      if (!ALLOWED_STORY_MIME_TYPES.has(contentType)) {
        return res.status(400).json({
          error: 'Use a supported JPEG/PNG/WebP photo, MP4/WebM/MP3/OGG/M4A/AAC/WAV voice note, or video file.',
        });
      }

      let mediaType: 'audio' | 'video' | 'photo' = 'video';
      if (ALLOWED_STORY_PHOTO_MIME_TYPES.has(contentType)) {
        if (req.body.length > 15 * 1024 * 1024) {
          return res.status(400).json({ error: 'Photos must be 15 MB or smaller.' });
        }
        if (!detectedPhotoMime || detectedPhotoMime !== contentType) {
          return res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP photo.' });
        }
        mediaType = 'photo';
      } else if (contentType.startsWith('audio/')) {
        mediaType = 'audio';
      }

      const uid = req.firebaseUid!;
      storagePath = `${uid}/${randomUUID()}`;
      if (!SAFE_STORAGE_PATH_RE.test(storagePath)) {
        return res.status(400).json({ error: 'Invalid storage path.' });
      }

      await uploadFamilyStoryObject(storagePath, contentType, req.body);
      res.status(201).json({
        storagePath,
        contentType,
        mediaType,
        fileSize: req.body.length,
      });
    } catch (error) {
      if (storagePath) {
        await deleteFamilyStoryObject(storagePath).catch(() => {});
      }
      console.error('Error in POST /api/family/stories/media:', error);
      res.status(500).json({ error: 'Could not upload this media file. Please try again.' });
    }
  },
);

app.delete('/api/family/stories/media', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const rawPath =
      typeof req.body?.storagePath === 'string'
        ? req.body.storagePath
        : typeof req.query?.storagePath === 'string'
          ? req.query.storagePath
          : '';
    const storagePath = rawPath.trim();
    if (!SAFE_STORAGE_PATH_RE.test(storagePath)) {
      return res.status(400).json({ error: 'A valid storage path is required.' });
    }
    if (!storagePath.startsWith(`${req.firebaseUid}/`)) {
      return res.status(403).json({ error: 'You can only delete your own story media.' });
    }
    await deleteFamilyStoryObject(storagePath);
    res.json({ success: true });
  } catch (error) {
    console.error('Error in DELETE /api/family/stories/media:', error);
    res.status(500).json({ error: 'Could not remove stored media object.' });
  }
});

app.get('/api/family/stories/:storyDocId/media', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const storyDocId = String(req.params.storyDocId || '').trim();
    if (!SAFE_DOC_ID_RE.test(storyDocId)) {
      return res.status(400).json({ error: 'A valid story is required.' });
    }
    const requestedOwnerUid = typeof req.query.ownerUid === 'string' ? req.query.ownerUid.trim() : '';
    if (requestedOwnerUid && !SAFE_DOC_ID_RE.test(requestedOwnerUid)) {
      return res.status(400).json({ error: 'Invalid story owner reference.' });
    }

    const callerUid = req.firebaseUid!;
    const callerToken = req.firebaseToken!;
    const isOwnerRequest = !requestedOwnerUid || requestedOwnerUid === callerUid;
    const docPath = isOwnerRequest
      ? `users/${callerUid}/stories/${storyDocId}`
      : `sharedFamilyStories/${storyDocId}`;

    const firestoreResult = await fetchFirestoreDocAsCaller(docPath, callerToken);
    if (!firestoreResult.doc) {
      const status = firestoreResult.status === 403 ? 403 : 404;
      return res.status(status).json({ error: 'Story not found or you do not have access.' });
    }

    const fields = firestoreResult.doc.fields;
    if (!isOwnerRequest) {
      const docOwner = fields?.ownerUid?.stringValue?.trim();
      const docVis = fields?.visibility?.stringValue?.trim();
      if (docOwner !== requestedOwnerUid || docVis !== 'family') {
        return res.status(403).json({ error: 'You do not have access to this family story.' });
      }
    }

    const storagePath = fields?.storagePath?.stringValue?.trim() || '';
    const expectedOwner = isOwnerRequest ? callerUid : requestedOwnerUid;
    if (!SAFE_STORAGE_PATH_RE.test(storagePath) || !storagePath.startsWith(`${expectedOwner}/`)) {
      return res.status(404).json({ error: 'This story does not have a playable media file.' });
    }

    const media = await fetchFamilyStoryObject(storagePath, req.header('range') || undefined);
    if (!media.ok && media.status !== 206) {
      const status = media.status === 404 ? 404 : 502;
      return res.status(status).json({
        error:
          status === 404
            ? 'Story media file could not be found. It may need to be re-uploaded.'
            : 'Story media could not be loaded.',
      });
    }

    const firestoreContentType = fields?.contentType?.stringValue?.trim() || '';
    const responseContentType = ALLOWED_STORY_MIME_TYPES.has(firestoreContentType)
      ? firestoreContentType
      : media.contentType || 'application/octet-stream';

    res.setHeader('Content-Type', responseContentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (media.contentLength) res.setHeader('content-length', media.contentLength);
    if (media.contentRange) res.setHeader('content-range', media.contentRange);
    if (media.acceptRanges) res.setHeader('accept-ranges', media.acceptRanges);
    res.status(media.status);
    if (media.stream) {
      media.stream.pipe(res);
    } else if (media.webBody) {
      Readable.fromWeb(media.webBody as any).pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    console.error('Error in GET /api/family/stories/:storyDocId/media:', error);
    res.status(500).json({ error: 'Story media could not be loaded.' });
  }
});

const ALLOWED_WALL_MIME_TYPES = new Set([
  ...ALLOWED_STORY_PHOTO_MIME_TYPES,
  ...ALLOWED_STORY_AUDIO_MIME_TYPES,
]);

app.post(
  '/api/branch-wall/media',
  requireFirebaseVerifiedAuth,
  express.raw({ type: ['audio/*', 'video/*', 'image/*', 'application/octet-stream'], limit: '50mb' }),
  async (req: FirebaseAuthRequest, res) => {
    let storagePath: string | null = null;
    try {
      const storage = await getFamilyStoryStorageStatus();
      if (!storage.ready) {
        return res.status(503).json({ error: storage.message || 'Private media storage is unavailable.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'Choose a photo or voice note file to upload.' });
      }
      const rawContentType = String(req.header('content-type') || '').split(';')[0].trim().toLowerCase();
      const detectedPhotoMime = detectImageMimeFromMagic(req.body);
      const contentType =
        (!rawContentType || rawContentType === 'application/octet-stream') && detectedPhotoMime
          ? detectedPhotoMime
          : rawContentType;
      if (contentType.startsWith('video/')) {
        return res.status(400).json({ error: 'Videos are not supported on the Family Wall yet.' });
      }
      if (!ALLOWED_WALL_MIME_TYPES.has(contentType)) {
        return res.status(400).json({
          error: 'Use a supported JPEG/PNG/WebP photo or MP3/M4A/OGG/AAC/WAV/WebM voice note.',
        });
      }

      let mediaType: 'audio' | 'photo' = 'audio';
      if (ALLOWED_STORY_PHOTO_MIME_TYPES.has(contentType)) {
        if (req.body.length > 15 * 1024 * 1024) {
          return res.status(400).json({ error: 'Photos must be 15 MB or smaller.' });
        }
        if (!detectedPhotoMime || detectedPhotoMime !== contentType) {
          return res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP photo.' });
        }
        mediaType = 'photo';
      } else {
        if (req.body.length > 50 * 1024 * 1024) {
          return res.status(400).json({ error: 'Voice notes must be 50 MB or smaller.' });
        }
        mediaType = 'audio';
      }

      const uid = req.firebaseUid!;
      storagePath = `${uid}/${randomUUID()}`;
      if (!SAFE_STORAGE_PATH_RE.test(storagePath)) {
        return res.status(400).json({ error: 'Invalid storage path.' });
      }

      await uploadFamilyStoryObject(storagePath, contentType, req.body);
      res.status(201).json({
        storagePath,
        contentType,
        mediaType,
        fileSize: req.body.length,
      });
    } catch (error) {
      if (storagePath) {
        await deleteFamilyStoryObject(storagePath).catch(() => {});
      }
      console.error('Error in POST /api/branch-wall/media:', error);
      res.status(500).json({ error: 'Could not upload this media file. Please try again.' });
    }
  },
);

app.delete('/api/branch-wall/media', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const rawPath =
      typeof req.body?.storagePath === 'string'
        ? req.body.storagePath
        : typeof req.query?.storagePath === 'string'
          ? req.query.storagePath
          : '';
    const storagePath = rawPath.trim();
    if (!SAFE_STORAGE_PATH_RE.test(storagePath)) {
      return res.status(400).json({ error: 'A valid storage path is required.' });
    }
    if (!storagePath.startsWith(`${req.firebaseUid}/`)) {
      return res.status(403).json({ error: 'You can only remove your own draft media.' });
    }
    await deleteFamilyStoryObject(storagePath);
    res.json({ success: true });
  } catch (error) {
    console.error('Error in DELETE /api/branch-wall/media:', error);
    res.status(500).json({ error: 'Could not remove stored media object.' });
  }
});

app.get('/api/branch-wall/:branchKey/posts/:postId/media', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const branchKey = String(req.params.branchKey || '').trim();
    const postId = String(req.params.postId || '').trim();
    if (!SAFE_DOC_ID_RE.test(branchKey) || !SAFE_DOC_ID_RE.test(postId)) {
      return res.status(400).json({ error: 'Invalid family wall post reference.' });
    }

    const callerToken = req.firebaseToken!;
    const docPath = `sharedBranches/${branchKey}/wallPosts/${postId}`;
    const firestoreResult = await fetchFirestoreDocAsCaller(docPath, callerToken);
    if (!firestoreResult.doc) {
      const status = firestoreResult.status === 403 ? 403 : 404;
      return res.status(status).json({ error: 'Post not found or you do not have access.' });
    }

    const fields = firestoreResult.doc.fields;
    const authorUid = fields?.authorUid?.stringValue?.trim() || '';
    const mediaType = fields?.mediaType?.stringValue?.trim() || '';
    const storagePath = fields?.storagePath?.stringValue?.trim() || '';
    const firestoreContentType = fields?.contentType?.stringValue?.trim() || '';

    if (
      (mediaType !== 'photo' && mediaType !== 'audio') ||
      firestoreContentType.startsWith('video/') ||
      !SAFE_DOC_ID_RE.test(authorUid) ||
      !SAFE_STORAGE_PATH_RE.test(storagePath) ||
      !storagePath.startsWith(`${authorUid}/`)
    ) {
      return res.status(404).json({ error: 'This wall post does not have playable photo or voice media.' });
    }

    const media = await fetchFamilyStoryObject(storagePath, req.header('range') || undefined);
    if (!media.ok && media.status !== 206) {
      const status = media.status === 404 ? 404 : 502;
      return res.status(status).json({
        error: status === 404 ? 'Media file not found.' : 'Media file could not be loaded.',
      });
    }

    const responseContentType = ALLOWED_WALL_MIME_TYPES.has(firestoreContentType)
      ? firestoreContentType
      : ALLOWED_WALL_MIME_TYPES.has(media.contentType || '')
        ? media.contentType!
        : 'application/octet-stream';

    res.setHeader('Content-Type', responseContentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (media.contentLength) res.setHeader('content-length', media.contentLength);
    if (media.contentRange) res.setHeader('content-range', media.contentRange);
    if (media.acceptRanges) res.setHeader('accept-ranges', media.acceptRanges);
    res.status(media.status);
    if (media.stream) {
      media.stream.pipe(res);
    } else if (media.webBody) {
      Readable.fromWeb(media.webBody as any).pipe(res);
    } else {
      res.end();
    }
  } catch (error) {
    console.error('Error in GET /api/branch-wall/:branchKey/posts/:postId/media:', error);
    res.status(500).json({ error: 'Wall post media could not be loaded.' });
  }
});

app.delete('/api/branch-wall/posts/:branchKey/:postId/media', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const branchKey = String(req.params.branchKey || '').trim();
    const postId = String(req.params.postId || '').trim();
    if (!SAFE_DOC_ID_RE.test(branchKey) || !SAFE_DOC_ID_RE.test(postId)) {
      return res.status(400).json({ error: 'Invalid family wall post reference.' });
    }

    const callerUid = req.firebaseUid!;
    const callerToken = req.firebaseToken!;
    const docPath = `sharedBranches/${branchKey}/wallPosts/${postId}`;
    const firestoreResult = await fetchFirestoreDocAsCaller(docPath, callerToken);
    if (!firestoreResult.doc) {
      const status = firestoreResult.status === 403 ? 403 : 404;
      return res.status(status).json({ error: 'Post not found or already deleted.' });
    }

    const fields = firestoreResult.doc.fields;
    const authorUid = fields?.authorUid?.stringValue?.trim() || '';
    const branchOwnerUid = fields?.branchOwnerUid?.stringValue?.trim() || '';
    if (callerUid !== authorUid && callerUid !== branchOwnerUid) {
      return res.status(403).json({ error: 'Only the branch owner or post author can delete this post media.' });
    }

    const storagePath = fields?.storagePath?.stringValue?.trim() || '';
    if (SAFE_STORAGE_PATH_RE.test(storagePath) && storagePath.startsWith(`${authorUid}/`)) {
      await deleteFamilyStoryObject(storagePath);
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Error in DELETE /api/branch-wall/posts/:branchKey/:postId/media:', error);
    res.status(500).json({ error: 'Could not delete post media.' });
  }
});

// ---------------------------------------------------------------------------
// Private Steward Request Evidence Files (applicant, platform admin, or
// target community active stewards only — enforced by Firestore rules)
// ---------------------------------------------------------------------------

function isPdfBuffer(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

function sanitizeEvidenceFileName(raw: string, contentType: string): string {
  const cleaned = raw
    .replace(/[\r\n"\\/:*?<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (cleaned) return cleaned;
  if (contentType === 'application/pdf') return 'proof-document.pdf';
  if (contentType === 'image/png') return 'proof-document.png';
  if (contentType === 'image/webp') return 'proof-document.webp';
  return 'proof-document.jpg';
}

app.post(
  '/api/steward-requests/evidence',
  requireFirebaseVerifiedAuth,
  express.raw({ type: ['application/pdf', 'image/*', 'application/octet-stream'], limit: '10mb' }),
  async (req: FirebaseAuthRequest, res) => {
    let storagePath: string | null = null;
    try {
      const callerToken = req.firebaseToken!;
      const configRes = await fetchFirestoreDocAsCaller('platformConfig/defaults', callerToken);
      const switchEnabled = Boolean(configRes.doc?.fields?.stewardRequestsEnabled?.booleanValue);
      if (!switchEnabled) {
        return res.status(403).json({
          error: 'Community steward requests are currently closed.',
        });
      }

      const storage = await getFamilyStoryStorageStatus();
      if (!storage.ready) {
        return res.status(503).json({ error: 'Private document storage is temporarily unavailable.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'Choose a PDF or image file to upload.' });
      }
      if (req.body.length > 10 * 1024 * 1024) {
        return res.status(400).json({ error: 'Proof documents must be 10 MB or smaller.' });
      }

      const rawContentType = String(req.header('content-type') || '').split(';')[0].trim().toLowerCase();
      const detectedImageMime = detectImageMimeFromMagic(req.body);
      const detectedPdf = isPdfBuffer(req.body);
      let contentType = rawContentType;
      if (!contentType || contentType === 'application/octet-stream') {
        if (detectedPdf) contentType = 'application/pdf';
        else if (detectedImageMime) contentType = detectedImageMime;
      }

      if (!ALLOWED_EVIDENCE_MIME_TYPES.has(contentType)) {
        return res.status(400).json({ error: 'Upload a PDF, JPEG, PNG, or WebP document.' });
      }
      if (contentType === 'application/pdf' && !detectedPdf) {
        return res.status(400).json({ error: 'This file does not appear to be a valid PDF document.' });
      }
      if (contentType !== 'application/pdf' && (!detectedImageMime || detectedImageMime !== contentType)) {
        return res.status(400).json({ error: 'Please upload a valid JPEG, PNG, or WebP image.' });
      }

      const rawNameHeader = req.header('x-evidence-filename') || '';
      let decodedName = '';
      try {
        decodedName = decodeURIComponent(rawNameHeader);
      } catch {
        decodedName = rawNameHeader;
      }
      const fileName = sanitizeEvidenceFileName(decodedName, contentType);
      const uid = req.firebaseUid!;
      const fileId = `ev_${randomUUID().replace(/-/g, '')}`;
      storagePath = `${uid}/${fileId}`;
      if (!SAFE_STORAGE_PATH_RE.test(storagePath)) {
        return res.status(400).json({ error: 'Invalid document path.' });
      }

      await uploadFamilyStoryObject(storagePath, contentType, req.body);
      res.status(201).json({
        id: fileId,
        fileName,
        contentType,
        sizeBytes: req.body.length,
        storagePath,
        uploadedAtIso: new Date().toISOString(),
      });
    } catch (error) {
      if (storagePath) {
        await deleteFamilyStoryObject(storagePath).catch(() => {});
      }
      console.error('Error in POST /api/steward-requests/evidence:', error);
      res.status(500).json({ error: 'Could not upload this proof document. Please try again.' });
    }
  },
);

app.delete('/api/steward-requests/evidence', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const rawPath =
      typeof req.body?.storagePath === 'string'
        ? req.body.storagePath
        : typeof req.query?.storagePath === 'string'
          ? req.query.storagePath
          : '';
    const storagePath = rawPath.trim();
    if (!SAFE_STORAGE_PATH_RE.test(storagePath) || !storagePath.startsWith(`${req.firebaseUid}/ev_`)) {
      return res.status(403).json({ error: 'You can only remove your own draft proof document.' });
    }
    await deleteFamilyStoryObject(storagePath);
    res.json({ success: true });
  } catch (error) {
    console.error('Error in DELETE /api/steward-requests/evidence:', error);
    res.status(500).json({ error: 'Could not remove proof document.' });
  }
});

app.get(
  '/api/steward-requests/:requestId/evidence/:fileId',
  requireFirebaseVerifiedAuth,
  async (req: FirebaseAuthRequest, res) => {
    try {
      const requestId = String(req.params.requestId || '').trim();
      const fileId = String(req.params.fileId || '').trim();
      if (!SAFE_DOC_ID_RE.test(requestId) || !SAFE_DOC_ID_RE.test(fileId)) {
        return res.status(400).json({ error: 'Invalid request document reference.' });
      }

      const callerToken = req.firebaseToken!;
      // Firestore rules enforce that only the applicant, platform admins, or
      // target community active stewards (for join_steward) can read this request.
      const firestoreResult = await fetchFirestoreDocAsCaller(`stewardRequests/${requestId}`, callerToken);
      if (!firestoreResult.doc) {
        const status = firestoreResult.status === 403 ? 403 : 404;
        return res.status(status).json({ error: 'Document not found or you do not have access.' });
      }

      const fields = firestoreResult.doc.fields as Record<string, any> | undefined;
      const applicantUid = fields?.applicantUid?.stringValue?.trim() || '';
      const rawEvidenceValues = Array.isArray(fields?.evidenceFiles?.arrayValue?.values)
        ? fields!.evidenceFiles.arrayValue.values
        : [];
      const match = rawEvidenceValues.find(
        (entry: any) => entry?.mapValue?.fields?.id?.stringValue?.trim() === fileId,
      );
      if (!match?.mapValue?.fields) {
        return res.status(404).json({ error: 'Proof document not found on this request.' });
      }
      const fileFields = match.mapValue.fields;
      const storagePath = fileFields?.storagePath?.stringValue?.trim() || '';
      const contentType = fileFields?.contentType?.stringValue?.trim() || '';
      const fileName = sanitizeEvidenceFileName(
        fileFields?.fileName?.stringValue?.trim() || 'proof-document',
        contentType,
      );

      if (
        !SAFE_DOC_ID_RE.test(applicantUid) ||
        !SAFE_STORAGE_PATH_RE.test(storagePath) ||
        !storagePath.startsWith(`${applicantUid}/ev_`) ||
        !ALLOWED_EVIDENCE_MIME_TYPES.has(contentType)
      ) {
        return res.status(404).json({ error: 'Proof document is unavailable.' });
      }

      const media = await fetchFamilyStoryObject(storagePath);
      if (!media.ok && media.status !== 206) {
        const status = media.status === 404 ? 404 : 502;
        return res.status(status).json({
          error: status === 404 ? 'Document file not found.' : 'Document file could not be loaded.',
        });
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `inline; filename="${fileName.replace(/"/g, '')}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (media.contentLength) res.setHeader('content-length', media.contentLength);
      res.status(media.status);
      if (media.stream) {
        media.stream.pipe(res);
      } else if (media.webBody) {
        Readable.fromWeb(media.webBody as any).pipe(res);
      } else {
        res.end();
      }
    } catch (error) {
      console.error('Error in GET /api/steward-requests/:requestId/evidence/:fileId:', error);
      res.status(500).json({ error: 'Proof document could not be loaded.' });
    }
  },
);

app.delete('/api/account/media', requireFirebaseVerifiedAuth, async (req: FirebaseAuthRequest, res) => {
  try {
    const uid = req.firebaseUid!;
    const rawPaths = Array.isArray(req.body?.storagePaths) ? req.body.storagePaths : [];
    const safePaths = rawPaths
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => SAFE_STORAGE_PATH_RE.test(item) && item.startsWith(`${uid}/`))
      .slice(0, 500);

    await Promise.all([
      deleteProfileAvatar(uid),
      deleteAllUserStoryObjects(uid, safePaths),
    ]);
    res.json({ success: true });
  } catch (error) {
    console.error('Error in DELETE /api/account/media:', error);
    res.status(500).json({ error: 'Could not delete uploaded media files.' });
  }
});



function resolvePublicOrigin(req: express.Request): string {
  const rawHost = (req.get('x-forwarded-host')?.split(',')[0] || req.get('host') || '').trim();
  const isLocalHost = /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(rawHost);
  if (rawHost && !isLocalHost && !/[^a-zA-Z0-9.:-]/.test(rawHost)) {
    const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const proto = forwardedProto === 'https' || forwardedProto === 'http'
      ? forwardedProto
      : req.protocol === 'https'
        ? 'https'
        : 'https';
    return `${proto}://${rawHost}`;
  }
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\/[^"'\s<>]+$/i.test(configured)) {
    return configured;
  }
  if (!rawHost || /[^a-zA-Z0-9.:-]/.test(rawHost)) {
    return '';
  }
  const proto = req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${rawHost}`;
}

function injectAbsoluteSocialMeta(html: string, req: express.Request): string {
  const origin = resolvePublicOrigin(req);
  if (!origin) return html;
  const safePath = (req.path && req.path.startsWith('/') && !req.path.includes('"') && !req.path.includes('<'))
    ? req.path
    : '/';
  const canonicalUrl = `${origin}${safePath === '/index.html' ? '/' : safePath}`;
  const ogImageUrl = `${origin}/og-image.png`;
  return html
    .replace(/(<link\s+rel="canonical"\s+href=")\/(")/i, `$1${canonicalUrl}$2`)
    .replace(/(<meta\s+property="og:url"\s+content=")\/(")/i, `$1${canonicalUrl}$2`)
    .replace(/(<meta\s+property="og:image"\s+content=")\/og-image\.png(")/i, `$1${ogImageUrl}$2`)
    .replace(/(<meta\s+name="twitter:image"\s+content=")\/og-image\.png(")/i, `$1${ogImageUrl}$2`)
    .replace(/("image"\s*:\s*")\/og-image\.png(")/i, `$1${ogImageUrl}$2`);
}

// Vite Middleware Integration
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      try {
        const rawHtml = await fs.promises.readFile(path.join(process.cwd(), 'index.html'), 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res
          .status(200)
          .set({ 'Content-Type': 'text/html; charset=utf-8' })
          .end(injectAbsoluteSocialMeta(transformed, req));
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    const cachedIndexHtml = fs.existsSync(indexHtmlPath)
      ? fs.readFileSync(indexHtmlPath, 'utf-8')
      : '';
    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      if (cachedIndexHtml) {
        return res
          .status(200)
          .set({ 'Content-Type': 'text/html; charset=utf-8' })
          .send(injectAbsoluteSocialMeta(cachedIndexHtml, req));
      }
      res.sendFile(indexHtmlPath);
    });
  }

  startPeriodicCloudBillingSync();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GeoSmart server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
