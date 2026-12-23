import express from 'express';
import fs from 'node:fs';
import path from 'path';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { createServer as createViteServer } from 'vite';
import { requireAuth, requireAdmin, AuthRequest } from './src/middleware/auth.ts';
import {
  getUserOverview,
  updateUserProfile,
  completeOnboarding,
  getUserPlaces,
  addPlaceConnection,
  updatePlaceConnection,
  removePlaceConnection,
  getUserCommunities,
  addCommunityConnection,
  removeCommunityConnection,
  getUserFamily,
  getUserFamilyTree,
  addFamilyMember,
  updateFamilyRelationship,
  removeRelationship,
  createFamilyInvitation,
  getFamilyInvitations,
  getFamilyInvitationNotificationState,
  markFamilyInvitationActivityRead,
  setFamilyInvitationAlertsEnabled,
  acceptFamilyInvitation,
  connectRegisteredUserToPerson,
  getKinshipDiscoverySuggestions,
  claimDiscoveredPerson,
  exportUserData,
  deleteUserAccount,
  getAdminMetrics,
  getAdminRecentActivity,
  getAdminUsersList,
  adminUpdateUserStatus,
  getAdminLogs,
  seedDemoScenario,
  registerWithPassword,
  loginWithPassword,
} from './src/db/repository.ts';
import { db, shouldUseMockDatabase } from './src/db/index.ts';
import { sql } from 'drizzle-orm';
import { CountryStateCity } from '@tansuasici/country-state-city';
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
const loginRateLimit = createIpRateLimit(10, 15 * 60 * 1000);
const registrationRateLimit = createIpRateLimit(5, 60 * 60 * 1000);
const invitationRateLimit = createIpRateLimit(5, 15 * 60 * 1000);
const welcomeEmailRateLimit = createIpRateLimit(20, 15 * 60 * 1000);

// Public health check
app.get('/api/health', async (req, res) => {
  try {
    if (await shouldUseMockDatabase()) {
      return res.json({
        status: 'ok',
        database: 'mock',
        dbLatencyMs: 0,
        uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
        timestamp: new Date().toISOString(),
      });
    }
    const t0 = Date.now();
    await db.execute(sql`SELECT 1`);
    const dbLatencyMs = Date.now() - t0;

    res.json({
      status: 'ok',
      database: 'connected',
      dbLatencyMs,
      uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('Health check failed:', error);
    res.status(500).json({
      status: 'error',
      database: 'disconnected',
      error: 'Database connection error',
    });
  }
});

// --- Public Authentication Endpoints (Email & Password) ---
app.post('/api/auth/register', registrationRateLimit, async (req, res) => {
  try {
    if (!(await shouldUseMockDatabase())) {
      return res.status(503).json({ error: 'Email/password registration is unavailable until a verified email delivery flow is configured. Please use Google sign-in.' });
    }
    const { email, password, displayName } = req.body ?? {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';
    const cleanName = typeof displayName === 'string' ? displayName.trim().slice(0, 120) : undefined;
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (cleanPassword.length < 8 || cleanPassword.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    }
    const result = await registerWithPassword(cleanEmail, cleanPassword, cleanName || null);
    res.status(201).json(result);
  } catch (error: any) {
    if (String(error?.message || '').includes('already exists')) {
      return res.status(409).json({ error: error.message });
    }
    console.error('Registration error:', error);
    if (String(error?.message || '').startsWith('Failed query:')) {
      return res.status(503).json({ error: 'GeoSmart account storage is unavailable. Check the PostgreSQL connection settings and try again.' });
    }
    res.status(400).json({ error: error.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', loginRateLimit, async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const result = await loginWithPassword(email, password);
    res.json(result);
  } catch (error: any) {
    if (String(error?.message || '').startsWith('Failed query:')) {
      console.error('Login database error:', error);
      return res.status(503).json({ error: 'GeoSmart account storage is unavailable. Check the PostgreSQL connection settings and try again.' });
    }
    res.status(401).json({ error: error.message || 'Invalid email or password.' });
  }
});

// --- Authenticated User Endpoints ---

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

// 1. Overview & Identity
app.get('/api/user/overview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const overview = await getUserOverview(req.dbUser!.id);
    res.json(overview);
  } catch (error: any) {
    console.error('Error in /api/user/overview:', error);
    res.status(500).json({ error: 'Failed to retrieve user overview' });
  }
});

// 2. Profile Update
app.patch('/api/user/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const updated = await updateUserProfile(req.dbUser!.id, req.body);
    res.json(updated);
  } catch (error: any) {
    console.error('Error in /api/user/profile:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// 3. Complete Onboarding
app.post('/api/user/onboarding', requireAuth, async (req: AuthRequest, res) => {
  try {
    await completeOnboarding(req.dbUser!.id);
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error in /api/user/onboarding:', error);
    res.status(500).json({ error: 'Failed to complete onboarding' });
  }
});

// 4. Places
app.get('/api/places', requireAuth, async (req: AuthRequest, res) => {
  try {
    const placesList = await getUserPlaces(req.dbUser!.id);
    res.json(placesList);
  } catch (error: any) {
    console.error('Error in GET /api/places:', error);
    res.status(500).json({ error: 'Failed to retrieve places' });
  }
});

app.post('/api/places', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { name, country, stateRegion, districtLga, townCity, villageLocality, placeType, connectionType, humanLabel, isCurrent, notes, visibility, forPersonId } = req.body;
    if (!name || !country || !connectionType) {
      return res.status(400).json({ error: 'Place name, country, and connection type are required' });
    }
    const connection = await addPlaceConnection(req.dbUser!.id, {
      name,
      country,
      stateRegion,
      districtLga,
      townCity,
      villageLocality,
      placeType,
      connectionType,
      humanLabel,
      isCurrent,
      notes,
      visibility,
      forPersonId,
    });
    res.status(201).json(connection);
  } catch (error: any) {
    console.error('Error in POST /api/places:', error);
    res.status(500).json({ error: 'Failed to connect place' });
  }
});

app.patch('/api/places/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const connectionId = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(connectionId) || connectionId < 1) {
      return res.status(400).json({ error: 'A valid place connection is required' });
    }
    const { name, country, stateRegion, districtLga, townCity, villageLocality, placeType, connectionType, humanLabel, isCurrent, notes, visibility } = req.body;
    if (!name || !country || !connectionType) {
      return res.status(400).json({ error: 'Place name, country, and connection type are required' });
    }
    const result = await updatePlaceConnection(req.dbUser!.id, connectionId, {
      name,
      country,
      stateRegion,
      districtLga,
      townCity,
      villageLocality,
      placeType,
      connectionType,
      humanLabel,
      isCurrent,
      notes,
      visibility,
    });
    res.json(result);
  } catch (error: any) {
    console.error('Error in PATCH /api/places/:id:', error);
    if (String(error?.message || '').includes('not found or permission denied')) {
      return res.status(404).json({ error: 'Place connection not found.' });
    }
    res.status(500).json({ error: 'Failed to update place connection' });
  }
});

app.delete('/api/places/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const connectionId = parseInt(req.params.id, 10);
    const result = await removePlaceConnection(req.dbUser!.id, connectionId);
    res.json(result);
  } catch (error: any) {
    console.error('Error in DELETE /api/places/:id:', error);
    res.status(500).json({ error: 'Failed to remove place connection' });
  }
});

// 5. Communities
app.get('/api/communities', requireAuth, async (req: AuthRequest, res) => {
  try {
    const communitiesList = await getUserCommunities(req.dbUser!.id);
    res.json(communitiesList);
  } catch (error: any) {
    console.error('Error in GET /api/communities:', error);
    res.status(500).json({ error: 'Failed to retrieve communities' });
  }
});

app.post('/api/communities', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { name, communityType, description, associatedPlaceId, connectionType, humanLabel, notes, visibility } = req.body;
    if (!name || !connectionType) {
      return res.status(400).json({ error: 'Community name and connection type are required' });
    }
    const connection = await addCommunityConnection(req.dbUser!.id, {
      name,
      communityType,
      description,
      associatedPlaceId,
      connectionType,
      humanLabel,
      notes,
      visibility,
    });
    res.status(201).json(connection);
  } catch (error: any) {
    console.error('Error in POST /api/communities:', error);
    res.status(500).json({ error: 'Failed to connect community' });
  }
});

app.delete('/api/communities/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const connectionId = parseInt(req.params.id, 10);
    const result = await removeCommunityConnection(req.dbUser!.id, connectionId);
    res.json(result);
  } catch (error: any) {
    console.error('Error in DELETE /api/communities/:id:', error);
    res.status(500).json({ error: 'Failed to remove community connection' });
  }
});

// 6. Family & Relationships
app.get('/api/family', requireAuth, async (req: AuthRequest, res) => {
  try {
    const family = await getUserFamily(req.dbUser!.id);
    res.json(family);
  } catch (error: any) {
    console.error('Error in GET /api/family:', error);
    res.status(500).json({ error: 'Failed to retrieve family connections' });
  }
});

// Full visual tree hierarchy
app.get('/api/family/tree', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tree = await getUserFamilyTree(req.dbUser!.id);
    res.json(tree);
  } catch (error: any) {
    console.error('Error in GET /api/family/tree:', error);
    res.status(500).json({ error: 'Failed to generate family tree' });
  }
});

const SAFE_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_STORAGE_PATH_RE = /^[a-zA-Z0-9_-]{1,128}\/[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_STORY_MIME_TYPES = new Set(STORY_MIME_TYPES);

interface FirebaseAuthRequest extends express.Request {
  firebaseUid?: string;
  firebaseToken?: string;
  firebaseEmail?: string;
  firebaseName?: string;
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
    if (!decoded.email || decoded.email_verified !== true || !SAFE_DOC_ID_RE.test(decoded.uid)) {
      return drainAndRespondJson(req, res, 403, { error: 'A verified email address is required.' });
    }
    req.firebaseUid = decoded.uid;
    req.firebaseToken = token;
    req.firebaseEmail = decoded.email;
    req.firebaseName = typeof decoded.name === 'string' ? decoded.name : undefined;
    return next();
  } catch (error) {
    console.error('Firebase token verification error:', error);
    return drainAndRespondJson(req, res, 401, { error: 'Your session expired. Sign in again and retry.' });
  }
}

app.post(
  '/api/auth/welcome-email',
  welcomeEmailRateLimit,
  requireFirebaseVerifiedAuth,
  async (req: FirebaseAuthRequest, res) => {
    try {
      const result = await sendWelcomeEmailForVerifiedUser({
        uid: req.firebaseUid!,
        email: req.firebaseEmail!,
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

app.post('/api/family', requireAuth, async (req: AuthRequest, res) => {
  try {
    const {
      firstName,
      lastName,
      otherNames,
      gender,
      birthDate,
      isLiving,
      relationshipType,
      notes,
      visibility,
      placeOfOrigin,
      existingPersonId,
      connectExistingUserId,
      connectUserEmail,
    } = req.body;
    if (!firstName || !lastName || !relationshipType) {
      return res.status(400).json({ error: 'First name, last name, and relationship type are required' });
    }
    const result = await addFamilyMember(req.dbUser!.id, {
      firstName,
      lastName,
      otherNames,
      gender,
      birthDate,
      isLiving,
      relationshipType,
      notes,
      visibility,
      placeOfOrigin,
      existingPersonId,
      connectExistingUserId,
      connectUserEmail,
    });
    res.status(201).json(result);
  } catch (error: any) {
    console.error('Error in POST /api/family:', error);
    res.status(500).json({ error: error.message || 'Failed to add family member' });
  }
});

app.put('/api/family/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const relationshipId = parseInt(req.params.id, 10);
    const result = await updateFamilyRelationship(req.dbUser!.id, relationshipId, req.body);
    res.json(result);
  } catch (error: any) {
    console.error('Error in PUT /api/family/:id:', error);
    res.status(500).json({ error: error.message || 'Failed to update relationship' });
  }
});

app.delete('/api/family/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const relationshipId = parseInt(req.params.id, 10);
    const result = await removeRelationship(req.dbUser!.id, relationshipId);
    res.json(result);
  } catch (error: any) {
    console.error('Error in DELETE /api/family/:id:', error);
    res.status(500).json({ error: error.message || 'Failed to remove relationship' });
  }
});

// Family Invitations
app.get('/api/family/invitation-notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await getFamilyInvitationNotificationState(
      req.dbUser!.id,
      req.user?.email_verified === true ? req.user.email : null,
    );
    res.json(state);
  } catch (error) {
    console.error('Error in GET /api/family/invitation-notifications:', error);
    res.status(500).json({ error: 'Failed to load invitation notifications' });
  }
});

app.post('/api/family/invitation-notifications/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    await markFamilyInvitationActivityRead(req.dbUser!.id);
    const state = await getFamilyInvitationNotificationState(
      req.dbUser!.id,
      req.user?.email_verified === true ? req.user.email : null,
    );
    res.json(state);
  } catch (error) {
    console.error('Error in POST /api/family/invitation-notifications/read:', error);
    res.status(500).json({ error: 'Failed to clear invitation activity' });
  }
});

app.patch('/api/family/invitation-notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { alertsEnabled } = req.body;
    if (typeof alertsEnabled !== 'boolean') {
      return res.status(400).json({ error: 'alertsEnabled must be a boolean' });
    }
    await setFamilyInvitationAlertsEnabled(req.dbUser!.id, alertsEnabled);
    const state = await getFamilyInvitationNotificationState(
      req.dbUser!.id,
      req.user?.email_verified === true ? req.user.email : null,
    );
    res.json(state);
  } catch (error) {
    console.error('Error in PATCH /api/family/invitation-notifications:', error);
    res.status(500).json({ error: 'Failed to update invitation alerts' });
  }
});

app.get('/api/family/invitations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const invitations = await getFamilyInvitations(req.dbUser!.id);
    res.json(invitations);
  } catch (error: any) {
    console.error('Error in GET /api/family/invitations:', error);
    res.status(500).json({ error: 'Failed to load family invitations' });
  }
});

app.post('/api/family/invitations', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { personId, inviteeEmail, relationshipType } = req.body;
    if (!Number.isInteger(Number(personId)) || Number(personId) <= 0 || typeof inviteeEmail !== 'string' || !relationshipType) {
      return res.status(400).json({ error: 'A valid person ID, verified recipient email, and relationship type are required' });
    }
    const invitation = await createFamilyInvitation(req.dbUser!.id, {
      personId: Number(personId),
      inviteeEmail,
      relationshipType,
    });
    res.status(201).json(invitation);
  } catch (error: any) {
    console.error('Error in POST /api/family/invitations:', error);
    res.status(500).json({ error: error.message || 'Failed to create invitation' });
  }
});

app.post('/api/family/invitations/accept', invitationRateLimit, requireAuth, async (req: AuthRequest, res) => {
  try {
    const { inviteCode } = req.body;
    if (!inviteCode) {
      return res.status(400).json({ error: 'Invite code is required' });
    }
    const result = await acceptFamilyInvitation(
      req.dbUser!.id,
      inviteCode,
      req.user?.email_verified === true ? req.user.email : null
    );
    res.json(result);
  } catch (error: any) {
    console.error('Error in POST /api/family/invitations/accept:', error);
    res.status(400).json({ error: error.message || 'Failed to accept invitation' });
  }
});

app.post('/api/family/connect-user', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { personId, targetEmailOrCode } = req.body;
    if (!personId || !targetEmailOrCode) {
      return res.status(400).json({ error: 'Person ID and registered email or code are required' });
    }
    const result = await connectRegisteredUserToPerson(req.dbUser!.id, {
      personId: Number(personId),
      targetEmailOrCode,
    });
    res.json(result);
  } catch (error: any) {
    console.error('Error in POST /api/family/connect-user:', error);
    res.status(400).json({ error: error.message || 'Failed to connect user' });
  }
});

// Kinship Discovery (e.g. Samson Ossai discovering Williams Ossai's network)
app.get('/api/family/discovery', requireAuth, async (req: AuthRequest, res) => {
  try {
    if (req.user?.email_verified !== true || !req.user.email) {
      return res.status(403).json({ error: 'A verified email address is required to view invitations.' });
    }
    const matches = await getKinshipDiscoverySuggestions(req.dbUser!.id, req.user.email);
    res.json(matches);
  } catch (error: any) {
    console.error('Error in GET /api/family/discovery:', error);
    res.status(500).json({ error: 'Failed to discover family connections' });
  }
});

app.post('/api/family/claim', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { invitationId } = req.body;
    if (!Number.isInteger(Number(invitationId)) || Number(invitationId) <= 0) {
      return res.status(400).json({ error: 'A valid invitation is required' });
    }
    const result = await claimDiscoveredPerson(
      req.dbUser!.id,
      Number(invitationId),
      req.user?.email_verified === true ? req.user.email : null
    );
    res.json(result);
  } catch (error: any) {
    console.error('Error in POST /api/family/claim:', error);
    res.status(400).json({ error: error.message || 'Failed to claim family record' });
  }
});

// 7. Data Control: Export & Deletion
app.get('/api/user/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const exportData = await exportUserData(req.dbUser!.id);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename=geosmart-data-${req.dbUser!.id}.json`);
    res.json(exportData);
  } catch (error: any) {
    console.error('Error in /api/user/export:', error);
    res.status(500).json({ error: 'Failed to export personal data' });
  }
});

app.delete('/api/user/account', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await deleteUserAccount(req.dbUser!.id);
    res.json(result);
  } catch (error: any) {
    console.error('Error in /api/user/account:', error);
    res.status(500).json({ error: 'Failed to delete account' });
  }
});

// 8. Test / Demo Scenario Seeding
app.post('/api/demo/seed', requireAuth, async (req: AuthRequest, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ error: 'Not found' });
  }
  try {
    const { scenario } = req.body;
    if (!['local', 'diaspora', 'international', 'multigen'].includes(scenario)) {
      return res.status(400).json({ error: 'Invalid scenario type' });
    }
    const result = await seedDemoScenario(req.dbUser!.id, scenario);
    res.json(result);
  } catch (error: any) {
    console.error('Error in /api/demo/seed:', error);
    res.status(500).json({ error: 'Failed to load test scenario' });
  }
});

// --- Protected Administrator Endpoints ---

// Admin Platform Overview
app.get('/api/admin/metrics', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const reason = (req.query.reason as string) || 'Standard operational review';
    const metrics = await getAdminMetrics(req.dbUser!.id, reason);
    res.json(metrics);
  } catch (error: any) {
    console.error('Error in /api/admin/metrics:', error);
    res.status(500).json({ error: 'Failed to load platform metrics' });
  }
});

// Admin System Health
app.get('/api/admin/health', requireAdmin, async (req: AuthRequest, res) => {
  try {
    if (await shouldUseMockDatabase()) {
      return res.json({
        database: 'healthy',
        dbLatencyMs: 0,
        authService: 'healthy',
        serverUptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
        recentErrorCount: null,
        timestamp: new Date().toISOString(),
      });
    }
    const t0 = Date.now();
    await db.execute(sql`SELECT 1`);
    const dbLatencyMs = Date.now() - t0;

    res.json({
      database: 'healthy',
      dbLatencyMs,
      authService: 'healthy',
      serverUptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      recentErrorCount: null,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    res.status(500).json({
      database: 'degraded',
      error: 'Health probe failed',
    });
  }
});

// Admin Activity Stream
app.get('/api/admin/activity', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const requestedLimit = Number.parseInt(req.query.limit as string, 10);
    const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 30;
    const events = await getAdminRecentActivity(limit);
    res.json(events);
  } catch (error: any) {
    console.error('Error in /api/admin/activity:', error);
    res.status(500).json({ error: 'Failed to load activity stream' });
  }
});

// Admin User Management
app.get('/api/admin/users', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 120) : '';
    const usersList = await getAdminUsersList(q);
    res.json(usersList);
  } catch (error: any) {
    console.error('Error in /api/admin/users:', error);
    res.status(500).json({ error: 'Failed to load user list' });
  }
});

// Admin Update User Status (Suspend / Reactivate)
app.patch('/api/admin/users/:id/status', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const targetUserId = parseInt(req.params.id, 10);
    const { status, reason } = req.body;
    if (!['active', 'suspended'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'Administrative operational reason is mandatory' });
    }
    const result = await adminUpdateUserStatus(req.dbUser!.id, targetUserId, status, reason);
    res.json(result);
  } catch (error: any) {
    console.error('Error in /api/admin/users/:id/status:', error);
    res.status(500).json({ error: 'Failed to update account status' });
  }
});

// Admin Access Logs
app.get('/api/admin/logs', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const logs = await getAdminLogs(50);
    res.json(logs);
  } catch (error: any) {
    console.error('Error in /api/admin/logs:', error);
    res.status(500).json({ error: 'Failed to load access logs' });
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GeoSmart server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
